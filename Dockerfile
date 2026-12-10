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

# ---------------------------------------------------------------------------
# Dependencies (full install so the Prisma CLI and engines are available)
# ---------------------------------------------------------------------------
FROM base AS deps
RUN apt-get update && apt-get install -y --no-install-recommends \
      openssl \
      ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci

# ---------------------------------------------------------------------------
# Prisma client generation (also used by the `migrate` compose service)
# ---------------------------------------------------------------------------
FROM deps AS prisma
COPY prisma ./prisma
RUN npx prisma generate

# ---------------------------------------------------------------------------
# Build (Next.js production build via `npm run build`)
# ---------------------------------------------------------------------------
FROM deps AS builder
WORKDIR /app
COPY --from=prisma /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build

# ---------------------------------------------------------------------------
# Runner (Next.js standalone output)
# ---------------------------------------------------------------------------
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production

# Non-root user
RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs

# Standalone server entry, static assets, public folder, and node_modules
# required by the standalone server at runtime.
COPY --from=builder /app/next.config.ts ./
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/node_modules ./node_modules

USER nextjs

EXPOSE 3000
CMD ["node", "server.js"]
