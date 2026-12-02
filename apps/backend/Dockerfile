FROM node:24-alpine AS build

RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json
RUN pnpm install --frozen-lockfile

COPY apps/backend apps/backend
RUN pnpm --filter @app/backend build

FROM node:24-alpine AS runtime

RUN apk add --no-cache git su-exec
RUN mkdir -p /data/workspaces /data/artifacts && chown node:node /data/workspaces /data/artifacts
WORKDIR /app
ENV NODE_ENV=production

COPY --from=build /app/package.json /app/pnpm-lock.yaml /app/pnpm-workspace.yaml ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/backend/package.json ./apps/backend/package.json
COPY --from=build /app/apps/backend/node_modules ./apps/backend/node_modules
COPY --from=build /app/apps/backend/dist ./apps/backend/dist
COPY --from=build /app/apps/backend/migrations ./apps/backend/migrations
COPY apps/backend/docker-entrypoint.sh /usr/local/bin/local-app-entrypoint
RUN chmod 755 /usr/local/bin/local-app-entrypoint

ENTRYPOINT ["local-app-entrypoint"]

