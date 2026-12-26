# BYO-AI Hub - production image
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app /app
RUN mkdir -p /data && chown -R node:node /data /app
USER node
ENV HOST=0.0.0.0
ENV PORT=43217
ENV DB_PATH=/data/outpost.db
EXPOSE 43217
VOLUME ["/data"]
CMD ["node", "server.mjs"]
