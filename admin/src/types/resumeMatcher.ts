/**
 * 简历智能匹配工具 - 类型定义
 *
 * 覆盖整个工具的核心数据结构：大模型配置、基础简历数据、
 * JD 解析结果、匹配结果。各模块（设置/JD录入/匹配改写/预览/导出）共用。
 */

/** 字段锁定标记：lock=锁定层（硬事实，禁改）；edit=改写层（可改写） */
export type FieldLock = 'lock' | 'edit'

/**
 * 改写模式
 * - faithful：忠于基础简历，锁定公司/时间/岗位/学校/项目名/tag/数字，仅在事实底线内改描述层
 * - deep：深度匹配，锁定层收窄为 个人信息+工作公司+工作时间+教育背景+数字，
 *   其余（岗位名/项目名/tag/职责/技能/自我评价）可作参考素材深度改写贴合岗位
 */
export type RewriteMode = 'faithful' | 'deep'

/** 大模型厂商标识 */
export type LlmProvider = 'deepseek' | 'xiaomi' | 'claude' | 'kimi' | 'zhipu' | 'custom'

/** 大模型配置（OpenAI 兼容协议） */
export interface LlmConfig {
  /** 厂商标识（用于设置页快捷预填接口地址，custom 为自定义） */
  provider: LlmProvider
  /** 接口地址，如 https://api.openai.com/v1 */
  baseURL: string
  /** API 密钥（仅存本地浏览器，不上传服务器） */
  apiKey: string
  /** 模型名称，如 gpt-4o-mini */
  model: string
}

/** 测试连接结果 */
export interface TestConnectionResult {
  /** 是否连通 */
  ok: boolean
  /** 结果说明文案 */
  message: string
}

/** 职责 / 技能要点 */
export interface Bullet {
  /** 四字标签，如「需求梳理」（锁定） */
  tag: string
  /** 描述正文（可改写，内嵌真实数字锁定） */
  text: string
}

/** 工作经历条目 */
export interface WorkExperience {
  /** 任职时间，如 2025.04-至今（锁定） */
  period: string
  /** 公司全称（锁定） */
  company: string
  /** 岗位名称（锁定） */
  title: string
  /** 参与项目（描述可改写） */
  projects?: string[]
  /** 职责要点（text 可改写） */
  bullets: Bullet[]
}

/** 项目经历条目 */
export interface ProjectExperience {
  /** 项目名称（锁定） */
  name: string
  /** 项目背景（可改写） */
  background: string
  /** 项目内容（可改写） */
  contents: Bullet[]
  /** 项目成果（描述可改写，数字锁定） */
  result: string
}

/** 教育背景 */
export interface Education {
  /** 时间（锁定） */
  period: string
  /** 学校（锁定） */
  school: string
  /** 专业（锁定） */
  major: string
  /** 学历（锁定） */
  degree: string
}

/** 基础简历来源：default=内置默认模版；uploaded=用户上传文件解析；pasted=粘贴文本解析 */
export type ResumeSource = 'default' | 'uploaded' | 'pasted'

/** 基础简历数据（结构化的张晨简历） */
export interface ResumeData {
  /** 基本信息（全部锁定） */
  baseInfo: {
    name: string
    phone: string
    email: string
    avatar?: string
  }
  /** 自我评价（可改写） */
  summary: string
  /** 工作经历 */
  workExperiences: WorkExperience[]
  /** 项目经历 */
  projectExperiences: ProjectExperience[]
  /** 教育背景（锁定） */
  education: Education
  /** 个人技能（可改写呈现方式） */
  skills: Bullet[]
}

/** JD 解析结果 */
export interface JdAnalysis {
  /** 岗位名称 */
  jobTitle: string
  /** 招聘公司名称（JD 中未提及时为空字符串） */
  company: string
  /** 关键词（匹配度计算核心） */
  keywords: string[]
  /** 硬技能要求 */
  requiredSkills: string[]
  /** 职责要点 */
  responsibilities: string[]
  /** 加分项 */
  niceToHave: string[]
}

/** 改写对照 */
export interface RewriteDiff {
  /** 字段路径，如 workExperiences[0].bullets[2] */
  field: string
  /** 改写前 */
  before: string
  /** 改写后 */
  after: string
}

/** 评分等级 */
export type ScoreGrade = 'excellent' | 'good' | 'fair' | 'weak'

/** 单个评分维度 */
export interface ScoreDimension {
  /** 维度键 */
  key: 'keyword' | 'skill' | 'responsibility' | 'richness'
  /** 维度名称 */
  label: string
  /** 维度得分 0-100 */
  score: number
  /** 权重（0-1，各维度之和为 1） */
  weight: number
}

/** 多维评分结果 */
export interface DimensionalScore {
  /** 加权总分 0-100 */
  total: number
  /** 总分等级 */
  grade: ScoreGrade
  /** 各维度明细 */
  dimensions: ScoreDimension[]
}

/** AI 点评结果 */
export interface AiReview {
  /** 整体匹配评语 */
  comment: string
  /** 具体改进建议（3-5 条） */
  suggestions: string[]
}

/** 匹配结果 */
export interface MatchResult {
  /** 匹配度 0-100（关键词覆盖，保留兼容） */
  score: number
  /** 命中关键词 */
  hitKeywords: string[]
  /** 缺失关键词 */
  missKeywords: string[]
  /** 多维评分（改写后本地计算） */
  dimensional: DimensionalScore
  /** 改写后简历（仅改写层变化） */
  rewritten: ResumeData
  /** 改写对照列表 */
  diff: RewriteDiff[]
}

/** 大模型对话消息 */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

/** 改写归档记录：一次完整改写的快照，用于历史追溯与重新载入 */
export interface RewriteRecord {
  /** 记录唯一 ID（时间戳 + 随机串） */
  id: string
  /** 目标公司（JD 提取，可为空，允许用户补填） */
  company: string
  /** 目标岗位 */
  jobTitle: string
  /** JD 原文（截断存储，用于回溯） */
  jdText: string
  /** 综合评分 0-100 */
  score: number
  /** 是否达标（≥目标分） */
  reached: boolean
  /** 改写后简历快照 */
  resume: ResumeData
  /** 当时的 JD 解析结果（重新载入时复原匹配上下文） */
  jdAnalysis: JdAnalysis
  /** 归档时间（毫秒时间戳） */
  createdAt: number
}
