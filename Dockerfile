# Stage 1: Build React + Vite frontend
FROM node:20-alpine AS client-builder
WORKDIR /app/client

COPY client/package*.json ./
RUN NODE_OPTIONS=--dns-result-order=ipv4first npm install --no-audit --no-fund --fetch-retries=5 --fetch-timeout=60000 --maxsockets=6

COPY client/ ./
RUN npm run build

# Stage 2: Production Express server serving client/dist
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY server/package*.json ./server/
RUN cd server && NODE_OPTIONS=--dns-result-order=ipv4first npm install --omit=dev --no-audit --no-fund --fetch-retries=5 --fetch-timeout=60000 --maxsockets=6

COPY server/ ./server/
COPY --from=client-builder /app/client/dist ./client/dist

EXPOSE 3000

CMD ["node", "server/index.js"]
