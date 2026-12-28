# Base image — Node 22 (Node 20 is EOL; @supabase/supabase-js warns on <22)
FROM node:22-alpine AS base

# Install dependencies only when needed
FROM base AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app

# Copy package files for dependency installation
COPY package.json package-lock.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/landing/package.json ./apps/landing/package.json

RUN npm ci

# The mobile app exported for the browser: what the site shows on a phone (/m).
# A stage of its own, so the app's packages never reach the website's build.
FROM base AS phone
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/landing/package.json ./apps/landing/package.json
COPY apps/mobile/package.json ./apps/mobile/package.json
COPY packages/api/package.json ./packages/api/package.json
COPY packages/core/package.json ./packages/core/package.json
COPY packages/tokens/package.json ./packages/tokens/package.json
COPY packages/types/package.json ./packages/types/package.json
RUN npm ci
COPY . .
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_STREAM_API_KEY
RUN node scripts/build-web-app.mjs

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app
# npm workspaces hoist all dependencies to the ROOT node_modules (including the
# per-workspace symlinks like node_modules/web -> ../apps/web), so copying the
# root tree is sufficient. Per-app node_modules dirs are empty/absent and must
# NOT be copied — doing so breaks the build in a clean environment.
COPY --from=deps /app/node_modules ./node_modules
COPY . .
COPY --from=phone /app/apps/web/public/m ./apps/web/public/m

# Disable telemetry during build
ENV NEXT_TELEMETRY_DISABLED=1

# NEXT_PUBLIC_* values are inlined into the client bundle at BUILD time — runtime
# env vars CANNOT change already-built client JS. Railway must pass these as
# *build* variables (build args). If omitted, the client bundle ships blank
# Supabase/Stream config and the browser app cannot authenticate.
#
# Every NEXT_PUBLIC_* var referenced by client ("use client") code MUST be
# listed here. A var missing from this list still resolves correctly in
# server code (Route Handlers read live process.env at request time), which
# is exactly what makes this failure mode confusing: server routes report the
# new value immediately, while every client bundle keeps the old one until a
# real rebuild happens with the ARG wired through. Bit us for
# NEXT_PUBLIC_PHONE_OTP_ENABLED on 2026-07-31 — see
# docs/operations/WEB_MOBILE_PARITY_2026-07-31.md.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_STREAM_API_KEY
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_PHONE_OTP_ENABLED
ARG NEXT_PUBLIC_SENTRY_DSN
ARG NEXT_PUBLIC_RAZORPAY_KEY_ID
# The deploy's git SHA. Tags every browser error with the build it came from —
# the server half reads SENTRY_RELEASE from the live environment instead.
ARG NEXT_PUBLIC_SENTRY_RELEASE
# Product analytics. Optional: with no key, lib/analytics.ts never loads
# posthog-js at all, so an unset value costs nothing and ships nothing.
ARG NEXT_PUBLIC_POSTHOG_KEY
ARG NEXT_PUBLIC_POSTHOG_HOST
# Which environment the browser bundle belongs to. Tags every analytics event
# (dev and staging share one PostHog project), and like every NEXT_PUBLIC_* it
# is frozen at build time — the runtime value set on the container is not seen
# by browser code.
ARG NEXT_PUBLIC_APP_ENV
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY \
    NEXT_PUBLIC_STREAM_API_KEY=$NEXT_PUBLIC_STREAM_API_KEY \
    NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    NEXT_PUBLIC_PHONE_OTP_ENABLED=$NEXT_PUBLIC_PHONE_OTP_ENABLED \
    NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN \
    NEXT_PUBLIC_RAZORPAY_KEY_ID=$NEXT_PUBLIC_RAZORPAY_KEY_ID \
    NEXT_PUBLIC_SENTRY_RELEASE=$NEXT_PUBLIC_SENTRY_RELEASE \
    NEXT_PUBLIC_POSTHOG_KEY=$NEXT_PUBLIC_POSTHOG_KEY \
    NEXT_PUBLIC_POSTHOG_HOST=$NEXT_PUBLIC_POSTHOG_HOST \
    NEXT_PUBLIC_APP_ENV=$NEXT_PUBLIC_APP_ENV

# Build the Next.js app in standalone mode
RUN npm run build --workspace=web

# Production image, copy all the files and run next
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Phones get the app at /m, which this image holds. Set to 0 on the container to
# go back to the dashboard on phones without a new build.
ENV WEB_PHONE_APP=1

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/apps/web/public ./apps/web/public

# Set the correct permission for prerender cache
RUN mkdir .next
RUN chown nextjs:nodejs .next

# Leverage Next.js standalone output tracing to keep image size small
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static

# Source maps stop here.
#
# next.config.ts turns them on so the deploy can upload them to Sentry
# (scripts/upload-sentry-sourcemaps.sh, which reads them out of the BUILDER
# stage). Serving them as well would publish the original TypeScript to
# anyone who opens devtools, so the deployed image carries none.
#
# `-exec rm` rather than `-delete`: busybox find on alpine does not carry
# -delete in every build, and a silent failure here is a source leak.
RUN find ./apps/web/.next -name '*.map' -type f -exec rm -f {} +

USER nextjs

EXPOSE 3000

ENV PORT=3000

# server.js is created by next build when output: 'standalone' is enabled
CMD ["node", "apps/web/server.js"]
