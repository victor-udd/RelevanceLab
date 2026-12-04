FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma7.config.ts ./
RUN npm ci

RUN DATABASE_URL="postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder" \
    npx prisma generate

COPY . .
RUN npx tsc -p tsconfig.build.json

ENV NODE_ENV=production
EXPOSE 3000

CMD ["node", "dist/server.js"]
