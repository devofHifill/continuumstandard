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
| `staging` | Vercel | Neon — staging project | synthetic seed, reset freely | the team and the client, for UAT (B8.7) |
| `production` | Vercel | Neon — production project | real facilities and learners | everyone |

`APP_ENV` exists because `NODE_ENV` cannot tell these apart: preview, staging and
production are all built with `NODE_ENV=production`.

### Rules that must not bend

- **Separate databases and separate keys per environment.** Never point staging at the
  production database, not even to reproduce a bug.
- **Production data never flows downward.** Staging is seeded from the same synthetic seed
  script as local (B1.5), never from a production dump — it holds real people's names.
- **Secrets live only in the hosting provider's environment settings.** The repo contains
  `.env.example` (placeholders) and nothing else. `.env*` is git-ignored.
- **Only production is indexable.** `SITE_ALLOW_INDEXING=true` is set in exactly one
  place (B9.5).

---

## 2. Which variables each environment needs

Validated by `web/src/server/env.schema.ts`. Run `npm run check:env` to test a set.

| Variable | local | preview | staging | production | Notes |
|---|---|---|---|---|---|
| `APP_ENV` | `local` | `preview` | `staging` | `production` | |
| `DATABASE_URL` | Docker container | — | Neon staging | Neon production | Neon requires `?sslmode=require` |
| `SITE_BASE_URL` | `http://localhost:3000` | `https://continuum.fillforge.cloud` | staging URL | live domain | no trailing slash |
| `SITE_ALLOW_INDEXING` | `false` | `false` | `false` | `true` | |
| `AUTH_MODE` | `mock` | `mock` | `mock` | `mock` | Becomes `api` everywhere at B7.1, when the screens stop reading from localStorage. Until then `api` would redirect every visitor to `/login` |
| `NEXT_PUBLIC_DEMO_TOOLS` | `true` | `true` | `false` | `false` | baked into the bundle at build time (B7.4) |

Variables added by later phases — Mux (B5), the email provider (B6), Turnstile (B6.3),
Sentry (B9.3) — get a row here and a line in `.env.example` when that phase starts.

---

## 3. Neon (BD6)

Two **separate Neon projects**, not two branches of one. Branches of a single project share
a billing and access boundary, and an accidental branch reset would be one click away from
production. Separate projects means separate connection strings, separate roles and no
path from a staging credential to production data.

| | Staging project | Production project |
|---|---|---|
| Postgres | 17 — matches local Docker | 17 |
| Region | nearest the Vercel region | nearest the Vercel region |
| Branches | `main`, plus throwaway branches per pull request if we wire that up later | `main` only |
| Backups | Neon's point-in-time restore | point-in-time restore **plus a tested restore** (B9.2) |

Within each project, two roles, for the reason set out in
[LOCAL_DEV.md §3](LOCAL_DEV.md#two-roles-on-purpose): an owner that runs migrations, and a
non-superuser the application connects as, so row-level security (BD5) is actually
exercised rather than silently bypassed.

### Still to do (needs accounts, not code)

- [ ] Create the two Neon projects and record the connection strings in Vercel
- [ ] Create the two Vercel projects (staging, production) from this repository
- [ ] Decide apex vs `www` for `thecontinuumstandard.com` and set `SITE_BASE_URL`
- [ ] Get DNS access and hosting-account ownership from the client (BACKEND_PLAN §5)

These are the reason B0.4 is not finished: the code and configuration are ready, the
accounts are not ours yet.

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
