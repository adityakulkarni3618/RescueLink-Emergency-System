# Production Dockerfile for Backend Service
FROM node:22-slim AS builder

WORKDIR /usr/src/app

COPY package*.json ./
RUN npm install --omit=dev --omit=optional --no-audit --no-fund

FROM node:22-slim

WORKDIR /usr/src/app

COPY . .
COPY --from=builder /usr/src/app/node_modules ./node_modules

ENV NODE_ENV=production
ENV PORT=5000

EXPOSE 5000

CMD ["node", "server.js"]
