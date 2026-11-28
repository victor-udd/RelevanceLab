FROM node:22-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci && npx prisma generate

COPY . .
RUN npx tsc -p tsconfig.build.json

ENV NODE_ENV=production
EXPOSE 3000

CMD ["node", "dist/server.js"]
