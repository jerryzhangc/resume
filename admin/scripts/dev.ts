/**
 * 本地一体化启动脚本
 *
 * 一个命令同时启动「大模型代理服务」与「Vite 前端」，免去手动开两个终端。
 * 大模型请求经同源代理转发以规避第三方接口 CORS（详见 scripts/llm-proxy.ts）。
 *
 * - 代理服务：在当前进程内直接加载并监听（默认 127.0.0.1:7002）
 * - 前端：以子进程方式启动 vite，stdio 继承当前终端（保留 HMR 与彩色输出）
 * 任一方退出或收到中断信号时，整体退出，避免残留进程。
 */
import { spawn } from 'node:child_process'

// 直接加载代理服务（顶层即开始监听，端口由 LLM_PROXY_PORT 决定，默认 7002）
// 若端口被占用，llm-proxy 会 process.exit(1)，此时下方 process.on('exit') 兜底清理 vite
import './llm-proxy'

// 启动 vite 前端（shell: true 以兼容 Windows 的可执行解析）
const viteProc = spawn('npx', ['vite', '--open'], {
  stdio: 'inherit',
  shell: true
})

// 标记是否已进入退出流程，避免 shutdown 重复执行
let exiting = false

/** 统一退出处理：结束 vite 并退出当前进程 */
function shutdown(code: number): void {
  if (exiting) return
  exiting = true
  if (!viteProc.killed) {
    viteProc.kill()
  }
  process.exit(code)
}

// 兜底：无论何种路径退出当前进程（含代理监听失败 exit(1)），都同步清理 vite，避免孤儿进程占用端口
process.on('exit', () => {
  if (!viteProc.killed) {
    viteProc.kill()
  }
})

// vite 退出 → 整体退出
viteProc.on('exit', (code) => shutdown(code ?? 0))

// 终端中断（Ctrl+C / kill）→ 优雅退出
process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))
