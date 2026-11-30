# Continuum-Standard — production image for the client preview (mock data).
# Three stages: install → build → run. Only the last one ships.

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