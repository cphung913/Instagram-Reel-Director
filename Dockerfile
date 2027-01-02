FROM node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
WORKDIR /app
RUN npm install --global pnpm@10.28.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM base
# The worker runs from this image too, and needs ffmpeg and the speech model.
RUN apt-get update && apt-get install --yes --no-install-recommends ffmpeg bzip2 && rm -rf /var/lib/apt/lists/*
COPY scripts/get-speech-model.mjs scripts/
RUN node scripts/get-speech-model.mjs
ENV NODE_ENV=production
RUN pnpm install --frozen-lockfile --prod
COPY . .
COPY --from=build --chown=node:node /app/.next ./.next
USER node
EXPOSE 3000
CMD ["node_modules/.bin/next", "start"]
