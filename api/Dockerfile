FROM node:24-slim
# Security fixes released since the base image was built.
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*
WORKDIR /app/api
COPY api/package*.json ./
RUN npm ci --omit=dev
COPY shared /app/shared
COPY api/src ./src
RUN mkdir -p /data && chown node:node /data
ENV NODE_ENV=production PORT=3000
USER node
EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.ts"]
