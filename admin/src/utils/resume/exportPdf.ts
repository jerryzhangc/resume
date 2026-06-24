/**
 * 简历 PDF 导出（浏览器打印）
 *
 * 将简历预览节点的 HTML 克隆进一个隐藏 iframe，注入独立打印样式后调用打印，
 * 从而规避后台框架（侧边栏/头部/标签栏）被一并打印的问题。
 * 用户在打印对话框中选择「另存为 PDF」即可得到 PDF 文件。
 */

/** iframe 内的简历打印样式（微软雅黑 + 字号层级 + 分页保护） */
const PRINT_STYLE = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: '微软雅黑', 'Microsoft YaHei', sans-serif;
    color: #333;
    padding: 32px 40px;
  }
  .paper-header { text-align: center; margin-bottom: 20px; }
  .paper-name { font-size: 24px; font-weight: 700; }
  .paper-contact { margin-top: 6px; font-size: 13px; color: #666; }
  .paper-section { margin-bottom: 18px; page-break-inside: avoid; }
  .paper-title {
    margin: 0 0 10px; padding-bottom: 5px;
    font-size: 16px; font-weight: 600; color: #4472c4;
    border-bottom: 2px solid #4472c4;
  }
  .paper-block { margin-bottom: 12px; page-break-inside: avoid; }
  .paper-company, .paper-edu {
    display: flex; flex-wrap: wrap; gap: 16px;
    margin-bottom: 6px; font-size: 10.5pt; font-weight: 600;
  }
  .paper-projname { margin-bottom: 6px; font-size: 10.5pt; font-weight: 600; }
  .paper-text { margin: 0 0 6px; font-size: 10pt; line-height: 1.7; text-align: justify; }
  .paper-tag { font-weight: 600; }
`

/** 转义 HTML 特殊字符，避免拼接进标签时破坏结构 */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * 通过隐藏 iframe 打印简历节点
 * @param printEl 简历预览的 DOM 节点
 * @param title 文档标题（打印时作为默认文件名）
 */
export function printResumePdf(printEl: HTMLElement, title: string): void {
  const iframe = document.createElement('iframe')
  iframe.style.position = 'fixed'
  iframe.style.right = '0'
  iframe.style.bottom = '0'
  iframe.style.width = '0'
  iframe.style.height = '0'
  iframe.style.border = '0'
  document.body.appendChild(iframe)

  const doc = iframe.contentWindow?.document
  if (!doc) {
    document.body.removeChild(iframe)
    return
  }

  doc.open()
  doc.write(
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>` +
      `<style>${PRINT_STYLE}</style></head><body>${printEl.innerHTML}</body></html>`
  )
  doc.close()

  // 等待 iframe 内容渲染后打印，打印结束清理 iframe
  const win = iframe.contentWindow
  if (!win) {
    document.body.removeChild(iframe)
    return
  }

  const cleanup = (): void => {
    if (iframe.parentNode) document.body.removeChild(iframe)
  }

  win.onafterprint = cleanup
  setTimeout(() => {
    win.focus()
    win.print()
    // 兜底清理（部分浏览器不触发 onafterprint）
    setTimeout(cleanup, 1000)
  }, 200)
}
