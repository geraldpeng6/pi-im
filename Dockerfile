# Build the client bundle and the bundled server.
FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev && npm cache clean --force

FROM node:26-bookworm-slim AS runtime
ENV NODE_ENV=production \
    IM_DATA_DIR=/data \
    IM_WORK_DIR=/workspace \
    IM_HOST=0.0.0.0 \
    IM_PORT=8791
# git/bash/ripgrep are used by the agent's own shell tool inside the container.
RUN apt-get update \
 && apt-get install -y --no-install-recommends bash git ripgrep ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/dist-server ./dist-server
COPY --from=build --chown=node:node /app/plugins ./plugins
RUN mkdir -p /data /workspace && chown node:node /data /workspace
USER node
EXPOSE 8791
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.IM_PORT||8791)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist-server/index.js"]
