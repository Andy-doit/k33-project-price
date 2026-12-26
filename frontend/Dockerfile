# Giao diện (Next.js). Địa chỉ API được ghi cố định lúc build (rewrites trong next.config.mjs),
# nên BACKEND_URL phải là tên dịch vụ backend trong docker-compose.

# Ghim đúng bản (cùng nội dung với node:24-bookworm-slim lúc ghim); Dependabot mở PR khi có bản mới
FROM node:26.15.1-bookworm-slim AS build
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app/frontend
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund --loglevel=error
COPY . .
ARG BACKEND_URL=http://backend:3001
ENV BACKEND_URL=${BACKEND_URL}
RUN npm run build \
  && rm -rf .next/cache \
  && npm prune --omit=dev --no-audit --no-fund --loglevel=error

FROM node:26.15.1-bookworm-slim AS runtime
ARG BACKEND_URL=http://backend:3001
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    BACKEND_URL=${BACKEND_URL}
WORKDIR /app/frontend
COPY --from=build --chown=node:node /app/frontend/package.json /app/frontend/next.config.mjs ./
COPY --from=build --chown=node:node /app/frontend/public ./public
COPY --from=build --chown=node:node /app/frontend/.next ./.next
COPY --from=build --chown=node:node /app/frontend/node_modules ./node_modules
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/',{redirect:'manual'}).then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))"
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
