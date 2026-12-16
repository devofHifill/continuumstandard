# Continuum-Standard — container image.
#
# Stages: install → build → run, plus a separate `migrate` target.
# `docker build` with no --target gives the small runtime image; the deployed stacks also
# build --target migrate to get a throwaway image that can apply migrations (the runtime
# image deliberately has no drizzle-kit and no node_modules).

# ---- 1. Install dependencies (cached until package-lock.json changes)
FROM node:22-alpine AS deps
WORKDIR /app
RUN apk add --no-cache libc6-compat
COPY package.json package-lock.json ./
RUN npm ci

# ---- 2. Build the app
FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# NEXT_PUBLIC_* values are baked in at BUILD time, not read at run time.
# "true" keeps the DEMO bar so the client can switch roles.
ARG NEXT_PUBLIC_DEMO_TOOLS=true
ENV NEXT_PUBLIC_DEMO_TOOLS=$NEXT_PUBLIC_DEMO_TOOLS \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---- 3. Run (small image, non-root user)
FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs
COPY --from=build --chown=nextjs:nodejs /app/public ./public
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]

# ---- 4. Migrations (built on demand with --target migrate, never shipped alongside the app)
#
# Separate from the run stage on purpose: the runtime image carries only `.next/standalone`,
# with no drizzle-kit, no SQL files and no dev dependencies. Giving the running app the
# ability to alter its own schema is exactly what the two-role split (B1.3) exists to prevent.
# This image connects as the owner; the app never can.
FROM node:22-alpine AS migrate
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY package.json drizzle.config.ts ./
COPY drizzle ./drizzle
# drizzle.config.ts imports the env schema, and `generate` would need the table definitions.
COPY src/server ./src/server
# MIGRATION_DATABASE_URL comes from the environment; there is no .env file in this image.
CMD ["npx", "drizzle-kit", "migrate"]
