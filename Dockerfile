# syntax=docker/dockerfile:1
# Multi-stage Dockerfile for Classman (Next.js + Prisma + PostgreSQL)
#
# Build:
#   docker build -t classman .
#
# Run (with docker-compose, recommended):
#   docker compose up --build
#
# The app service runs database migrations via a one-off `migrate` service before starting.

# ---------------------------------------------------------------------------
# Base
# ---------------------------------------------------------------------------
FROM node:24-slim AS base
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends \
      openssl \
      ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# ---------------------------------------------------------------------------
# Dependencies (full install so the Prisma CLI and engines are available)
# ---------------------------------------------------------------------------
FROM base AS deps
# Prisma requires DATABASE_URL even for client generation; it never connects here.
ARG DATABASE_URL="postgresql://build:build@localhost:5432/classman"
ENV DATABASE_URL=$DATABASE_URL
COPY package.json package-lock.json ./
RUN npm ci --include=dev

# ---------------------------------------------------------------------------
# Prisma client generation (also used by the `migrate` compose service)
# ---------------------------------------------------------------------------
FROM deps AS prisma
COPY prisma ./prisma
# Prisma 7 reads the datasource URL from prisma.config.ts at runtime (for
# migrate deploy), so the config must ship with the migration image too.
COPY prisma.config.ts ./
RUN npx prisma generate

# ---------------------------------------------------------------------------
# Build (Next.js production build via `npm run build`)
# ---------------------------------------------------------------------------
FROM deps AS builder
WORKDIR /app
COPY --from=prisma /app/node_modules ./node_modules
COPY . .
RUN npx next build

# ---------------------------------------------------------------------------
# Runner (Next.js standalone output)
# ---------------------------------------------------------------------------
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
# Next.js standalone binds to $HOSTNAME, which Docker otherwise sets to the
# container id. Bind all IPv4 interfaces so Docker healthchecks and published
# ports reach the server on 127.0.0.1.
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

# Non-root user
RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs

# Standalone server entry and static assets (traced production node_modules are
# already bundled inside .next/standalone).
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

# Liveness probe: process is up and serving HTTP.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
