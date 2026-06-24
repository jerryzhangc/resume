# Stage 1: 构建前端
FROM node:20-alpine AS builder

WORKDIR /app

# 先复制依赖文件，利用 Docker 缓存层
COPY admin/package.json admin/package-lock.json ./
RUN npm ci --legacy-peer-deps

# 复制源码并构建
COPY admin/ .
RUN npm run build

# 将大模型代理服务编译为独立的 Node 单文件（生产无需 tsx/ts 依赖）
RUN npx esbuild scripts/llm-proxy.ts \
    --bundle --platform=node --target=node20 \
    --outfile=dist-proxy/llm-proxy.cjs

# Stage 2: Nginx 静态服务 + Node 大模型代理
FROM nginx:1.27-alpine

# 安装 Node 运行时（仅用于运行已编译的代理服务）
RUN apk add --no-cache nodejs

# 替换默认配置
COPY nginx.conf /etc/nginx/conf.d/default.conf

# 复制构建产物
COPY --from=builder /app/dist /usr/share/nginx/html

# 复制已编译的代理服务
COPY --from=builder /app/dist-proxy/llm-proxy.cjs /opt/llm-proxy/llm-proxy.cjs

# 启动脚本：同时拉起 Node 代理服务与 nginx
COPY docker-entrypoint.sh /docker-entrypoint-llm.sh
RUN chmod +x /docker-entrypoint-llm.sh

EXPOSE 80

CMD ["/docker-entrypoint-llm.sh"]
