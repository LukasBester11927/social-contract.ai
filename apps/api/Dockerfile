# Multi-stage build for the Express API.
# Build from the repository root:
#   docker build -f apps/api/Dockerfile -t social-contracts-api .
# docker compose does this for you.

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
# The production config sets generatePackageJson + generateLockfile, so the
# build emits dist/apps/api/package.json and package-lock.json listing only the
# dependencies the output actually imports.
RUN npx nx run api:build:production

# ---- runtime ------------------------------------------------------------
FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    API_PORT=3000
WORKDIR /app

# tini reaps zombies and forwards SIGTERM, so graceful shutdown actually runs.
RUN apk add --no-cache tini

# The Amazon RDS certificate bundle, for the AWS deployments.
#
# The shared Postgres instances refuse a connection without TLS, and
# src/db/client.ts verifies the server's certificate unless told not to. The
# RDS CA is in neither Node's trust store nor Alpine's, so without this the API
# cannot connect at all and fails with "self-signed certificate in certificate
# chain". NODE_EXTRA_CA_CERTS adds it to the roots Node already trusts rather
# than replacing them, so the S3 and SMTP connections are unaffected, and the
# global bundle covers every region and every rotation of the regional CA.
#
# Harmless anywhere else: with DATABASE_SSL=false, as in docker-compose.yml,
# nothing reads it.
ADD --chmod=644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/certs/rds-global-bundle.pem
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/rds-global-bundle.pem

COPY --from=build /workspace/dist/apps/api ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY --chmod=755 apps/api/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

USER node
EXPOSE 3000

# The liveness route, which never touches the database. On ECS the task
# definition carries its own check against the same path; this one serves
# docker compose.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||3000)+(process.env.API_PREFIX||'/api')+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "main.js"]
