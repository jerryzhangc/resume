/**
 * 简历智能匹配工具 - Mock 数据
 *
 * 仅用于无网/无 Key 演示降级。真实场景下大模型为外部直连接口，不走 Mock。
 * 当 VITE_USE_MOCK=true 时，测试连接返回固定成功结果，不真正发起请求。
 */
import type { AiReview, JdAnalysis, ResumeData, TestConnectionResult } from '@/types/resumeMatcher'

/** Mock：测试连接固定返回成功 */
export function testConnectionMock(): TestConnectionResult {
  return {
    ok: true,
    message: '连接成功（Mock 模式）'
  }
}

/** Mock：对话补全固定返回一段示例文本 */
export function chatCompletionMock(): string {
  return 'OK'
}

/** Mock：截图文字识别（无网/无 Key 演示用，返回一段示例 JD 文本） */
export function recognizeImageTextMock(): string {
  return [
    '【Mock 演示】AI 产品经理',
    '岗位职责：负责 AI 产品从 0 到 1 的规划与全生命周期管理，协同研发、算法、硬件推进落地。',
    '任职要求：3 年以上 B 端产品经验，熟悉大模型应用与需求拆解，具备较强跨团队协作能力。'
  ].join('\n')
}

/** Mock：JD 解析固定返回一份示例画像（无网/无 Key 演示用） */
export function analyzeJdMock(): JdAnalysis {
  return {
    jobTitle: 'AI 产品经理',
    company: '示例科技有限公司',
    keywords: ['AIoT', '产品规划', 'PRD', '需求分析', '跨团队协作', '数据驱动', '大模型应用'],
    requiredSkills: ['B端产品设计', '原型设计', '需求拆解', 'AI 视觉/算法协同', 'MQTT/物联网'],
    responsibilities: [
      '负责 AI 产品从 0 到 1 的规划与全生命周期管理',
      '挖掘行业需求，输出 PRD、原型及产品规范',
      '协同研发、算法、硬件团队推进方案落地',
      '基于数据复盘驱动产品迭代优化'
    ],
    niceToHave: ['有智能硬件/机器人行业经验', '熟悉 RAG 知识库落地', '具备 UI 设计能力']
  }
}

/**
 * Mock：简历改写（无网/无 Key 演示用）
 * 返回原简历副本，仅对自我评价做轻量改写，模拟改写效果
 * @param resume 原始简历
 * @returns 改写后简历副本
 */
export function rewriteResumeMock(resume: ResumeData): ResumeData {
  const cloned: ResumeData = JSON.parse(JSON.stringify(resume))
  cloned.summary = `【已针对目标岗位优化】${cloned.summary}`
  return cloned
}

/**
 * Mock：简历结构化解析（无网/无 Key 演示用）
 * 直接返回传入的默认模版副本，模拟解析效果
 * @param fallback 内置默认简历模版
 * @returns 结构化简历副本
 */
export function parseResumeTextMock(fallback: ResumeData): ResumeData {
  return JSON.parse(JSON.stringify(fallback))
}

/** Mock：AI 点评（无网/无 Key 演示用，返回固定评语与建议） */
export function reviewResumeMock(): AiReview {
  return {
    comment:
      '【Mock 演示】整体与目标岗位匹配度良好，产品规划与跨团队协作经历贴合岗位核心要求，建议进一步强化与岗位关键词的呼应。',
    suggestions: [
      '在自我评价中前置 1-2 个岗位核心关键词',
      '将项目成果的量化数字提到句首，增强说服力',
      '补充与岗位职责直接对应的动词描述',
      '精简与目标岗位关联较弱的表述'
    ]
  }
}

/**
 * Mock：单字段润色（无网/无 Key 演示用）
 * 在原文前加一句演示前缀，模拟润色效果，不改动原文事实
 * @param currentText 字段当前文本
 * @returns 模拟润色后的文本
 */
export function polishFieldMock(currentText: string): string {
  return `【已优化表达】${currentText}`
}
