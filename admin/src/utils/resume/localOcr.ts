/**
 * 简历智能匹配工具 - 浏览器端本地 OCR（tesseract.js）
 *
 * 用途：当用户配置的大模型不支持图片输入（vision）时，截图识别降级到本地 OCR，
 * 在浏览器内把图片转为文字，再把纯文本交给任意模型处理。
 * 这样截图功能不再依赖「恰好配了 vision 模型」，任何模型都可用。
 *
 * 注意：tesseract.js 体积较大（含语言包），通过动态 import 按需加载，不进首屏包。
 * 语言包默认从 CDN 拉取，首次识别会有下载耗时；worker 创建后模块级缓存复用。
 */
import type { Worker } from 'tesseract.js'

/** 识别语言：简体中文 + 英文 */
const OCR_LANG = 'chi_sim+eng'

/** worker 单例缓存（首次创建后复用，避免每次识别重新初始化语言包） */
let workerPromise: Promise<Worker> | null = null

/** 获取（或创建）OCR worker，失败时清空缓存以便下次重试 */
async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    // 动态导入，tesseract.js 不进首屏分包
    workerPromise = import('tesseract.js')
      .then(({ createWorker }) => createWorker(OCR_LANG))
      .catch((error) => {
        // 创建失败（如网络拉取语言包失败）：清空缓存，下次调用可重新尝试
        workerPromise = null
        throw error
      })
  }
  return workerPromise
}

/**
 * 本地识别图片中的文字
 *
 * @param imageDataUrl 图片的 base64 dataURL（形如 data:image/png;base64,xxx）
 * @returns 识别出的纯文本（已去除首尾空白）
 * @throws 识别失败或未识别到文字时抛出中文错误
 */
export async function recognizeImageLocally(imageDataUrl: string): Promise<string> {
  // 外部输入校验：必须是合法的图片 dataURL
  if (!/^data:image\/[a-zA-Z+]+;base64,/.test(imageDataUrl)) {
    throw new Error('图片格式异常，请重新粘贴或上传截图')
  }

  let worker: Worker
  try {
    worker = await getWorker()
  } catch {
    throw new Error('本地识别引擎加载失败，请检查网络后重试')
  }

  let text: string
  try {
    const result = await worker.recognize(imageDataUrl)
    text = (result?.data?.text ?? '').trim()
  } catch {
    // worker 可能已损坏：清空单例缓存，使下次调用重建 worker，「请重试」才能真正恢复
    workerPromise = null
    throw new Error('本地识别失败，请重试或更换更清晰的截图')
  }

  if (!text) {
    throw new Error('未识别到文字，请确认截图清晰且包含文本')
  }
  return text
}
