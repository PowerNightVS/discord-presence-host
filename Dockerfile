# Discord Presence Host — gateway worker.
# Build:  docker build -t discord-presence-host .
# Run:    docker run -d --restart=always --env-file .env -p 127.0.0.1:8080:8080 discord-presence-host

# ---- build: bundle worker/ + lib/ into one file with esbuild (no Next build here)
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json ./
COPY lib ./lib
COPY worker ./worker
RUN npm run build:worker

# ---- run: only the bundle, no node_modules, non-root
FROM node:22-slim
ENV NODE_ENV=production \
    PORT=8080
WORKDIR /app
RUN groupadd --system discordhost && useradd --system --gid discordhost --no-create-home discordhost
COPY --from=build --chown=discordhost:discordhost /app/dist/worker.js ./dist/worker.js
USER discordhost
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
STOPSIGNAL SIGTERM
CMD ["node", "dist/worker.js"]
