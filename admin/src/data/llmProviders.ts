/**
 * 简历智能匹配工具 - 大模型厂商预设
 *
 * 提供主流厂商的 OpenAI 兼容接口地址与常用模型名，便于用户在设置页快速选择。
 * 选择厂商后自动带出 baseURL 与示例模型名（均可手动修改），API Key 始终由用户手填。
 * 注意：各厂商接口地址与模型名可能随官方调整而变化，如有出入以官方文档为准。
 */
import type { LlmProvider } from '@/types/resumeMatcher'

/** 单个厂商预设 */
export interface ProviderPreset {
  /** 厂商标识 */
  value: LlmProvider
  /** 展示名称 */
  label: string
  /** OpenAI 兼容接口地址（baseURL） */
  baseURL: string
  /** 推荐的默认模型名（支持图片识别优先，用于截图 OCR） */
  defaultModel: string
  /** 模型名输入框占位提示 */
  modelPlaceholder: string
  /** 申请 API Key 的官方地址 */
  apiKeyUrl: string
}

/** 厂商预设列表（custom 置于末尾，供自定义接口使用） */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    value: 'deepseek',
    label: 'DeepSeek 深度求索',
    baseURL: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    modelPlaceholder: '如 deepseek-chat（注意：DeepSeek 暂不支持图片识别）',
    apiKeyUrl: 'https://platform.deepseek.com/api_keys'
  },
  {
    value: 'xiaomi',
    label: '小米 MiMo',
    baseURL: 'https://platform.xiaomimimo.com',
    defaultModel: 'mimo-vl-7b-rl',
    modelPlaceholder: '如 mimo-vl-7b-rl（带 vl 的模型支持图片识别）',
    apiKeyUrl: 'https://platform.xiaomimimo.com'
  },
  {
    value: 'claude',
    label: 'Claude (Anthropic)',
    baseURL: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-sonnet-20241022',
    modelPlaceholder: '如 claude-3-5-sonnet-20241022（支持图片识别）',
    apiKeyUrl: 'https://console.anthropic.com/settings/keys'
  },
  {
    value: 'kimi',
    label: 'Kimi 月之暗面',
    baseURL: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k-vision-preview',
    modelPlaceholder: '如 moonshot-v1-8k-vision-preview（带 vision 的支持图片识别）',
    apiKeyUrl: 'https://platform.moonshot.cn/console/api-keys'
  },
  {
    value: 'zhipu',
    label: '智谱 GLM',
    baseURL: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4v-plus',
    modelPlaceholder: '如 glm-4v-plus（带 v 的模型支持图片识别）',
    apiKeyUrl: 'https://open.bigmodel.cn/usercenter/apikeys'
  },
  {
    value: 'custom',
    label: '自定义',
    baseURL: '',
    defaultModel: '',
    modelPlaceholder: '请填写所选接口支持的模型名',
    apiKeyUrl: ''
  }
]

/** 按厂商标识获取预设（找不到回退到 custom） */
export function getProviderPreset(provider: LlmProvider): ProviderPreset {
  return (
    PROVIDER_PRESETS.find((item) => item.value === provider) ||
    PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1]
  )
}
