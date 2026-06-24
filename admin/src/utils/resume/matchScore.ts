/**
 * 简历与 JD 关键词匹配度计算
 *
 * 将改写后简历展平为全文字符串，统计 JD 关键词的覆盖率。
 * 关键词由 analyzeJd 返回，已是精炼短语，故采用字符串包含匹配即可。
 * 在关键词覆盖基础上，进一步提供「关键词/硬技能/职责/充实度」四维加权评分。
 */
import type {
  ResumeData,
  JdAnalysis,
  DimensionalScore,
  ScoreDimension,
  ScoreGrade
} from '@/types/resumeMatcher'

/** 匹配度结果 */
export interface MatchScoreResult {
  /** 匹配度 0-100 */
  score: number
  /** 命中关键词 */
  hitKeywords: string[]
  /** 缺失关键词 */
  missKeywords: string[]
}

/**
 * 将简历展平为单个全文字符串（用于关键词匹配）
 * @param resume 简历数据
 * @returns 拼接后的全文
 */
export function flattenResume(resume: ResumeData): string {
  const parts: string[] = [resume.summary]

  resume.workExperiences.forEach((work) => {
    if (work.projects) parts.push(...work.projects)
    work.bullets.forEach((bullet) => parts.push(bullet.tag, bullet.text))
  })

  resume.projectExperiences.forEach((proj) => {
    parts.push(proj.name, proj.background, proj.result)
    proj.contents.forEach((content) => parts.push(content.tag, content.text))
  })

  resume.skills.forEach((skill) => parts.push(skill.tag, skill.text))

  return parts.join('\n')
}

/**
 * 计算 JD 关键词在改写后简历中的覆盖率
 * @param rewritten 改写后简历
 * @param keywords JD 关键词列表
 * @returns 匹配度、命中与缺失关键词
 */
export function calcMatchScore(rewritten: ResumeData, keywords: string[]): MatchScoreResult {
  if (!keywords || keywords.length === 0) {
    return { score: 0, hitKeywords: [], missKeywords: [] }
  }

  const flatText = flattenResume(rewritten).toLowerCase()
  const hitKeywords: string[] = []
  const missKeywords: string[] = []

  keywords.forEach((kw) => {
    const normalized = kw.trim().toLowerCase()
    if (normalized && flatText.includes(normalized)) {
      hitKeywords.push(kw)
    } else {
      missKeywords.push(kw)
    }
  })

  const score = Math.round((hitKeywords.length / keywords.length) * 100)
  return { score, hitKeywords, missKeywords }
}

/**
 * 计算 JD 硬技能在简历全文中的命中明细
 *
 * 与 calcMatchScore 同为子串包含匹配，但额外返回命中/缺失清单，
 * 供迭代改写按缺失技能定向反馈（硬技能维度占评分 30%，是冲高分的关键项）。
 * @param rewritten 改写后简历
 * @param skills JD 硬技能要求列表
 * @returns 命中率、命中与缺失技能；skills 为空时 score 返回 -1（无数据，由调用方剔除）
 */
export function calcSkillCoverage(rewritten: ResumeData, skills: string[]): MatchScoreResult {
  const valid = (skills || []).map((s) => s.trim()).filter(Boolean)
  if (valid.length === 0) {
    return { score: -1, hitKeywords: [], missKeywords: [] }
  }

  const flatText = flattenResume(rewritten).toLowerCase()
  const hitKeywords: string[] = []
  const missKeywords: string[] = []

  valid.forEach((skill) => {
    if (flatText.includes(skill.toLowerCase())) {
      hitKeywords.push(skill)
    } else {
      missKeywords.push(skill)
    }
  })

  const score = Math.round((hitKeywords.length / valid.length) * 100)
  return { score, hitKeywords, missKeywords }
}

/** 各维度权重（之和为 1）：关键词覆盖最重，充实度最轻 */
const DIMENSION_WEIGHTS = {
  keyword: 0.4,
  skill: 0.3,
  responsibility: 0.2,
  richness: 0.1
} as const

/** 内容充实度的基准字数：达到即满分。依据张晨基础简历约 900 字，取约 1.3 倍作为改写后目标字数 */
const RICHNESS_BASELINE = 1200

/**
 * 计算职责契合度：将每条职责按非词字符切分为词元，统计词元命中率
 *
 * 职责描述通常是长句，整句包含匹配几乎必为 0，故按词元粒度评估覆盖程度。
 * @param flatText 已小写的简历全文
 * @param responsibilities JD 职责要点
 * @returns 契合度百分比；无有效词元（JD 无职责）时返回 -1 表示"无数据"，由调用方剔除出加权
 */
function calcResponsibilityScore(flatText: string, responsibilities: string[]): number {
  const tokens = responsibilities
    .join(' ')
    .toLowerCase()
    // 按非中文、非字母数字切分，过滤过短词元（噪声）
    .split(/[^一-鿿 a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)

  if (tokens.length === 0) return -1
  const uniqueTokens = Array.from(new Set(tokens))
  const hit = uniqueTokens.filter((t) => flatText.includes(t)).length
  return Math.round((hit / uniqueTokens.length) * 100)
}

/** 根据总分映射评分等级 */
function toGrade(total: number): ScoreGrade {
  if (total >= 85) return 'excellent'
  if (total >= 70) return 'good'
  if (total >= 50) return 'fair'
  return 'weak'
}

/**
 * 计算改写后简历对目标岗位的多维评分
 *
 * 四个维度（加权）：
 * - 关键词覆盖（40%）：JD 核心关键词在简历中的命中率
 * - 硬技能匹配（30%）：JD 硬技能要求的命中率
 * - 职责契合（20%）：JD 职责要点的词元命中率
 * - 内容充实度（10%）：改写后正文累计字数 / 基准字数
 * @param rewritten 改写后简历
 * @param jdAnalysis JD 解析结果
 * @returns 加权总分、等级与各维度明细
 */
export function calcDimensionalScore(
  rewritten: ResumeData,
  jdAnalysis: JdAnalysis
): DimensionalScore {
  const flatText = flattenResume(rewritten)
  const flatLower = flatText.toLowerCase()

  // 维度分值
  const keywordScore = calcMatchScore(rewritten, jdAnalysis.keywords).score
  // 硬技能复用 calcSkillCoverage，确保评分与迭代反馈的缺失技能判断同源
  const skillScore = calcSkillCoverage(rewritten, jdAnalysis.requiredSkills).score
  const responsibilityScore = calcResponsibilityScore(flatLower, jdAnalysis.responsibilities)
  // 充实度按非空白字符计，封顶 100
  const charCount = flatText.replace(/\s/g, '').length
  const richnessScore = Math.min(100, Math.round((charCount / RICHNESS_BASELINE) * 100))

  const allDimensions: ScoreDimension[] = [
    { key: 'keyword', label: '关键词覆盖', score: keywordScore, weight: DIMENSION_WEIGHTS.keyword },
    { key: 'skill', label: '硬技能匹配', score: skillScore, weight: DIMENSION_WEIGHTS.skill },
    {
      key: 'responsibility',
      label: '职责契合',
      score: responsibilityScore,
      weight: DIMENSION_WEIGHTS.responsibility
    },
    {
      key: 'richness',
      label: '内容充实度',
      score: richnessScore,
      weight: DIMENSION_WEIGHTS.richness
    }
  ]

  // 剔除"无数据"维度（score=-1，如 JD 未提供硬技能/职责），避免无依据地给满分拉高总分
  const dimensions = allDimensions.filter((dim) => dim.score >= 0)
  // 按有效维度权重重新归一化，使总分只反映有数据的维度
  const totalWeight = dimensions.reduce((sum, dim) => sum + dim.weight, 0)
  const total =
    totalWeight > 0
      ? Math.round(dimensions.reduce((sum, dim) => sum + dim.score * dim.weight, 0) / totalWeight)
      : 0

  return { total, grade: toGrade(total), dimensions }
}
