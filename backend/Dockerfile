# Máy chủ API (NestJS + Prisma/SQLite). Dữ liệu không nằm trong image:
# /app/data (DB, sao lưu, bộ nhớ AI) và /app/storage (file gốc) được gắn từ máy chủ.
# Xem docs/TRIEN_KHAI_DOCKER.md.

# Ghim đúng bản (cùng nội dung với node:24-bookworm-slim lúc ghim); Dependabot mở PR khi có bản mới
FROM node:24.24.0-bookworm-slim AS base
# Prisma cần OpenSSL để chọn đúng bộ máy truy vấn
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
# Không gửi số liệu dùng thử của Prisma ra ngoài
ENV CHECKPOINT_DISABLE=1
WORKDIR /app/backend

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund --loglevel=error
COPY . .
RUN npx prisma generate && npm run build

FROM base AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001
# Giữ cả công cụ prisma (cần cho bước cập nhật cấu trúc DB lúc deploy)
COPY --from=build --chown=node:node /app/backend /app/backend
RUN mkdir -p /app/data/backups /app/storage/raw && chown -R node:node /app/data /app/storage
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3001/api/v1/health/readiness').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/main.js"]
