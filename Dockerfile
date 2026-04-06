# 医保资格状态机 Docker 配置
# Insurance Eligibility FSM Dockerfile

# 阶段1: 构建阶段
FROM node:18-alpine AS builder

# 安装 Python 和构建工具
RUN apk add --no-cache python3 py3-pip make g++

# 设置工作目录
WORKDIR /app

# 复制 package 文件
COPY package*.json ./

# 安装 Node.js 依赖
RUN npm ci --only=production && \
    npm cache clean --force

# 复制 TypeScript 源码
COPY tsconfig.json ./
COPY src ./src

# 全局安装 TypeScript 和 ts-node
RUN npm install -g typescript ts-node

# 编译 TypeScript
RUN tsc

# 阶段2: 运行阶段
FROM node:18-alpine AS runtime

# 安装 Python 3.11（alpine 默认是 Python 3）
RUN apk add --no-cache python3 py3-pip

# 安装 tini 用于 PID 1 管理
RUN apk add --no-cache tini

# 创建非 root 用户
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001 -G nodejs

# 设置工作目录
WORKDIR /app

# 复制 package 文件和构建产物
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules

# 复制配置文件和数据
COPY config.yaml ./
COPY .env.example ./

# 复制 Python 适配层
COPY src/adapters ./src/adapters

# 复制工具脚本
COPY tools ./tools

# 复制数据生成脚本和样例数据
COPY data ./data

# 复制前端静态资源
COPY public ./public

# 安装 Python 生产依赖
RUN pip3 install --no-cache-dir --break-system-packages -r src/adapters/requirements.txt

# 创建必要目录
RUN mkdir -p logs && \
    chown -R nodejs:nodejs /app

# 切换到非 root 用户
USER nodejs

# 暴露端口
EXPOSE 3000

# 健康检查
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:3000/api/health || exit 1

# 启动命令
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/index.js"]