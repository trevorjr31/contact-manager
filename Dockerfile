# syntax=docker/dockerfile:1.7
#
# One image for the whole app: the Fastify API also serves the built React UI, so browser and
# API share one origin (the SameSite=Strict session cookie needs that). Migrations run from the
# same image as a separate release step:
#   docker run --rm --env-file .env contacts node api/dist/migrate.js
#
# Multi-stage: dependencies and builds happen in throwaway stages. The runtime image holds only
# compiled JS, production node_modules and the static UI, and runs as a non-root user.

ARG NODE_VERSION=20.19

# ---- deps: every workspace's dependencies (dev included), cached by the lockfile ----------------
FROM node:${NODE_VERSION}-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund

# ---- build: compile shared, api and web -------------------------------------------------------
FROM deps AS build
COPY tsconfig.base.json ./
COPY shared shared
COPY api api
COPY web web
RUN npm run build -w @contacts/shared \
 && npm run build -w @contacts/api \
 && npm run build -w @contacts/web

# ---- prod-deps: only the runtime dependencies of api (and the shared workspace it links) ------
FROM node:${NODE_VERSION}-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --omit=dev --no-audit --no-fund -w @contacts/api -w @contacts/shared \
 && npm cache clean --force \
 && mkdir -p api/node_modules shared/node_modules

# ---- runtime ----------------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    STATIC_DIR=/app/web/dist
WORKDIR /app

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
# Workspace-local node_modules hold versions that conflict with what's hoisted to the root
# (e.g. the API's ajv@8 beside eslint's ajv@6). Leaving these out breaks the app at startup.
COPY --from=prod-deps --chown=node:node /app/api/node_modules ./api/node_modules
COPY --from=prod-deps --chown=node:node /app/shared/node_modules ./shared/node_modules
COPY --from=prod-deps --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/shared/package.json ./shared/
COPY --from=build --chown=node:node /app/shared/dist ./shared/dist
COPY --from=build --chown=node:node /app/api/package.json ./api/
COPY --from=build --chown=node:node /app/api/dist ./api/dist
COPY --from=build --chown=node:node /app/web/dist ./web/dist

# Nothing runs npm or yarn at runtime. Removing them shrinks the image and its attack surface.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg

USER node
EXPOSE 3000

# Liveness only. Orchestrators should use /api/health/ready for traffic decisions.
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1

# Node is PID 1 and handles SIGTERM itself (graceful drain in server.ts). Run with --init, or
# the platform's equivalent, if you want zombie reaping as well.
CMD ["node", "api/dist/server.js"]
