# Multi-stage build for the Angular app, served by nginx.
# Build from the repository root:
#   docker build -f apps/web/Dockerfile -t social-contracts-web .

# ---- deps ---------------------------------------------------------------
FROM node:22-alpine AS deps
WORKDIR /workspace
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

# ---- build --------------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /workspace
# The Nx daemon has no supervisor inside a build layer and gets killed mid-run.
ENV NX_DAEMON=false CI=true
COPY --from=deps /workspace/node_modules ./node_modules
COPY . .
# `docker`, not `production`: this bundle sits behind the nginx below, which
# proxies /api on the same origin. The production configuration names the AWS
# API's hostname instead, and would send the browser there from localhost.
RUN npx nx run web:build:docker

# ---- runtime ------------------------------------------------------------
FROM nginx:1.29-alpine AS runtime

COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/dist/apps/web/browser /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --quiet --tries=1 --spider http://127.0.0.1/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
