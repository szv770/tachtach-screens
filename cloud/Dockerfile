# The cloud copy of TachTach (build from the repo root: docker build -f cloud/Dockerfile .)
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim
# chromium: PDF print + Chabad.org fallback; poppler: PDF slides; tini: passes the stop signal on so the last save runs
RUN apt-get update && apt-get install -y --no-install-recommends chromium poppler-utils tini ca-certificates tzdata && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/src ./src
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/cloud/start.mjs ./cloud/start.mjs
COPY --from=build --chown=node:node /app/package.json /app/server.js ./
RUN mkdir data && chown node:node data
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
USER node
EXPOSE 3000
ENTRYPOINT ["tini", "--"]
CMD ["node", "cloud/start.mjs"]
