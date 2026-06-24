/**
 * 简历智能匹配工具 - 状态管理
 *
 * 管理大模型配置、当前基础简历（改写基准）、JD 解析结果、匹配改写结果与 AI 点评，
 * 整体持久化到 localStorage。apiKey 与简历数据仅存本地浏览器，不上传服务器。
 */
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type {
  AiReview,
  JdAnalysis,
  LlmConfig,
  MatchResult,
  ResumeData,
  ResumeSource,
  RewriteMode,
  RewriteRecord
} from '@/types/resumeMatcher'
import { ZHANG_CHEN_RESUME } from '@/data/resumeTemplate'

/** 归档记录上限，超出删除最旧，防止 localStorage 溢出 */
const MAX_RECORDS = 50

/** 默认大模型配置 */
function createDefaultConfig(): LlmConfig {
  return {
    provider: 'custom',
    baseURL: '',
    apiKey: '',
    model: ''
  }
}

/** 默认基础简历（内置张晨模版的深拷贝，避免外部改动污染常量） */
function createDefaultResume(): ResumeData {
  return JSON.parse(JSON.stringify(ZHANG_CHEN_RESUME))
}

export const useResumeMatcherStore = defineStore(
  'resumeMatcher',
  () => {
    /** 大模型配置 */
    const llmConfig = ref<LlmConfig>(createDefaultConfig())

    /** 当前基础简历（改写基准）。默认内置模版，可被上传解析的简历替换 */
    const baseResume = ref<ResumeData>(createDefaultResume())

    /** 基础简历来源标识 */
    const resumeSource = ref<ResumeSource>('default')

    /** JD 原文 */
    const jdText = ref<string>('')

    /** JD 解析结果（未解析为 null） */
    const jdAnalysis = ref<JdAnalysis | null>(null)

    /** 匹配改写结果（未生成为 null） */
    const matchResult = ref<MatchResult | null>(null)

    /** AI 点评结果（未生成为 null，重新改写时清空） */
    const aiReview = ref<AiReview | null>(null)

    /** 改写模式（默认忠于基础简历） */
    const rewriteMode = ref<RewriteMode>('faithful')

    /** 改写归档记录（按时间倒序，最新在前） */
    const rewriteRecords = ref<RewriteRecord[]>([])

    /** 是否已完成配置（三项齐全） */
    const isConfigured = computed<boolean>(
      () => !!llmConfig.value.baseURL && !!llmConfig.value.apiKey && !!llmConfig.value.model
    )

    /**
     * 保存大模型配置
     * @param config 新配置
     */
    function setLlmConfig(config: LlmConfig): void {
      llmConfig.value = {
        provider: config.provider || 'custom',
        baseURL: config.baseURL.trim(),
        apiKey: config.apiKey.trim(),
        model: config.model.trim()
      }
    }

    /** 重置大模型配置 */
    function resetLlmConfig(): void {
      llmConfig.value = createDefaultConfig()
    }

    /**
     * 设置基础简历（上传解析后调用）
     *
     * 替换改写基准会使既有 JD 改写结果失效，故同步清空匹配结果与 AI 点评。
     * @param resume 解析得到的结构化简历
     * @param source 来源标识（uploaded / pasted）
     */
    function setBaseResume(resume: ResumeData, source: ResumeSource): void {
      baseResume.value = JSON.parse(JSON.stringify(resume))
      resumeSource.value = source
      matchResult.value = null
      aiReview.value = null
    }

    /** 恢复内置默认简历模版 */
    function resetBaseResume(): void {
      baseResume.value = createDefaultResume()
      resumeSource.value = 'default'
      matchResult.value = null
      aiReview.value = null
    }

    /**
     * 保存 JD 原文与解析结果
     * @param text JD 原文
     * @param analysis 解析结果
     */
    function setJdAnalysis(text: string, analysis: JdAnalysis): void {
      jdText.value = text
      jdAnalysis.value = analysis
    }

    /** 清空 JD 原文与解析结果 */
    function clearJd(): void {
      jdText.value = ''
      jdAnalysis.value = null
    }

    /**
     * 保存匹配改写结果
     *
     * 新改写会使旧的 AI 点评失效，故默认同步清空 aiReview；
     * 预览页本地微调实时重算时传 clearReview=false，保留已获取的点评。
     * @param result 匹配结果
     * @param clearReview 是否清空 AI 点评，默认 true
     */
    function setMatchResult(result: MatchResult, clearReview = true): void {
      matchResult.value = result
      if (clearReview) aiReview.value = null
    }

    /** 清空匹配改写结果与 AI 点评 */
    function clearMatchResult(): void {
      matchResult.value = null
      aiReview.value = null
    }

    /**
     * 保存 AI 点评结果
     * @param review AI 点评
     */
    function setAiReview(review: AiReview): void {
      aiReview.value = review
    }

    /**
     * 设置改写模式
     * @param mode 改写模式（faithful 忠于基础简历 / deep 深度匹配）
     */
    function setRewriteMode(mode: RewriteMode): void {
      rewriteMode.value = mode
    }

    /**
     * 归档一条改写记录（最新置顶，超出上限删最旧）
     *
     * resume 与 jdAnalysis 深拷贝存储，确保归档快照不被后续对当前结果的
     * 原地修改污染（历史记录须与归档时刻一致）。
     * @param record 改写记录（不含 id/createdAt，由本方法生成）
     */
    function addRewriteRecord(record: Omit<RewriteRecord, 'id' | 'createdAt'>): void {
      const full: RewriteRecord = {
        ...record,
        // 深拷贝快照，切断与当前 matchResult/jdAnalysis 的引用关联
        resume: JSON.parse(JSON.stringify(record.resume)),
        jdAnalysis: JSON.parse(JSON.stringify(record.jdAnalysis)),
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        createdAt: Date.now()
      }
      // 最新置顶 + 截断到上限
      let next = [full, ...rewriteRecords.value].slice(0, MAX_RECORDS)
      // 容量兜底：含完整简历快照，超 3MB 时进一步削减，给其他持久化字段留余量
      try {
        if (JSON.stringify(next).length > 3 * 1024 * 1024) {
          next = next.slice(0, 30)
        }
      } catch {
        // 体积估算失败不阻断主流程
      }
      rewriteRecords.value = next
    }

    /**
     * 删除指定归档记录
     * @param id 记录 ID
     */
    function removeRewriteRecord(id: string): void {
      rewriteRecords.value = rewriteRecords.value.filter((r) => r.id !== id)
    }

    /** 清空全部归档记录 */
    function clearRewriteRecords(): void {
      rewriteRecords.value = []
    }

    /**
     * 补填/修改某条记录的公司名
     * @param id 记录 ID
     * @param company 公司名
     */
    function updateRecordCompany(id: string, company: string): void {
      const target = rewriteRecords.value.find((r) => r.id === id)
      if (target) target.company = company.trim()
    }

    /**
     * 将某条归档记录重新载入为当前匹配结果（覆盖现有结果）
     *
     * 重载用于回看历史简历并再次导出。命中/缺失关键词与维度明细未随记录存储，
     * 此处置空、总分按记录值回填，预览页可基于当前内容重算。
     * @param id 记录 ID
     * @returns 是否载入成功
     */
    function loadRewriteRecord(id: string): boolean {
      const target = rewriteRecords.value.find((r) => r.id === id)
      if (!target) return false
      const grade =
        target.score >= 85
          ? 'excellent'
          : target.score >= 70
            ? 'good'
            : target.score >= 50
              ? 'fair'
              : 'weak'
      jdText.value = target.jdText
      jdAnalysis.value = JSON.parse(JSON.stringify(target.jdAnalysis))
      matchResult.value = {
        score: target.score,
        hitKeywords: [],
        missKeywords: [],
        dimensional: { total: target.score, grade, dimensions: [] },
        rewritten: JSON.parse(JSON.stringify(target.resume)),
        diff: []
      }
      aiReview.value = null
      return true
    }

    return {
      llmConfig,
      baseResume,
      resumeSource,
      jdText,
      jdAnalysis,
      matchResult,
      aiReview,
      rewriteMode,
      rewriteRecords,
      isConfigured,
      setLlmConfig,
      resetLlmConfig,
      setBaseResume,
      resetBaseResume,
      setJdAnalysis,
      clearJd,
      setMatchResult,
      clearMatchResult,
      setAiReview,
      setRewriteMode,
      addRewriteRecord,
      removeRewriteRecord,
      clearRewriteRecords,
      updateRecordCompany,
      loadRewriteRecord
    }
  },
  {
    persist: {
      key: 'resumeMatcher',
      storage: localStorage
    }
  }
)
