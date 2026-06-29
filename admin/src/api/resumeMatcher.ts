/**
 * 简历智能匹配工具 - 大模型调用封装
 *
 * 直连用户在设置页配置的 OpenAI 兼容接口（baseURL + apiKey + model）。
 * 因目标接口与项目后端不同（独立 baseURL 与鉴权头），此处用独立 axios 实例，
 * 不复用项目 @/utils/http 封装。Key 由调用方传入，绝不硬编码。
 */
import axios from 'axios'
import type { AxiosInstance } from 'axios'
import type {
  AiReview,
  ChatMessage,
  JdAnalysis,
  LlmConfig,
  ResumeData,
  RewriteMode,
  TestConnectionResult
} from '@/types/resumeMatcher'
import { ZHANG_CHEN_RESUME } from '@/data/resumeTemplate'
import { recognizeImageLocally } from '@/utils/resume/localOcr'
import {
  testConnectionMock,
  chatCompletionMock,
  recognizeImageTextMock,
  analyzeJdMock,
  rewriteResumeMock,
  reviewResumeMock,
  parseResumeTextMock,
  polishFieldMock
} from '@/mock/resumeMatcher'

const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true'

/** 配置是否完整（三项齐全） */
function isConfigComplete(config: LlmConfig): boolean {
  return !!config.baseURL && !!config.apiKey && !!config.model
}

/**
 * 是否走 Mock 降级
 *
 * 大模型是用户自配的外部服务，与「项目无后端」的框架 Mock 无关：
 * 只要用户填了完整配置就直连真实接口；仅当未配置且框架开启 Mock 时才降级演示。
 */
function shouldUseMock(config: LlmConfig): boolean {
  return USE_MOCK && !isConfigComplete(config)
}

/** 校验配置是否完整 */
function assertConfig(config: LlmConfig): void {
  if (!isConfigComplete(config)) {
    throw new Error('大模型配置不完整，请先在设置页填写接口地址、密钥与模型名')
  }
}

/** 规范化 baseURL：去掉结尾多余斜杠 */
function normalizeBaseURL(baseURL: string): string {
  return baseURL.trim().replace(/\/+$/, '')
}

/**
 * 大模型代理地址（规避 CORS）
 *
 * 第三方大模型接口大多未对浏览器开放 CORS，直连会被拦截。
 * 因此所有请求统一发往代理服务，真实接口地址通过 X-LLM-Base-URL 头透传，
 * 由代理在服务端转发，从根本上规避跨域。
 * - 开发环境：指向独立代理服务（VITE_LLM_PROXY_URL，如 http://127.0.0.1:7002/llm-proxy）
 * - 生产环境：同源相对路径 /llm-proxy，由 nginx 反向代理到代理服务
 */
const LLM_PROXY_URL = (import.meta.env.VITE_LLM_PROXY_URL as string) || '/llm-proxy'

/** 创建大模型 axios 实例（经代理服务转发，规避 CORS） */
function createClient(config: LlmConfig): AxiosInstance {
  return axios.create({
    baseURL: LLM_PROXY_URL,
    timeout: 60000,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
      // 真实大模型接口地址，由代理读取后转发
      'X-LLM-Base-URL': normalizeBaseURL(config.baseURL)
    }
  })
}

/** 从上游错误响应体中提取大模型返回的真实错误信息（外部数据不可信，逐层兜底） */
function extractUpstreamMessage(data: unknown): string {
  if (typeof data === 'string') {
    return data.trim().slice(0, 300)
  }
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>
    // OpenAI 兼容格式：{ error: { message } }
    const err = obj.error
    if (err && typeof err === 'object') {
      const msg = (err as Record<string, unknown>).message
      if (typeof msg === 'string' && msg.trim()) return msg.trim().slice(0, 300)
    }
    // 本地代理格式：{ error: "..." }
    if (typeof err === 'string' && err.trim()) return err.trim().slice(0, 300)
    // 兜底：{ message: "..." }
    if (typeof obj.message === 'string' && obj.message.trim()) {
      return obj.message.trim().slice(0, 300)
    }
  }
  return ''
}

/** 将外部异常转换为用户可读的中文文案 */
function toFriendlyError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    if (error.code === 'ECONNABORTED') {
      return '连接超时，请检查网络或接口地址'
    }
    const status = error.response?.status
    // 上游大模型返回的真实错误信息（如「模型不支持图片输入」），优先展示
    const upstream = extractUpstreamMessage(error.response?.data)
    if (status === 401 || status === 403) {
      return 'API Key 无效或无权限，请检查密钥'
    }
    if (status === 404) {
      return '接口地址不存在，请检查 baseURL'
    }
    if (status === 429) {
      return '请求过于频繁，请稍后再试'
    }
    if (status && status >= 500) {
      // 5xx 错误体可能来自网关并含内部信息，可信度低于 400，更保守地截断
      return upstream ? `大模型服务异常：${upstream.slice(0, 100)}` : '大模型服务异常，请稍后再试'
    }
    if (!error.response) {
      return '网络连接失败，请检查网络或接口地址'
    }
    // 400 等客户端错误：透出上游真实原因，便于定位（如模型不支持图片、参数非法）
    if (upstream) {
      return `请求失败（${status}）：${upstream}`
    }
    return `请求失败（${status}）`
  }
  return error instanceof Error ? error.message : '未知错误'
}

/** 对话补全可选参数 */
export interface ChatCompletionOptions {
  /**
   * 输出 token 上限。结构化输出任务（改写/解析整份简历）必须显式调高，
   * 否则部分厂商默认上限偏低（如 Kimi、GLM 默认仅 1024），会导致 JSON 被截断。
   */
  maxTokens?: number
}

/**
 * 对话补全：发送消息列表，返回模型回复文本
 *
 * 异常统一经 toFriendlyError 转换为中文文案后抛出，
 * 调用方（设置/JD解析/匹配改写等模块）可直接展示 error.message。
 * @param config 大模型配置
 * @param messages 对话消息列表
 * @param options 可选参数（如输出上限 maxTokens）
 * @returns 模型回复的文本内容
 */
export async function chatCompletion(
  config: LlmConfig,
  messages: ChatMessage[],
  options?: ChatCompletionOptions
): Promise<string> {
  if (shouldUseMock(config)) {
    return new Promise((resolve) => setTimeout(() => resolve(chatCompletionMock()), 300))
  }

  assertConfig(config)
  const client = createClient(config)

  let content: unknown
  let finishReason: unknown
  try {
    const body: Record<string, unknown> = {
      model: config.model,
      messages,
      temperature: 0.3
    }
    // 仅在显式指定时携带 max_tokens，避免覆盖未传场景下厂商的合理默认
    if (options?.maxTokens && options.maxTokens > 0) {
      body.max_tokens = options.maxTokens
    }
    const res = await client.post('/chat/completions', body)
    content = res?.data?.choices?.[0]?.message?.content
    finishReason = res?.data?.choices?.[0]?.finish_reason
  } catch (error) {
    // 统一错误边界：外部异常转为可读中文文案
    throw new Error(toFriendlyError(error))
  }

  // 校验外部返回结构，外部数据不可信
  if (typeof content !== 'string') {
    throw new Error('响应结构异常，请检查接口地址是否为 OpenAI 兼容协议')
  }
  // 输出因达到长度上限被截断：结构化 JSON 必然不完整，明确抛出供上层识别与重试。
  // 文案含「截断」关键字，迭代改写据此判定为可重试的内容质量问题而非系统级错误。
  if (finishReason === 'length') {
    throw new Error(
      '大模型输出被截断（达到长度上限），结果不完整，请重试或在模型配置中换用输出上限更高的模型'
    )
  }
  return content
}

/**
 * 启发式判断模型是否可能支持图片输入（vision）
 *
 * 仅按模型名特征粗判，用于决定「先尝试模型识别还是直接走本地 OCR」。
 * 判断不准也无妨：判为支持但实际不支持时，请求失败会自动降级到本地 OCR；
 * 判为不支持则跳过模型直接本地 OCR，避免一次注定失败的请求浪费 token。
 */
function maybeSupportsVision(model: string): boolean {
  const m = model.toLowerCase()
  // 常见 vision 模型名特征：vl / vision / 4o / gpt-4.1 / glm-4v / claude-3+ / gemini / qwen-vl 等
  return /vl|vision|4o|gpt-4\.1|4v|glm-4v|gpt-4-turbo|claude-3|claude-4|gemini|pixtral|llava|internvl/.test(
    m
  )
}

/** 截图识别的提示词（纯 OCR，不润色改写） */
const OCR_PROMPT =
  '请识别这张截图中的全部文字并原样输出（用于岗位 JD 录入）。' +
  '只输出图中文字本身，保留自然换行，不要翻译、不要解释、不要补充任何内容。' +
  '若图中没有文字，只回复：无文字。'

/** 通过大模型 vision 接口识别图片文字（要求模型支持图片输入），失败抛 isVisionUnsupported 标记的错误 */
async function recognizeImageByModel(config: LlmConfig, imageDataUrl: string): Promise<string> {
  const client = createClient(config)
  let content: unknown
  try {
    const res = await client.post('/chat/completions', {
      model: config.model,
      temperature: 0,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: OCR_PROMPT },
            { type: 'image_url', image_url: { url: imageDataUrl } }
          ]
        }
      ]
    })
    content = res?.data?.choices?.[0]?.message?.content
  } catch (error) {
    // 400 通常意味着模型不支持图片输入（image_url 变体不被接受），标记供上层降级
    const visionUnsupported = axios.isAxiosError(error) && error.response?.status === 400
    const wrapped = new Error(toFriendlyError(error)) as Error & { isVisionUnsupported?: boolean }
    wrapped.isVisionUnsupported = visionUnsupported
    throw wrapped
  }

  if (typeof content !== 'string') {
    throw new Error('识别失败，请重试')
  }
  const text = content.trim()
  if (!text || text === '无文字') {
    throw new Error('未识别到文字，请确认截图清晰且包含文本')
  }
  return text
}

/**
 * 截图文字识别（vision 模型优先，自动降级本地 OCR）
 *
 * 流程：先按模型名判断是否可能支持图片输入——
 * - 可能支持：调用模型 vision 接口识别（质量最佳）；若因不支持图片而失败，自动降级本地 OCR；
 * - 不支持：直接走浏览器端本地 OCR（tesseract.js），不发起注定失败的请求。
 * 这样无论用户配置的是否为 vision 模型，截图识别都可用，不再出现 image_url 不被接受的报错。
 * @param config 大模型配置
 * @param imageDataUrl 图片的 base64 dataURL（形如 data:image/png;base64,xxx）
 * @returns 识别出的纯文本（已去除首尾空白）
 */
export async function recognizeImageText(config: LlmConfig, imageDataUrl: string): Promise<string> {
  if (shouldUseMock(config)) {
    return new Promise((resolve) => setTimeout(() => resolve(recognizeImageTextMock()), 300))
  }

  assertConfig(config)
  // 外部输入校验：必须是合法的图片 dataURL
  if (!/^data:image\/[a-zA-Z+]+;base64,/.test(imageDataUrl)) {
    throw new Error('图片格式异常，请重新粘贴或上传截图')
  }
  // 防御性大小校验：base64 约为原文件的 4/3，10MB 文件约对应 14MB 字符串
  if (imageDataUrl.length > 14 * 1024 * 1024) {
    throw new Error('图片过大，请上传 10MB 以内的截图')
  }

  // 纯文本模型：跳过模型识别，直接本地 OCR
  if (!maybeSupportsVision(config.model)) {
    return recognizeImageLocally(imageDataUrl)
  }

  // 可能支持 vision：先试模型识别，因不支持图片失败时降级本地 OCR
  try {
    return await recognizeImageByModel(config, imageDataUrl)
  } catch (error) {
    const visionUnsupported = (error as { isVisionUnsupported?: boolean })?.isVisionUnsupported
    if (visionUnsupported) {
      return recognizeImageLocally(imageDataUrl)
    }
    throw error instanceof Error ? error : new Error('识别失败，请重试')
  }
}

/**
 * 测试连接：发送一条极短消息验证配置可用性
 * @param config 大模型配置
 * @returns 测试结果（是否连通 + 文案）
 */
export async function testConnection(config: LlmConfig): Promise<TestConnectionResult> {
  if (shouldUseMock(config)) {
    return new Promise((resolve) => setTimeout(() => resolve(testConnectionMock()), 300))
  }

  try {
    assertConfig(config)
    await chatCompletion(config, [{ role: 'user', content: 'ping' }])
    return { ok: true, message: '连接成功' }
  } catch (error) {
    // chatCompletion 已抛出友好文案；其余异常兜底再转一次
    const message = error instanceof Error ? error.message : toFriendlyError(error)
    return { ok: false, message }
  }
}

/** 从大模型返回文本中提取 JSON 对象（容错去除 ```json 代码块包裹） */
function extractJson(text: string): unknown {
  // 优先抓取 ```...``` 代码块内的内容，否则用原文
  const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  const cleaned = (fenceMatch ? fenceMatch[1] : text).trim()
  // 优先整体解析，失败则截取首个 { 到末个 } 再试
  try {
    return JSON.parse(cleaned)
  } catch {
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1))
      } catch {
        // 截取后仍解析失败（常见于大模型截断或非法控制字符），给出中文提示
        throw new Error(
          '大模型返回的结果格式异常（JSON 不完整），请重试。若持续出现可尝试换用更强的模型'
        )
      }
    }
    throw new Error('大模型未返回有效的结构化结果，请重试')
  }
}

/** 确保为字符串数组（外部数据不可信，做兜底） */
function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
}

/**
 * 解析 JD 文本，返回结构化岗位画像
 * @param config 大模型配置
 * @param jdText 岗位需求原文
 * @returns JD 解析结果（岗位名/关键词/硬技能/职责/加分项）
 */
export async function analyzeJd(config: LlmConfig, jdText: string): Promise<JdAnalysis> {
  if (shouldUseMock(config)) {
    return new Promise((resolve) => setTimeout(() => resolve(analyzeJdMock()), 300))
  }

  // 防御性截断，避免超长文本产生不必要的 token 消耗与超时
  const safeText = jdText.slice(0, 8000)

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content:
        '你是招聘岗位需求分析助手。请从用户提供的岗位 JD 中提取结构化信息，' +
        '严格只返回 JSON，不要任何额外说明或 markdown 代码块。' +
        'JSON 字段：jobTitle(string 岗位名称)、company(string 招聘公司名称，JD 未提及则返回空字符串)、' +
        'keywords(string[] 核心关键词)、' +
        'requiredSkills(string[] 硬技能要求)、responsibilities(string[] 职责要点)、' +
        'niceToHave(string[] 加分项)。关键词需精炼，去重，每项不超过 12 字。'
    },
    { role: 'user', content: safeText }
  ]

  const raw = await chatCompletion(config, messages, { maxTokens: 2048 })
  const parsed = extractJson(raw) as Record<string, unknown>

  return {
    jobTitle: typeof parsed.jobTitle === 'string' ? parsed.jobTitle : '未识别岗位',
    company: typeof parsed.company === 'string' ? parsed.company : '',
    keywords: toStringArray(parsed.keywords),
    requiredSkills: toStringArray(parsed.requiredSkills),
    responsibilities: toStringArray(parsed.responsibilities),
    niceToHave: toStringArray(parsed.niceToHave)
  }
}

/** 构建简历改写的 system 提示词（按模式区分锁定边界与改写尺度） */
function buildRewriteSystemPrompt(mode: RewriteMode = 'faithful'): string {
  if (mode === 'deep') {
    return [
      '你是一位顶尖简历重塑专家。目标：以候选人的真实经历为素材，面向目标岗位彻底重写简历，',
      '最大化贴合岗位需求，匹配度冲刺 98 分以上。你拥有很大的改写自由度。',
      '【唯一锁定层（绝对禁止修改）】',
      '1.个人信息：姓名、电话、邮箱（原样保留）；',
      '2.每段工作经历的「公司名称」与「任职时间」（这是身份与履历锚点，原样保留，且工作经历段数、',
      '每段对应的公司与时间必须与输入保持一一对应，不可增删或调换工作经历段）；',
      '3.简历中出现的真实数字（成果数值、百分比、规模、年限等）不得凭空新增或夸大，',
      '只能沿用候选人原简历已有的真实数字。',
      '【完全放开（可自由重写、重组、增删）】',
      '岗位名称(title)、项目名称(name)、所有 tag 标签、自我评价(summary)、',
      '工作职责 bullets、项目经历(背景/内容/成果)、教育背景、个人技能。',
      '以上内容不必沿用原简历的措辞、数量与结构：可以重新归纳要点、拆分或合并条目、',
      '调整条数、用目标岗位的术语与框架重新表达，只要忠于候选人真实做过的事。',
      '【改写原则】',
      '1.结构自由：bullets / contents / skills / projectExperiences 的条目数量可按岗位需要增减，',
      '不必与输入相同；tag 可重新命名为更贴合岗位的标签；',
      '2.【原词覆盖（冲高分关键）】对「关键词」「硬技能要求」清单中的每一项，只要候选人真实经历',
      '存在相关基础，就在对应描述中用 JD 原词原样写出（如 JD 写「微服务架构」就用「微服务架构」），',
      '让岗位术语与简历精确对齐；技能清单里候选人确有基础的，明确写入技能或职责描述；',
      '3.【职责原话覆盖（冲 98 分关键）】对「职责要求」清单中的每一条，只要候选人真实经历能够呼应，',
      '就用该条职责的表述方式与术语框架重新组织对应的 bullets，使简历语言与 JD 职责精确对齐；',
      '候选人确实没做过的职责不要编造，但凡确有相关经历的，务必把 JD 职责里的关键动词与名词体现到位；',
      '4.诚实底线（不可突破）：必须基于候选人真实做过的事重写，不得虚构整段不存在的经历、',
      '不得编造未参与的项目、不得新增或抬高任何数字，候选人完全不具备的技能不得写入；',
      '5.关键词、硬技能与职责术语尽量全面覆盖，但融入到确有相关基础的描述中，不堆砌、不失真；',
      '6.保持专业简历的书面语风格与可信度，篇幅合理。',
      '【返回格式】返回与输入字段一致的合法 JSON（顶层含 summary、workExperiences、',
      'projectExperiences、education、skills）。工作经历必须返回与输入相同的段数，每段保留原 company 与 period；',
      'bullets/contents/skills/projectExperiences 的条目数可自由调整。',
      '不要任何 markdown 代码块或额外说明，直接输出 JSON。'
    ].join('')
  }
  return [
    '你是一位专业简历改写助手。在忠于候选人真实工作内容的前提下，',
    '根据目标岗位要求改写简历的「描述层」字段，使其更贴合岗位、提升匹配度，',
    '同时严格保护「锁定层」字段，连标点都不能改。',
    '【锁定层（绝对禁止修改）】公司名称、任职时间、岗位名称、学校、专业、学历、',
    '项目名称(name)、所有出现的具体数字、所有 tag 字段。',
    '【描述层（可改写）】summary、工作经历 bullets[].text、',
    '项目经历 background/result/contents[].text、个人技能 skills[].text。',
    '【改写原则】',
    '1.事实底线（绝对不可突破）：工作内容所描述的真实事实——做过的事、职责范围、',
    '负责的模块、所有数字与成果——必须忠于原文，绝不编造未发生的经历、虚构新项目、',
    '夸大职级或捏造数字；',
    '2.在事实底线之内可充分改写：允许重组句子结构、调整描述侧重与详略',
    '（但不得删除原文的限定性修饰，如「参与/部分/协助」等，不得借此弱化或拔高实际职责范围）、',
    '用目标岗位的专业术语和表达方式重新组织语言，把原本已具备但表述平淡的经历，',
    '改写得更能呼应岗位职责与关键词；',
    '3.岗位关键词自然融入，优先体现在确有相关经历的描述中，避免生硬堆砌或为凑关键词而失真；',
    '4.篇幅可在合理范围内适当增减，保持简历书面语风格与专业度，单条不过分冗长。',
    '【返回格式】严格返回与输入结构完全一致的合法 JSON（仅包含下方输入的字段），',
    '仅修改描述层字段的值，tag 字段必须与输入完全相同。',
    '不要任何 markdown 代码块或额外说明，直接输出 JSON。'
  ].join('')
}

/** 校验改写结果结构完整（防止大模型返回截断/残缺数据）
 *
 * faithful 模式：条目结构须与原简历完全一致（数组长度逐层匹配）。
 * deep 模式：结构放开——工作经历段数仍须与原简历一致（公司/时间锚点逐段对应），
 * 但 bullets/contents/skills/projectExperiences 的条目数可自由增减，只校验为数组。
 */
function assertRewriteShape(
  parsed: unknown,
  original: ResumeData,
  mode: RewriteMode = 'faithful'
): asserts parsed is ResumeData {
  const data = parsed as Partial<ResumeData>

  if (mode === 'deep') {
    // 工作经历：段数须与原简历一致（锚点逐段对应），每段 bullets 为数组即可（长度放开）
    const workOk =
      Array.isArray(data?.workExperiences) &&
      data.workExperiences.length === original.workExperiences.length &&
      data.workExperiences.every((w) => Array.isArray(w?.bullets))
    // 项目经历 / 技能：为数组即可，条目数放开
    const projOk = Array.isArray(data?.projectExperiences)
    const skillsOk = Array.isArray(data?.skills)
    if (!workOk || !projOk || !skillsOk) {
      throw new Error('改写结果结构不完整，请重试')
    }
    return
  }

  // 工作经历：数组长度 + 每段 bullets 子数组长度均需匹配
  const workOk =
    Array.isArray(data?.workExperiences) &&
    data.workExperiences.length === original.workExperiences.length &&
    data.workExperiences.every(
      (w, i) =>
        Array.isArray(w?.bullets) && w.bullets.length === original.workExperiences[i].bullets.length
    )

  // 项目经历：数组长度 + 每个项目 contents 子数组长度均需匹配
  const projOk =
    Array.isArray(data?.projectExperiences) &&
    data.projectExperiences.length === original.projectExperiences.length &&
    data.projectExperiences.every(
      (p, i) =>
        Array.isArray(p?.contents) &&
        p.contents.length === original.projectExperiences[i].contents.length
    )

  const skillsOk = Array.isArray(data?.skills) && data.skills.length === original.skills.length

  if (!workOk || !projOk || !skillsOk) {
    throw new Error('改写结果结构不完整，请重试')
  }
}

/** 改写反馈：上一轮评分暴露的薄弱项，用于引导再改写更贴合岗位 */
export interface RewriteFeedback {
  /** 上一轮综合得分 0-100 */
  lastScore: number
  /** 仍未覆盖的关键词 */
  missingKeywords: string[]
  /** 仍未体现的硬技能（硬技能维度占评分 30%，是冲高分的关键项） */
  missingSkills: string[]
  /** 命中率偏低的职责条目（职责维度占评分 20%，是提升匹配度的关键项） */
  missingResponsibilities: string[]
  /** 得分偏低的维度名称（如「硬技能匹配」「职责契合」） */
  weakDimensions: string[]
  /** 用户从 AI 点评中采纳的改进建议（按此定向优化，可选） */
  adoptedSuggestions?: string[]
}

/** 提取发给大模型的简历字段，按模式决定粒度
 *
 * faithful：仅发改写层字段（锁定层由 applyLockGuard 从 original 回填，无需发送，省 token）。
 * deep：发完整简历（含 period/education 等），让模型理解全貌以便重组；其中 company/period 由
 * 提示词标注为锚点不可改，applyLockGuard 仍会强制回填，发送只为提供上下文。
 */
function extractWritableFields(resume: ResumeData, mode: RewriteMode = 'faithful'): object {
  if (mode === 'deep') {
    return {
      summary: resume.summary,
      workExperiences: resume.workExperiences.map((w) => ({
        company: w.company, // 锚点（不可改，仅供模型对齐上下文）
        period: w.period, // 锚点（不可改）
        title: w.title,
        projects: w.projects ?? [],
        bullets: w.bullets.map((b) => ({ tag: b.tag, text: b.text }))
      })),
      projectExperiences: resume.projectExperiences.map((p) => ({
        name: p.name,
        background: p.background,
        contents: p.contents.map((c) => ({ tag: c.tag, text: c.text })),
        result: p.result
      })),
      education: { ...resume.education },
      skills: resume.skills.map((s) => ({ tag: s.tag, text: s.text }))
    }
  }
  return {
    summary: resume.summary,
    workExperiences: resume.workExperiences.map((w) => ({
      company: w.company,
      title: w.title,
      bullets: w.bullets.map((b) => ({ tag: b.tag, text: b.text }))
    })),
    projectExperiences: resume.projectExperiences.map((p) => ({
      name: p.name,
      background: p.background,
      contents: p.contents.map((c) => ({ tag: c.tag, text: c.text })),
      result: p.result
    })),
    skills: resume.skills.map((s) => ({ tag: s.tag, text: s.text }))
  }
}

/**
 * 智能改写简历描述层，使其贴合目标岗位
 *
 * 注意：返回的是大模型原始改写结果，调用方需再经 lockGuard 校验回滚锁定字段。
 * 传入 feedback 时进入「再改写」模式：聚焦上一轮未覆盖的关键词与薄弱维度，
 * 在不编造的前提下进一步贴合岗位；缺失项若为履历本身未涉及的能力，保持诚实不强行堆砌。
 * @param config 大模型配置
 * @param resume 基础简历（改写前基准）
 * @param jdAnalysis JD 解析结果
 * @param feedback 上一轮评分反馈（可选，用于迭代再改写）
 * @param mode 改写模式（faithful 忠于基础简历 / deep 深度匹配），默认 faithful
 * @returns 大模型改写后的简历（未经锁定校验）
 */
export async function rewriteResume(
  config: LlmConfig,
  resume: ResumeData,
  jdAnalysis: JdAnalysis,
  feedback?: RewriteFeedback,
  mode: RewriteMode = 'faithful'
): Promise<ResumeData> {
  if (shouldUseMock(config)) {
    return new Promise((resolve) => setTimeout(() => resolve(rewriteResumeMock(resume)), 300))
  }

  const baseContent = [
    `目标岗位：${jdAnalysis.jobTitle}`,
    `关键词：${jdAnalysis.keywords.join('、')}`,
    jdAnalysis.requiredSkills.length
      ? `硬技能要求（候选人确有相关基础的，请在描述或技能项中用原词体现）：${jdAnalysis.requiredSkills.join('、')}`
      : '',
    `职责要求：\n${jdAnalysis.responsibilities.join('\n')}`
  ].filter(Boolean)

  // 再改写：附带上一轮反馈，引导聚焦薄弱项（但守诚实底线，不编造）
  if (feedback) {
    // lastScore>0 才是真正的「上一轮」迭代；首轮注入采纳建议时 lastScore=0，跳过评分措辞避免误导
    if (feedback.lastScore > 0) {
      baseContent.push(
        '',
        `【上一轮评分】综合 ${feedback.lastScore} 分，尚未达到目标分，请在不编造的前提下进一步优化以尽量提高综合匹配度。`,
        feedback.missingKeywords.length
          ? `仍未体现的关键词：${feedback.missingKeywords.join('、')}。若候选人履历确有相关经历，请在对应描述中自然体现；若履历本身未涉及，请勿强行编造。`
          : '关键词已基本覆盖，请优化职责与技能描述的贴合度。',
        feedback.missingSkills.length
          ? `仍未体现的硬技能：${feedback.missingSkills.join('、')}。候选人确有相关基础的，请用原词写入个人技能或职责描述；完全不具备的不要编造。`
          : '',
        feedback.missingResponsibilities.length
          ? `与简历呼应不足的职责要求：\n${feedback.missingResponsibilities.map((r, i) => `${i + 1}. ${r}`).join('\n')}\n候选人确有相关经历的，请用上述职责的表述方式与关键动词/名词重新组织对应描述，使其与 JD 精确对齐；确实没做过的不要编造。`
          : '',
        feedback.weakDimensions.length
          ? `偏弱维度：${feedback.weakDimensions.join('、')}，请针对性优化相关描述的措辞与岗位呼应。`
          : ''
      )
    }
    // 用户采纳的 AI 点评建议：作为定向优化指令，优先按此调整（仍守不编造底线）
    if (feedback.adoptedSuggestions?.length) {
      baseContent.push(
        '【用户采纳的改进建议（请逐条落实到对应描述中，但不得编造未发生的经历或数字）】',
        ...feedback.adoptedSuggestions.map((s, i) => `${i + 1}. ${s}`)
      )
    }
  }

  const writableLabel =
    mode === 'deep'
      ? '原始简历（公司名与任职时间为锚点不可改，其余可自由重写重组）'
      : '原始简历（仅改写层字段）'
  const userContent = [
    ...baseContent,
    '',
    `${writableLabel}：\n${JSON.stringify(extractWritableFields(resume, mode))}`
  ].join('\n')

  const messages: ChatMessage[] = [
    { role: 'system', content: buildRewriteSystemPrompt(mode) },
    { role: 'user', content: userContent }
  ]

  // 改写需输出整份简历 JSON，给足输出上限避免被截断（截断会导致 JSON 不完整）
  const raw = await chatCompletion(config, messages, { maxTokens: 4096 })
  const parsed = extractJson(raw)
  assertRewriteShape(parsed, resume, mode)
  return parsed
}

/**
 * AI 点评：让大模型从 HR 视角评估改写后简历与岗位的匹配，给出评语与改进建议
 *
 * 与本地多维评分互补——本地分是客观规则基线，此处是主观经验建议。
 * 仅传改写后简历全文摘要与 JD 要点，避免超长 token；结果做结构校验与兜底。
 * @param config 大模型配置
 * @param resumeText 改写后简历的全文（已展平）
 * @param jdAnalysis JD 解析结果
 * @returns 匹配评语与改进建议
 */
export async function reviewResume(
  config: LlmConfig,
  resumeText: string,
  jdAnalysis: JdAnalysis
): Promise<AiReview> {
  if (shouldUseMock(config)) {
    return new Promise((resolve) => setTimeout(() => resolve(reviewResumeMock()), 300))
  }

  const userContent = [
    `目标岗位：${jdAnalysis.jobTitle}`,
    `岗位关键词：${jdAnalysis.keywords.join('、')}`,
    `硬技能要求：${jdAnalysis.requiredSkills.join('、')}`,
    `职责要点：\n${jdAnalysis.responsibilities.join('\n')}`,
    '',
    `改写后简历全文：\n${resumeText.slice(0, 4000)}`
  ].join('\n')

  const messages: ChatMessage[] = [
    {
      role: 'system',
      content:
        '你是资深招聘官，请从该岗位 HR 视角评估候选人简历的匹配情况。' +
        '严格只返回 JSON，不要任何额外说明或 markdown 代码块。' +
        'JSON 字段：comment(string，一段不超过 120 字的整体匹配评语，客观中肯)、' +
        'suggestions(string[]，3-5 条具体可执行的改进建议，每条不超过 40 字)。' +
        '建议须基于简历已有内容的表达优化，不得要求编造不存在的经历或数字。'
    },
    { role: 'user', content: userContent }
  ]

  const rawReview = await chatCompletion(config, messages, { maxTokens: 1024 })
  const parsedReview = extractJson(rawReview) as Record<string, unknown>

  const comment =
    typeof parsedReview.comment === 'string' && parsedReview.comment.trim()
      ? parsedReview.comment.trim()
      : '未获取到有效评语，请重试。'
  // 外部数据兜底：建议条数封顶 8 条，防止模型异常返回超长列表
  const suggestions = toStringArray(parsedReview.suggestions).slice(0, 8)

  return { comment, suggestions }
}

/** 取字符串字段，非字符串时回退默认值 */
function toStr(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

/** 将解析出的 bullet 列表归一化（tag + text 双字段，过滤空项） */
function toBullets(value: unknown): { tag: string; text: string }[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => {
      const obj = (item ?? {}) as Record<string, unknown>
      return { tag: toStr(obj.tag), text: toStr(obj.text) }
    })
    .filter((b) => b.text || b.tag)
}

/** 取电话号码：仅保留含足够位数的有效号码，过滤「暂无」「N/A」等占位符 */
function toPhone(value: unknown): string {
  const raw = toStr(value)
  // 至少 7 位数字才视为有效电话，否则回退空串
  const digits = raw.replace(/\D/g, '')
  return digits.length >= 7 ? raw : ''
}

/** 取邮箱：需匹配基本邮箱格式，否则回退空串 */
function toEmail(value: unknown): string {
  const raw = toStr(value)
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? raw : ''
}

/**
 * 将大模型返回的简历对象归一化为合法 ResumeData
 *
 * 外部数据不可信：缺失字段用默认模版兜底，数组逐项校验，
 * 确保返回结构始终满足 ResumeData，避免后续改写/评分环节崩溃。
 */
function normalizeResume(parsed: unknown): ResumeData {
  const d = (parsed ?? {}) as Record<string, unknown>
  const info = (d.baseInfo ?? {}) as Record<string, unknown>
  const edu = (d.education ?? {}) as Record<string, unknown>
  const works = Array.isArray(d.workExperiences) ? d.workExperiences : []
  const projects = Array.isArray(d.projectExperiences) ? d.projectExperiences : []

  return {
    baseInfo: {
      name: toStr(info.name, '未填写'),
      phone: toPhone(info.phone),
      email: toEmail(info.email),
      avatar: toStr(info.avatar) || undefined
    },
    summary: toStr(d.summary),
    workExperiences: works.map((w) => {
      const obj = (w ?? {}) as Record<string, unknown>
      return {
        period: toStr(obj.period),
        company: toStr(obj.company),
        title: toStr(obj.title),
        projects: toStringArray(obj.projects),
        bullets: toBullets(obj.bullets)
      }
    }),
    projectExperiences: projects.map((p) => {
      const obj = (p ?? {}) as Record<string, unknown>
      return {
        name: toStr(obj.name),
        background: toStr(obj.background),
        contents: toBullets(obj.contents),
        result: toStr(obj.result)
      }
    }),
    education: {
      period: toStr(edu.period),
      school: toStr(edu.school),
      major: toStr(edu.major),
      degree: toStr(edu.degree)
    },
    skills: toBullets(d.skills)
  }
}

/** 构建简历结构化解析的 system 提示词 */
function buildParseSystemPrompt(): string {
  return [
    '你是简历结构化解析助手。请将用户提供的简历纯文本解析为结构化 JSON，',
    '严格只返回 JSON，不要任何额外说明或 markdown 代码块。',
    '【JSON 结构】{',
    '"baseInfo":{"name":"姓名","phone":"电话","email":"邮箱"},',
    '"summary":"自我评价/个人简介",',
    '"workExperiences":[{"period":"任职时间","company":"公司全称","title":"岗位名称",',
    '"projects":["参与项目描述"],"bullets":[{"tag":"四字标签","text":"职责描述"}]}],',
    '"projectExperiences":[{"name":"项目名称","background":"项目背景",',
    '"contents":[{"tag":"四字标签","text":"项目内容"}],"result":"项目成果"}],',
    '"education":{"period":"时间","school":"学校","major":"专业","degree":"学历"},',
    '"skills":[{"tag":"技能分类","text":"技能描述"}]}',
    '【要求】1.忠实于原文，绝不编造原文没有的经历、公司、数字；',
    '2.原文缺失的字段填空字符串，不要臆造；',
    '3.bullets/contents 的 tag 用 2-4 字概括该条要点；',
    '4.summary 取原文的自我评价段落，无则留空。'
  ].join('')
}

/**
 * 将简历纯文本结构化为 ResumeData
 *
 * 文本来源可为 Word/PDF 提取或图片 OCR 或用户粘贴。返回结果经 normalizeResume
 * 强制归一化，缺失字段兜底，确保结构合法。Mock 模式返回内置默认模版。
 * @param config 大模型配置
 * @param resumeText 简历纯文本
 * @returns 结构化简历数据
 */
export async function parseResumeText(config: LlmConfig, resumeText: string): Promise<ResumeData> {
  if (shouldUseMock(config)) {
    return new Promise((resolve) =>
      setTimeout(() => resolve(parseResumeTextMock(ZHANG_CHEN_RESUME)), 300)
    )
  }

  const text = resumeText.trim()
  // 外部输入校验：过短文本不足以构成简历
  if (text.length < 30) {
    throw new Error('简历内容过短，无法解析，请确认文件内容完整')
  }
  // 防御性截断，控制 token 消耗
  const safeText = text.slice(0, 12000)

  const messages: ChatMessage[] = [
    { role: 'system', content: buildParseSystemPrompt() },
    { role: 'user', content: safeText }
  ]

  // 解析整份简历 JSON 输出较长，给足输出上限避免被截断
  const raw = await chatCompletion(config, messages, { maxTokens: 4096 })
  const parsed = extractJson(raw)
  const resume = normalizeResume(parsed)

  // 结构兜底校验：至少要有姓名或一段工作/项目经历，否则视为解析失败
  if (resume.baseInfo.name === '未填写' && !resume.workExperiences.length) {
    throw new Error('未能从内容中识别出有效简历信息，请检查文件或改用图片识别')
  }
  return resume
}

/** 单字段润色的上下文（可选，用于让润色更贴合目标岗位） */
export interface PolishContext {
  /** 目标岗位名称 */
  jobTitle?: string
  /** 岗位关键词 */
  keywords?: string[]
}

/** 单字段润色入参 */
export interface PolishFieldParams {
  /** 字段标签，如「自我评价」「需求梳理」（仅作提示，不参与改写） */
  fieldLabel: string
  /** 字段当前文本（改写基准） */
  currentText: string
  /** 用户的润色指令，如「更突出 AIoT 经验」「精简到两句」 */
  instruction: string
  /** 可选截图（base64 dataURL），让模型结合图片理解需求 */
  imageDataUrl?: string
  /** 可选岗位上下文 */
  context?: PolishContext
}

/** 构建单字段润色的 system 提示词（强约束：只润色不编造，锁定层数字不可改） */
function buildPolishSystemPrompt(): string {
  return [
    '你是一位专业简历润色助手。用户会给你简历中的某一段描述文本和润色要求，',
    '你只需根据要求优化这一段文本的表达，并直接返回优化后的纯文本。',
    '【硬约束】1.绝不编造原文没有的经历、公司、项目或数字；',
    '2.原文中的具体数字、专有名词、公司/项目/岗位名称必须原样保留，连数值都不能改；',
    '3.只调整措辞、语序、详略与岗位呼应，不改变事实；',
    '4.优化后长度与原文偏差不超过 40%，保持简历书面语风格。',
    '【输出格式】只返回优化后的这一段文本本身，不要任何解释、前后缀、引号或 markdown。',
    '若用户要求涉及修改锁定的事实（如篡改数字、编造经历），请忽略该部分，仅做合理的表达优化。'
  ].join('')
}

/**
 * 润色简历单个改写层字段
 *
 * 用于预览微调页的 AI 助手：用户选中某段可编辑文本，配合文字指令（可选截图）
 * 让模型局部润色。仅返回优化后的纯文本，由调用方决定是否采纳写回。
 * 锁定层字段不会进入此流程（页面侧只允许改写层字段聚焦）。
 * @param config 大模型配置
 * @param params 润色入参（字段文本、指令、可选截图与岗位上下文）
 * @returns 润色后的纯文本（已去除首尾空白）
 */
export async function polishField(config: LlmConfig, params: PolishFieldParams): Promise<string> {
  if (shouldUseMock(config)) {
    return new Promise((resolve) =>
      setTimeout(() => resolve(polishFieldMock(params.currentText)), 300)
    )
  }

  assertConfig(config)

  // 外部输入校验
  const currentText = params.currentText.trim()
  const instruction = params.instruction.trim()
  if (!currentText) {
    throw new Error('当前字段内容为空，无需润色')
  }
  if (!instruction) {
    throw new Error('请先描述你希望如何修改这段内容')
  }

  // 截图为可选项：若提供则做与 OCR 一致的格式与大小校验
  const hasImage = !!params.imageDataUrl
  if (hasImage) {
    const url = params.imageDataUrl as string
    if (!/^data:image\/[a-zA-Z+]+;base64,/.test(url)) {
      throw new Error('图片格式异常，请重新粘贴或上传截图')
    }
    if (url.length > 14 * 1024 * 1024) {
      throw new Error('图片过大，请上传 10MB 以内的截图')
    }
  }

  // 带图且模型不支持 vision：先本地 OCR 把截图转文字，后续以纯文本请求，避免 image_url 报错
  let ocrText = ''
  const useVisionForImage = hasImage && maybeSupportsVision(config.model)
  if (hasImage && !useVisionForImage) {
    // OCR 失败如实报错：用户特意附了截图，静默忽略会产出不符其意图的结果
    ocrText = await recognizeImageLocally(params.imageDataUrl as string)
  }

  // 拼装用户消息文本：字段标签 + 岗位上下文 + 当前文本 + 润色要求 + 截图说明/OCR文字
  const ctx = params.context
  const imageNote = useVisionForImage
    ? '（用户附带了一张截图，请结合截图理解其修改意图）'
    : ocrText
      ? `（用户附带截图，其文字内容如下，请结合理解其修改意图）：\n${ocrText}`
      : ''
  const userText = [
    ctx?.jobTitle ? `目标岗位：${ctx.jobTitle}` : '',
    ctx?.keywords?.length ? `岗位关键词：${ctx.keywords.join('、')}` : '',
    `需要润色的字段：${params.fieldLabel}`,
    `当前内容：\n${currentText}`,
    `润色要求：${instruction}`,
    imageNote
  ]
    .filter(Boolean)
    .join('\n')

  // 仅当模型支持 vision 时走多模态 messages（image_url），否则一律纯文本
  const userContent = useVisionForImage
    ? [
        { type: 'text', text: userText },
        { type: 'image_url', image_url: { url: params.imageDataUrl as string } }
      ]
    : userText

  // 多模态消息（image_url content）结构与 ChatMessage 类型不兼容，故直连 client，
  // 不复用 chatCompletion（与 recognizeImageText 一致）。若 chatCompletion 后续新增
  // 通用中间件（重试/计量），此处需同步。
  const client = createClient(config)
  let content: unknown
  try {
    const res = await client.post('/chat/completions', {
      model: config.model,
      temperature: 0.3,
      messages: [
        { role: 'system', content: buildPolishSystemPrompt() },
        { role: 'user', content: userContent }
      ]
    })
    content = res?.data?.choices?.[0]?.message?.content
  } catch (error) {
    // 统一错误边界：外部异常转为可读中文文案。
    // 带图走 vision 时若因不支持图片失败，自动改用本地 OCR 后重试一次纯文本润色
    if (useVisionForImage && axios.isAxiosError(error) && error.response?.status === 400) {
      return polishField(config, { ...params, imageDataUrl: undefined, instruction })
    }
    throw new Error(toFriendlyError(error))
  }

  // 校验外部返回结构，外部数据不可信
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('未获取到有效的润色结果，请重试')
  }
  return content.trim()
}
