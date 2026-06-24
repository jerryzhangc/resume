/**
 * 简历文件文本提取
 *
 * 从上传的简历文件中提取纯文本，供大模型结构化解析：
 * - Word(.docx)：用 mammoth 提取正文文本
 * - PDF：用 pdfjs-dist 逐页提取文本（扫描版 PDF 无文本层，提取结果可能为空，需用户改用图片识别）
 * 图片(.png/.jpg) 走多模态 OCR（recognizeImageText），不在本模块处理。
 */
import mammoth from 'mammoth'

/** 支持解析的文件类型 */
export type ResumeFileKind = 'docx' | 'pdf' | 'image' | 'unsupported'

/** 单文件大小上限：10MB（与图片识别保持一致） */
export const MAX_RESUME_FILE_SIZE = 10 * 1024 * 1024

/**
 * 根据文件名后缀与 MIME 判断文件类型
 * @param file 上传的文件
 * @returns 文件类型标识
 */
export function detectFileKind(file: File): ResumeFileKind {
  const name = file.name.toLowerCase()
  if (name.endsWith('.docx')) return 'docx'
  if (name.endsWith('.pdf')) return 'pdf'
  if (file.type.startsWith('image/')) return 'image'
  return 'unsupported'
}

/** 将 File 读取为 ArrayBuffer */
function readAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result)
      } else {
        reject(new Error('文件读取失败，请重试'))
      }
    }
    reader.onerror = () => reject(new Error('文件读取失败，请重试'))
    reader.readAsArrayBuffer(file)
  })
}

/** 从 .docx 提取纯文本 */
async function extractDocx(file: File): Promise<string> {
  const arrayBuffer = await readAsArrayBuffer(file)
  const result = await mammoth.extractRawText({ arrayBuffer })
  return result.value.trim()
}

/** pdfjs worker 是否已初始化（全局单例，仅需赋值一次） */
let pdfWorkerReady = false

/**
 * 从 PDF 提取纯文本
 *
 * 动态导入 pdfjs-dist 及其 worker，避免首屏加载体积；按页拼接文本内容。
 * 扫描件 PDF 不含文本层，提取结果可能为空，由调用方提示用户改用图片识别。
 */
async function extractPdf(file: File): Promise<string> {
  // 动态导入，pdf.js 体积较大且仅本页用到
  const pdfjs = await import('pdfjs-dist')
  // workerSrc 是全局单例，仅首次初始化，避免重复赋值覆盖进行中的解析任务
  if (!pdfWorkerReady) {
    const workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
    pdfWorkerReady = true
  }

  const arrayBuffer = await readAsArrayBuffer(file)
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) }).promise

  const pageTexts: string[] = []
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum)
    const content = await page.getTextContent()
    // 每个 item 是一个文本片段，str 为文本内容
    const text = content.items.map((item) => ('str' in item ? item.str : '')).join(' ')
    pageTexts.push(text)
  }
  return pageTexts.join('\n').replace(/\s+\n/g, '\n').trim()
}

/**
 * 从文件提取纯文本（仅支持 docx/pdf；图片请走 OCR）
 *
 * 外部文件不可信：先校验类型与大小，再按类型分发提取。
 * @param file 上传的简历文件
 * @returns 提取出的纯文本
 */
export async function extractTextFromFile(file: File): Promise<string> {
  if (file.size > MAX_RESUME_FILE_SIZE) {
    throw new Error('文件过大，请上传 10MB 以内的文件')
  }

  const kind = detectFileKind(file)
  let text = ''
  if (kind === 'docx') {
    text = await extractDocx(file)
  } else if (kind === 'pdf') {
    text = await extractPdf(file)
  } else {
    throw new Error('暂不支持该文件类型，请上传 Word(.docx) 或 PDF 文件')
  }

  if (!text) {
    throw new Error('未提取到文字，若为扫描件请改用「上传图片识别」')
  }
  return text
}
