/**
 * 大模型同源代理服务
 *
 * 第三方大模型接口大多未对浏览器开放 CORS（不返回 Access-Control-Allow-Origin），
 * 浏览器直连会被拦截。本服务作为中转：前端把真实接口地址放在 X-LLM-Base-URL 头，
 * 由这里在服务端转发到目标接口，从根本上规避跨域。
 *
 * - 开发环境：单独运行 `npm run dev:proxy`，前端直接请求本服务（已放行 CORS）
 * - 生产环境：与 nginx 同机部署，nginx 将 /llm-proxy 反向代理到本服务（同源，无跨域）
 *
 * 转发目标由前端用户在设置页自行填写，属本工具的预期行为（个人工具、用户自带 Key）。
 */
import { createServer } from 'node:http'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'

/** 服务端口，可用环境变量覆盖 */
const PORT = Number(process.env.LLM_PROXY_PORT) || 7002

/** 写出 CORS 响应头：放行任意来源（个人工具，无敏感同源资源） */
function applyCors(req: IncomingMessage, res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type,Authorization,X-LLM-Base-URL,x-llm-base-url'
  )
  res.setHeader('Access-Control-Max-Age', '86400')
}

/** 以 JSON 形式返回错误 */
function sendError(res: ServerResponse, status: number, message: string): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify({ error: message }))
}

/** 不应透传给目标的头：hop-by-hop 头、自定义代理头、由 Node 自行计算的头 */
const STRIPPED_HEADERS = [
  'host',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
  'proxy-authorization',
  'content-length',
  'x-llm-base-url',
  'origin',
  'referer'
]

/** 解析目标地址：base(来自请求头) + path(来自请求 url，去掉 /llm-proxy 前缀) */
function resolveTarget(req: IncomingMessage): URL | null {
  const base = req.headers['x-llm-base-url']
  if (typeof base !== 'string' || !/^https?:\/\//.test(base)) {
    return null
  }
  const path = (req.url || '').replace(/^\/llm-proxy/, '')
  try {
    return new URL(base.replace(/\/+$/, '') + path)
  } catch {
    return null
  }
}

const server = createServer((req, res) => {
  applyCors(req, res)

  // 预检请求直接放行
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    res.end()
    return
  }

  const target = resolveTarget(req)
  if (!target) {
    sendError(res, 400, '缺少或非法的 X-LLM-Base-URL 请求头')
    return
  }

  // 透传请求头，剔除 hop-by-hop 头、连接控制与自定义代理头（content-length 由 Node 自动计算）
  const forwardHeaders: Record<string, string> = {}
  for (const [key, value] of Object.entries(req.headers)) {
    if (STRIPPED_HEADERS.includes(key.toLowerCase())) continue
    if (typeof value === 'string') forwardHeaders[key] = value
  }
  forwardHeaders.host = target.host

  const requestFn = target.protocol === 'https:' ? httpsRequest : httpRequest
  const proxyReq = requestFn(
    target,
    { method: req.method, headers: forwardHeaders },
    (proxyRes) => {
      res.statusCode = proxyRes.statusCode || 502
      // 透传目标响应头，但剔除：CORS 头（以本服务为准，避免目标缺失被浏览器拦截）、
      // 以及 transfer-encoding/connection 等由 Node 在 pipe 时自行处理的头（避免双重分块编码）
      for (const [key, value] of Object.entries(proxyRes.headers)) {
        const lower = key.toLowerCase()
        if (value === undefined) continue
        if (lower.startsWith('access-control-')) continue
        if (lower === 'transfer-encoding' || lower === 'connection') continue
        res.setHeader(key, value)
      }
      proxyRes.pipe(res)
    }
  )

  proxyReq.on('error', () => {
    // 目标不可达/超时/socket 错误：避免重复写头导致进程崩溃
    if (!res.headersSent) {
      sendError(res, 502, '代理转发大模型接口失败')
    } else {
      res.end()
    }
  })
  req.pipe(proxyReq)
})

server.listen(PORT, () => {
  // 独立 Node 服务的启动日志，直接写 stdout（非浏览器端调试日志）
  process.stdout.write(
    `🔌 LLM 代理服务已启动: http://127.0.0.1:${PORT}  (转发目标由 X-LLM-Base-URL 头决定)\n`
  )
})

// 端口占用等监听错误：给出可读提示，不抛未捕获异常
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    process.stderr.write(
      `⚠️  端口 ${PORT} 已被占用，代理服务可能已在运行；如需更换端口可设置环境变量 LLM_PROXY_PORT\n`
    )
  } else {
    process.stderr.write(`❌ LLM 代理服务启动失败: ${err.message}\n`)
  }
  process.exit(1)
})
