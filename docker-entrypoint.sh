#!/bin/sh
# 生产容器启动脚本：同时运行大模型代理服务与 nginx
#
# 大模型代理服务监听 127.0.0.1:7002，nginx 通过 /llm-proxy location 反向代理到它，
# 从而规避第三方大模型接口的 CORS 限制。任一进程退出则容器退出，交由重启策略拉起。
set -e

# 后台启动大模型代理服务
LLM_PROXY_PORT=7002 node /opt/llm-proxy/llm-proxy.cjs &
PROXY_PID=$!

# 容器退出时清理代理进程
trap 'kill $PROXY_PID 2>/dev/null' EXIT

# 监控代理进程：若它崩溃，向主 shell 发信号，连带退出 nginx，使容器整体退出
# （set -e 对后台进程的退出码无效，必须显式监控）
(
  while kill -0 "$PROXY_PID" 2>/dev/null; do
    sleep 2
  done
  echo '❌ 大模型代理服务已退出，容器即将停止' >&2
  kill $$ 2>/dev/null
) &

# 前台运行 nginx（容器主进程）
nginx -g 'daemon off;'
