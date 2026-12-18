# Environments

Four places this app runs, what each is for, and which values each one needs
(BACKEND_PLAN B0.3, B0.4; scope §15 requires separate development, staging and production
environments with separate databases and keys).

---

## 1. The four environments

| `APP_ENV` | Where | Database | Data | Who sees it |
|---|---|---|---|---|
| `local` | your machine | Docker Postgres ([LOCAL_DEV.md](LOCAL_DEV.md)) | synthetic seed | you |
| `preview` | Hostinger VPS, `continuum.fillforge.cloud` | none yet — browser `localStorage` | synthetic seed | the client, behind basic auth ([PREVIEW_DEPLOY.md](PREVIEW_DEPLOY.md)) |
| `staging` | Hostinger VPS | Postgres container, staging stack | synthetic seed, reset freely | the team and the client, for UAT (B8.7) |
| `production` | Hostinger VPS | Postgres container, production stack | real facilities and learners | everyone |

`APP_ENV` exists because `NODE_ENV` cannot tell these apart: preview, staging and
production are all built with `NODE_ENV=production`.

### Rules that must not bend

- **Separate databases and separate keys per environment.** Never point staging at the
  production database, not even to reproduce a bug.
- **Production data never flows downward.** Staging is seeded from the same synthetic seed
  script as local (B1.5), never from a production dump — it holds real people's names.
- **Secrets live only on the host, in each stack's env file outside the repository.** The
  repo contains `.env.example` (placeholders) and nothing else. `.env*` is git-ignored. On
  the VPS they belong in a root-owned file that Docker Compose reads, never in the compose
  file itself, which is in git.
- **Only production is indexable.** `SITE_ALLOW_INDEXING=true` is set in exactly one
  place (B9.5).

---

## 2. Which variables each environment needs

Validated by `web/src/server/env.schema.ts`. Run `npm run check:env` to test a set.

| Variable | local | preview | staging | production | Notes |
|---|---|---|---|---|---|
| `APP_ENV` | `local` | `preview` | `staging` | `production` | |
| `DATABASE_URL` | Docker container | — | staging Postgres container | production Postgres container | Reached over the Docker network by service name, so it never crosses the public internet and needs no TLS |
| `SITE_BASE_URL` | `http://localhost:3000` | `https://continuum.fillforge.cloud` | staging URL | live domain | no trailing slash |
| `SITE_ALLOW_INDEXING` | `false` | `false` | `false` | `true` | |
| `AUTH_MODE` | `mock` | `mock` | `api` | `api` | `api` since B7.1: the proxy turns signed-out visitors away before a page is sent. Held at `mock` where the build still runs on browser storage, since there `api` would redirect every visitor to `/login` |
| `NEXT_PUBLIC_DEMO_TOOLS` | `true` | `true` | `false` | `false` | **Build time, not run time.** B7.4 swaps the demo modules for inert ones when this is `false`, so the toolbar, the account switcher and the mock's seed are absent rather than hidden |
| `NEXT_PUBLIC_DATA_SOURCE` | `mock` | `mock` | `api` | `api` | **Build time, not run time** — and the one to get wrong quietly. Unset means `mock`, so a deployment missing it serves a bundle running on browser storage with an idle Postgres beside it and nothing in the logs to say so. Setting it in `environment:` has no effect whatsoever |
| `MAIL_TRANSPORT` | `log` | `none` | *(unset)* | *(unset)* | Passed through by the compose files, awaiting the provider account and DNS (Q11). `log` **refuses to run outside local** — an invite link in a deployed log is a live credential — so until a provider is configured, inviting anybody on staging fails loudly. That is what currently blocks B7.6's invite step |

Variables added by later phases — Mux (B5), the email provider (B6), Turnstile (B6.3),
Sentry (B9.3) — get a row here and a line in `.env.example` when that phase starts.

---

## 3. Hosting: the Hostinger VPS (BD6)

Changed on 2026-12-16 — this was Vercel + Neon. See BACKEND_PLAN §2a for the decision and
the condition attached to it.

```
 ┌──────────────────── Hostinger VPS ─────────────────────┐
 │  n8n-traefik-1  — owns :80 and :443, issues the certs  │
 │        │                                                │
 │        ├── continuum-preview   (mock build, no database)│
 │        ├── continuum-staging ──→ postgres-staging       │
 │        └── continuum-prod ─────→ postgres-prod          │
 │                                                         │
 │  n8n, artweel-*, fdgsms-*, booking-redis — untouched    │
 └─────────────────────────────────────────────────────────┘
```

**Two stacks, two Postgres containers, two named volumes.** Not two databases inside one
server: separate containers mean a staging mistake cannot reach production data, and either
can be restarted or restored without touching the other. It is the same reasoning that chose
two separate Neon projects over two branches of one.

| | Staging stack | Production stack |
|---|---|---|
| Postgres | 17-alpine — matches local Docker | 17-alpine |
| Exposure | **no published port** — only the app container, over the Docker network | same |
| Volume | named Docker volume, staging only | named Docker volume, production only |
| Backups | nightly dump, kept on the box | nightly dump **copied off the VPS**, plus a rehearsed restore (B9.2) |

Within each stack, two roles, for the reason in
[LOCAL_DEV.md §3](LOCAL_DEV.md#two-roles-on-purpose): an owner that runs migrations, and a
non-superuser the application connects as, so row-level security (BD5) is actually exercised
rather than silently bypassed.

### What self-hosting makes our job

A managed database did these for us. Now they are tasks with owners:

- **Backups that leave the machine.** A dump on the same disk as the database is not a
  backup. This blocks real client data, not just launch (B9.2).
- **A restore somebody has actually run.** Into a scratch database, with the row counts
  checked. An untested backup is a hope.
- **Disk-space alerting.** Postgres stops writing when the volume fills, and this box is
  shared with other workloads.
- **Postgres major-version upgrades.** A planned task with a maintenance window, not an
  automatic one.
- **A published-port check.** The database must never be reachable from the internet. The
  box has had an exposed Redis port before, so this gets verified, not assumed.

### Still to do

- [ ] Check VPS headroom — CPU, RAM and **disk** — for two Postgres stacks beside the
      existing workloads (BACKEND_PLAN §5)
- [x] Write the staging and production compose stacks with Traefik labels — `deploy/staging/`, `deploy/production/`, see [VPS_DEPLOY.md](VPS_DEPLOY.md)
- [ ] Pick the off-box backup destination (B9.2)
- [ ] Decide apex vs `www` for `thecontinuumstandard.com` and set `SITE_BASE_URL`
- [ ] Get DNS access and hosting-account ownership from the client (BACKEND_PLAN §5)

These are the reason B0.4 is not finished. No third-party accounts are needed any more —
the work is compose files and a backup job.

---

## 4. How a value gets added

1. Add it to the right schema in `web/src/server/env.schema.ts`, with a comment saying what
   it is for. Required or optional, with a default where a sensible one exists.
2. Add it to `web/.env.example` with a **placeholder**, never a real value.
3. Add a row to the table in §2 above.
4. Set it in each hosting environment that needs it.
5. Run `npm run check:env` locally and let CI run it too.

A browser-visible value instead goes in `web/src/lib/publicEnv.ts` with a `NEXT_PUBLIC_`
name — and is public forever, so it is never a secret.
