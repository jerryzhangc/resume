/**
 * 简历迭代改写：循环改写直到综合评分达标或达最大轮次
 *
 * 核心流程：改写 → 锁定守卫回滚 → 多维评分，未达标则带反馈再改写。
 * 诚实优先：守卫全程不放松（不编造数字/公司/项目名），达不到目标分时
 * 返回过程中的最高分结果，由调用方如实展示，不虚标。
 */
import type {
  JdAnalysis,
  LlmConfig,
  ResumeData,
  RewriteMode,
  DimensionalScore
} from '@/types/resumeMatcher'
import { rewriteResume } from '@/api/resumeMatcher'
import type { RewriteFeedback } from '@/api/resumeMatcher'
import { applyLockGuard, detectFabricatedNumbers } from '@/utils/resume/lockGuard'
import {
  calcMatchScore,
  calcDimensionalScore,
  calcSkillCoverage,
  calcResponsibilityCoverage
} from '@/utils/resume/matchScore'

/** faithful 模式目标综合评分 */
export const TARGET_SCORE = 90

/**
 * deep 模式目标综合评分：深度匹配以极致贴合岗位为目标，冲刺 98 分。
 * 达不到时如实展示当前分（诚实优先），不虚标。
 */
export const TARGET_SCORE_DEEP = 98

/** 最大改写轮次（含首轮），防止无限循环与 token 失控 */
export const MAX_ROUNDS = 4

/**
 * 深度模式最大改写轮次：deep 目标提至 98 分，允许更多轮迭代收敛，
 * 用户主动选择该模式即接受更高的 token 成本。配合"连续无提升早停"防空转。
 */
export const MAX_ROUNDS_DEEP = 8

/** 连续多少轮综合分无提升即提前停止（防高分难达时 token 空转） */
const STALE_ROUNDS_LIMIT = 2

/** 按模式取目标综合分 */
function targetScoreOf(mode: RewriteMode): number {
  return mode === 'deep' ? TARGET_SCORE_DEEP : TARGET_SCORE
}

/** 单轮改写结果 */
export interface RewriteRound {
  /** 轮次序号（从 1 开始） */
  round: number
  /** 该轮综合得分 */
  score: number
}

/** 迭代改写最终结果 */
export interface IterativeRewriteResult {
  /** 最佳轮次的守卫后简历 */
  rewritten: ResumeData
  /** 最佳轮次的多维评分 */
  dimensional: DimensionalScore
  /** 最佳轮次的命中关键词 */
  hitKeywords: string[]
  /** 最佳轮次的缺失关键词 */
  missKeywords: string[]
  /** 最佳轮次仍未体现的硬技能（用于反馈定向优化） */
  missSkills: string[]
  /** 最佳轮次命中率偏低的职责条目（用于反馈定向优化，职责维度占 20%） */
  missResponsibilities: string[]
  /** 最佳轮次疑似新增（编造）的数字列表，供调用方软警示用户核实；为空表示未发现 */
  fabricatedNumbers: string[]
  /** 最佳综合得分 */
  bestScore: number
  /** 是否达标（≥ TARGET_SCORE） */
  reached: boolean
  /** 各轮得分记录（用于 UI 展示迭代过程） */
  rounds: RewriteRound[]
}

/**
 * 从多维评分中挑出低于阈值的维度名称，作为再改写反馈。
 * 阈值取 95：冲 98 分目标时，85~94 分的维度也属"待优化"，需持续反馈给模型。
 */
function pickWeakDimensions(dimensional: DimensionalScore, threshold = 95): string[] {
  return dimensional.dimensions.filter((d) => d.score < threshold).map((d) => d.label)
}

/** 薄弱职责回传上限，防 prompt 膨胀 */
const MAX_FEEDBACK_RESPONSIBILITIES = 5

/**
 * 迭代改写主流程
 *
 * @param config 大模型配置
 * @param base 基础简历（改写基准）
 * @param jdAnalysis JD 解析结果
 * @param onRound 每轮完成回调（用于 UI 实时反馈当前轮次与得分）
 * @param mode 改写模式（faithful 忠于基础简历 / deep 深度匹配），默认 faithful
 * @param adoptedSuggestions 用户采纳的 AI 点评建议（可选，首轮起即作为定向优化指令贯穿全程）
 * @returns 取过程中最高分的最终结果
 */
export async function iterativeRewrite(
  config: LlmConfig,
  base: ResumeData,
  jdAnalysis: JdAnalysis,
  onRound?: (round: RewriteRound) => void,
  mode: RewriteMode = 'faithful',
  adoptedSuggestions?: string[]
): Promise<IterativeRewriteResult> {
  const rounds: RewriteRound[] = []
  let best: IterativeRewriteResult | null = null
  // 深度模式允许更多轮次以收敛到目标分
  const maxRounds = mode === 'deep' ? MAX_ROUNDS_DEEP : MAX_ROUNDS
  // 目标综合分按模式：deep 冲 98，faithful 冲 90
  const targetScore = targetScoreOf(mode)
  // 连续无提升计数：达上限即早停（防高分难达时 token 空转）
  let staleRounds = 0
  // 采纳建议存在时，首轮即注入 feedback，使第一轮改写就按建议定向优化
  const hasAdopted = !!adoptedSuggestions?.length
  let feedback: RewriteFeedback | undefined = hasAdopted
    ? {
        lastScore: 0,
        missingKeywords: [],
        missingSkills: [],
        missingResponsibilities: [],
        weakDimensions: [],
        adoptedSuggestions
      }
    : undefined

  for (let round = 1; round <= maxRounds; round++) {
    let evaluated: Omit<IterativeRewriteResult, 'bestScore' | 'reached' | 'rounds'> | null = null
    try {
      // 1. 改写（首轮无反馈，后续带上一轮薄弱项反馈）
      const raw = await rewriteResume(config, base, jdAnalysis, feedback, mode)
      // 2. 锁定字段校验回滚（守卫按模式决定锁定边界）
      const guarded = applyLockGuard(base, raw, mode)
      // 数字白名单检测：deep 模式结构放开后不逐字段守数字，这里全局检测疑似新增数字供软警示
      const fabricatedNumbers = detectFabricatedNumbers(base, guarded)
      // 3. 关键词覆盖 + 硬技能覆盖 + 职责覆盖 + 多维评分（以守卫后为准，即真实分）
      const { hitKeywords, missKeywords } = calcMatchScore(guarded, jdAnalysis.keywords)
      const { missKeywords: missSkills } = calcSkillCoverage(guarded, jdAnalysis.requiredSkills)
      const { weakResponsibilities: missResponsibilities } = calcResponsibilityCoverage(
        guarded,
        jdAnalysis.responsibilities
      )
      const dimensional = calcDimensionalScore(guarded, jdAnalysis)
      evaluated = {
        rewritten: guarded,
        dimensional,
        hitKeywords,
        missKeywords,
        missSkills,
        missResponsibilities,
        fabricatedNumbers
      }
    } catch (error) {
      // 仅「内容质量问题」（LLM 输出结构残缺 / 被长度截断 / JSON 不完整）才跳过该轮继续迭代；
      // 网络/鉴权/限流等系统级异常应立即终止，避免无效重试浪费 token。
      // 关键字均取自 api 层抛出的精确文案，避免与系统级错误文案误撞（如 5xx 上游错误体含字）。
      const msg = error instanceof Error ? error.message : ''
      const isStructureError =
        msg.includes('结构不完整') ||
        msg.includes('大模型输出被截断') ||
        msg.includes('JSON 不完整') ||
        msg.includes('有效的结构化结果')
      if (!isStructureError) throw error
      // 全程未产出任何有效结果、且已是最后一轮时，无可沿用，直接抛出
      if (round === maxRounds && !best) throw error
      continue
    }

    const score = evaluated.dimensional.total
    rounds.push({ round, score })
    onRound?.({ round, score })

    // 取最高分结果（避免某轮发挥差反而变低）；rounds 存快照避免后续 push 污染
    if (!best || score > best.bestScore) {
      best = {
        ...evaluated,
        bestScore: score,
        reached: score >= targetScore,
        rounds: [...rounds]
      }
      staleRounds = 0
    } else {
      // 本轮未刷新最高分，累计无提升轮次
      staleRounds++
    }

    // 达标即停
    if (score >= targetScore) break
    // 连续多轮无提升即早停，避免冲高分难达时持续空转浪费 token
    if (staleRounds >= STALE_ROUNDS_LIMIT) break

    // 组装下一轮反馈：基于当前最高分轮次（best），避免被回退轮带偏方向；
    // 采纳的建议贯穿全程，每轮都持续按其定向优化
    feedback = {
      lastScore: best.bestScore,
      missingKeywords: best.missKeywords,
      missingSkills: best.missSkills,
      missingResponsibilities: best.missResponsibilities.slice(0, MAX_FEEDBACK_RESPONSIBILITIES),
      weakDimensions: pickWeakDimensions(best.dimensional),
      adoptedSuggestions
    }
  }

  // 全部轮次均失败（每轮都残缺）时抛错，由调用方提示重试
  if (!best) {
    throw new Error('改写结果结构不完整，请重试')
  }
  // 回填完整 rounds（含所有轮次），达标状态以最佳分为准（目标分按模式）
  best.rounds = [...rounds]
  best.reached = best.bestScore >= targetScore
  return best
}
