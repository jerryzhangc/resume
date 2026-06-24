/**
 * 简历智能匹配 - 大模型调用底层工具
 *
 * 服务端直连用户配置的 OpenAI 兼容接口（baseURL + apiKey + model）。
 * 因后端到大模型为服务器间调用，不存在浏览器 CORS 问题，故无需 X-LLM-Base-URL 代理转发。
 * apiKey 由前端随请求传入、仅在本次调用内临时使用，绝不落库。
 */
import { BadRequestException } from '@nestjs/common';

/** 大模型配置（OpenAI 兼容协议） */
export interface LlmConfig {
  baseURL: string;
  apiKey: string;
  model: string;
}

/** 对话消息 */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | unknown;
}

/** chatCompletion 可选参数 */
export interface ChatCompletionOptions {
  /** 输出 token 上限。结构化输出任务须显式调高，避免部分厂商默认上限偏低导致 JSON 截断 */
  maxTokens?: number;
  /** 采样温度，默认 0.3 */
  temperature?: number;
}

/** 单次大模型请求的网络超时（毫秒），大模型响应较慢，放宽到 60s */
const REQUEST_TIMEOUT = 60_000;

/** 校验大模型配置完整性，不完整直接抛 400 */
export function assertLlmConfig(config: LlmConfig): void {
  if (!config?.baseURL || !config?.apiKey || !config?.model) {
    throw new BadRequestException('大模型配置不完整，请在设置页填写接口地址、密钥与模型名');
  }
}

/** 规范化 baseURL：去掉结尾多余斜杠 */
function normalizeBaseURL(baseURL: string): string {
  return baseURL.trim().replace(/\/+$/, '');
}

/** 从上游错误响应体中提取大模型返回的真实错误信息（外部数据不可信，逐层兜底） */
function extractUpstreamMessage(data: unknown): string {
  if (typeof data === 'string') return data.trim().slice(0, 300);
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    const err = obj.error;
    if (err && typeof err === 'object') {
      const msg = (err as Record<string, unknown>).message;
      if (typeof msg === 'string' && msg.trim()) return msg.trim().slice(0, 300);
    }
    if (typeof err === 'string' && err.trim()) return err.trim().slice(0, 300);
    if (typeof obj.message === 'string' && obj.message.trim()) {
      return obj.message.trim().slice(0, 300);
    }
  }
  return '';
}

/** 大模型上游错误：携带 HTTP 状态码，供上层判定是否可降级（如 vision 不支持） */
export class LlmUpstreamError extends Error {
  constructor(
    message: string,
    /** 上游 HTTP 状态码，网络错误时为 0 */
    readonly status: number,
  ) {
    super(message);
    this.name = 'LlmUpstreamError';
  }
}

/** 将上游状态码 + 错误体转换为用户可读的中文文案 */
function toFriendlyMessage(status: number, body: unknown): string {
  const upstream = extractUpstreamMessage(body);
  if (status === 401 || status === 403) return 'API Key 无效或无权限，请检查密钥';
  if (status === 404) return '接口地址不存在，请检查 baseURL';
  if (status === 429) return '请求过于频繁，请稍后再试';
  if (status >= 500) {
    return upstream ? `大模型服务异常：${upstream.slice(0, 100)}` : '大模型服务异常，请稍后再试';
  }
  // 400 等客户端错误：透出上游真实原因（如模型不支持图片、参数非法）
  if (upstream) return `请求失败（${status}）：${upstream}`;
  return `请求失败（${status}）`;
}

// PART_3
