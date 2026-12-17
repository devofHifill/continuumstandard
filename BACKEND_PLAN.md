# Continuum-Standard — Backend Plan & Tracker (Phase 1)

Status: **🟨 B4 at 3/8 (B4.1–B4.3 done), B4.4 next** — plan approved 2026-11-24 (decisions in §2, record in §2a); building started 2026-12-16.

Sources:
- `Continuum_Standard_Phase1_Master_Development_Scope.docx`: §2, §6, §8, §9, §13, §15 and §16
- [docs/BACKEND_HANDOVER.md](docs/BACKEND_HANDOVER.md): the contract that the finished frontend expects

Legend: ⬜ not started · 🟨 in progress · ✅ done · ⏸ blocked/waiting

---

## 1. Progress overview

| Phase | Scope | Proves (scope gate) | Status | Done / Total |
|---|---|---|---|---|
| B0 | Decisions, project setup, environments, CI | §15 workflow | 🟨 | 5 / 8 (B0.4, B0.6, B0.8 open) |
| B1 | Database schema, migrations, seed | §8 data model | ✅ | 6 / 6 (verified locally; applying it on a server is tracked in §5 and B7) |
| B2 | Authentication & sessions | §6.2 | ✅ | 8 / 8 |
| B3 | Accounts & facilities API + tenant scoping | Gate 3 | ✅ | 7 / 7 |
| B4 | Training content & learning API | Gate 4 | 🟨 | 3 / 8 |
| B5 | Video hosting & media | §6.6, Gate 2 on real hosting | ⬜ | 0 / 6 |
| B6 | Email, demo leads, website CMS | §6.1 | ⬜ | 0 / 6 |
| B7 | Switch the frontend to the real API | End-to-end on staging (§5) | ⬜ | 0 / 6 |
| B8 | Security & QA | §13.2, regression | ⬜ | 0 / 8 |
| B9 | Production launch | Gate 5 | ⬜ | 0 / 7 |

---

## 2. Decisions to agree (proposed defaults)

The scope's direction (§9) is a modular API, PostgreSQL, and AWS/Mux, to be "confirmed during discovery". Defaults were proposed and **approved as-is on 2026-11-24** — see the approval record in §2a.

| ID | Decision | Proposed default | Why | Alternatives | Status |
|---|---|---|---|---|---|
| BD1 | Where the API lives | **Inside the existing Next.js app**, as REST route handlers under `/api/v1/*`, calling a separate domain/service layer | One codebase and one deploy. The service layer stays framework-free, so it can move to its own service later | Separate Node API (NestJS / Fastify); GraphQL | ✅ Agreed |
| BD2 | Database | **PostgreSQL** (managed) | Named in scope §9; relational integrity, row-level security | MySQL; MongoDB (poor fit for relational data) | ✅ Agreed |
| BD3 | Data access / migrations | **Drizzle ORM + drizzle-kit migrations** | Typed, close to SQL, works well with Postgres row-level security; migrations in git (§15) | Prisma (friendlier, weaker for RLS); raw SQL | ✅ Agreed |
| BD4 | Authentication | **Own session auth**: opaque random token in an `httpOnly` `Secure` `SameSite=Lax` cookie, stored hashed in a `sessions` table; **argon2id** passwords | Invite-only accounts, no social login; a session can be revoked instantly on deactivation (handover §3) | Auth library (Auth.js, Better Auth); JWTs (hard to revoke) | ✅ Agreed |
| BD5 | Tenant isolation | **Two layers:** every repository function takes the caller's scope; **plus Postgres row-level security** on facility-owned tables | Scope §8 asks for enforcement at the "server/API and database access layer" | App-layer checks only | ✅ Agreed |
| BD6 | Hosting | **Hostinger VPS** — app and Postgres as Docker containers behind the existing Traefik; separate staging and production stacks | Infrastructure the team already runs daily; the Traefik + Docker pattern is proven on this app by the client preview. App and database on one host means no connection-pool workarounds, no egress costs, one bill, no vendor lock-in, and the data stays somewhere the team controls. **Superseded Vercel + Neon on 2026-12-16** (see §2a) | Vercel + Neon (managed backups and per-PR preview deploys, at the cost of a second vendor and a serverless connection model); AWS ECS / RDS | ✅ Agreed — **conditional on B9.2: off-box backups and a rehearsed restore before real data** |
| BD7 | Video | **Mux**: direct upload, HLS, signed playback, captions tracks | The frontend adapter already plays HLS; signed URLs restrict viewing to assigned learners | AWS MediaConvert + CloudFront (more work) | ✅ Agreed |
| BD8 | File storage (thumbnails, captions) | **S3-compatible bucket** (S3, or MinIO on the VPS) | Small files, public-read thumbnails, private captions if needed. Vercel Blob dropped with BD6; decide S3 vs self-hosted MinIO in B5 | Store in database (no) | ✅ Agreed — provider open |
| BD9 | Email | **Postmark** or **Resend** (transactional only) | Invite, password reset, lead notification; good deliverability | AWS SES | ✅ Agreed |
| BD10 | Website CMS (old D10) | **Decide after the client reviews the site.** Default: a small in-app "Site content" editor for the copy blocks the client changes often; the layout stays in code | Scope only asks for "basic CMS controls for routine updates" | Headless CMS (Sanity, Contentful); no CMS | ⏸ Waiting on client review |
| BD11 | Validation | **Zod** schemas at every API boundary, shared with the forms | One source of truth for input rules (§13.2 validate/sanitize) | Hand-written checks | ✅ Agreed |
| BD12 | Testing | **The 74 mock tests become a shared contract suite**, run against both `MockDataService` and the real API (against a test Postgres) | The mock was built to be the specification; one suite proves both behave the same | Write new API tests from scratch | ✅ Agreed |
| BD13 | Bot / abuse protection | Rate limits on login, reset and demo-request endpoints, plus **Cloudflare Turnstile** on the public form | Public endpoints are the main attack surface | Honeypot only | ✅ Agreed |
| BD14 | Monitoring | **Sentry** (errors) + uptime check + database backups with a **tested restore** | Scope §13.1: "backups and basic monitoring verified" | Hosting provider logs only | ✅ Agreed |


### 2a. Approval record

| Date | Approved by | What was approved | Not approved / still open |
|---|---|---|---|
| 2026-11-24 | Project lead, in chat ("approve defaults") | All proposed defaults **BD1–BD9 and BD11–BD14**, exactly as written in §2: API inside the Next.js app as a modular monolith (BD1); PostgreSQL (BD2); Drizzle ORM + migrations (BD3); own database sessions in an httpOnly cookie with argon2id passwords (BD4); two-layer tenant isolation — scoped repositories + Postgres row-level security (BD5); Vercel + Neon/Supabase hosting (BD6); Mux video (BD7); S3-compatible file storage (BD8); Postmark/Resend email (BD9); Zod validation (BD11); one contract test suite for mock and API (BD12); rate limits + Turnstile (BD13); Sentry + uptime + tested backups (BD14). Also the phase plan B0–B9 and task lists in §3 | **BD10** (website CMS) — waits for the client's site review. **BD6** — hosting needs the client's domain and account access. Choosing *between* the named options (Neon or Supabase, Postmark or Resend) is made during B0. **Coding** — not started; needs a separate go-ahead for B0 (CLAUDE.md rule) |

| 2026-12-16 | Project lead, in chat | **BD6 changed: Hostinger VPS replaces Vercel + Neon**, for the database as well as the app. Raised against it: backups stop being a managed checkbox and become an owned job, and the box is shared with `n8n`, `artweel-*`, `fdgsms-*` and `booking-redis`, so the blast radius is wider than an isolated managed database. Accepted knowingly — the team runs this VPS daily, the Traefik + Docker pattern is already proven on this app, and no code is provider-specific (`DATABASE_URL` points anywhere), so the change is deployment-only and reversible | **Condition attached:** B9.2 (off-box backups + one rehearsed restore) must be done **before any real client data lands**, not at launch. Also still open: whether file storage is S3 or self-hosted MinIO (BD8) |

Any later change to an approved decision gets a new row here and a change-log entry (§7).

---

## 3. Phases and tasks

### B0 — Decisions, setup, environments, CI
| ID | Task | Status | Notes |
|---|---|---|---|
| B0.1 | Agree decisions BD1–BD14 | ✅ | Approved 2026-11-24 except BD10 (waits for client) — §2a |
| B0.2 | Server code layout: `web/src/server/` (db, repositories, services, http) — never imported by client components | ✅ | `src/server/{db,repositories,services,http}` + [README](web/src/server/README.md). Two guards: `import "server-only"` in every module, and an ESLint rule banning `@/server/*` from `src/components/**` and `src/lib/**` (checked: both alias and relative imports are caught) |
| B0.3 | Environment config: typed env loading, `.env.example`, secrets only in the hosting provider | ✅ | Zod schemas in `src/server/env.schema.ts`, cached accessors `serverEnv()` / `dbEnv()` in `env.ts`; browser values in `src/lib/publicEnv.ts`. `npm run check:env` validates a machine's set and redacts the password. `web/.env.example` tracked, every other `.env*` ignored. No `process.env` read directly in app code |
| B0.4 | Three environments: local dev (local Postgres), **staging**, **production** — separate databases and keys | 🟨 | Designed and documented: [docs/ENVIRONMENTS.md](docs/ENVIRONMENTS.md) — four environments including the client preview, plus the variable matrix. `APP_ENV` added because `NODE_ENV` can't tell preview/staging/production apart. **Changed 2026-12-16 (BD6):** staging and production are now two Docker stacks on the Hostinger VPS, each with **its own Postgres container and volume** — separate databases, not two schemas in one. **Stacks written 2026-12-16:** `deploy/staging/` and `deploy/production/` — app + Postgres behind Traefik, database on an `internal: true` network with no published port, a `migrate` service that connects as the owner so the running app cannot alter its own schema, and `.env.example` per stack. Both validated with `docker compose config`; the `$$` escape in the www→apex redirect verified against a real container's labels. Guide: [docs/VPS_DEPLOY.md](docs/VPS_DEPLOY.md). **Still to do:** the VPS headroom check (§5), then bring staging up |
| B0.5 | GitHub Actions CI: typecheck, lint, unit + contract tests, build on every PR | ✅ | [.github/workflows/ci.yml](.github/workflows/ci.yml): `check:env`, typecheck, lint, 74 tests, build on every PR and push to `main`; Node 22, `npm ci`, npm cache, concurrency cancel. The same four commands a developer runs (docs/LOCAL_DEV.md §4). First run (PR #11) **failed**: `tsc` cannot see Next's generated `LayoutProps`/`PageProps` types on a fresh checkout, since `.next/types` is git-ignored. Fixed by making `typecheck` run `next typegen` first, which also fixes a fresh clone locally. Whole sequence re-verified from a clean tree |
| B0.6 | Protect `main`: PRs only, CI must pass | ⬜ | **Deferred by the project lead on 2026-12-16 ("leave it for now"), not blocked.** The note here was stale twice over and is corrected: the repository is `devofHifill/continuumstandard` (no hyphen), and `gh` *is* authenticated on this machine as `devofHifill`, so this can now be done from the command line rather than only in Settings. Verified 2026-12-16: `repos/.../branches/main/protection` returns nothing — `main` is unprotected, which is how PR #11 merged red. CI has had its green run (#12), so turning it on would no longer block merges |
| B0.7 | Local database setup that works on Windows (Docker Postgres, or a Neon dev branch) | ✅ | **Docker Postgres chosen.** `web/docker-compose.dev.yml` → `postgres:17-alpine` (the same major version the VPS will run), named volume, healthcheck, `npm run db:up/db:down/db:reset`. Init SQL creates `continuum_test` and a **non-superuser** `continuum_app` role so row-level security isn't silently bypassed in development (BD5). Verified running: PG 17.12 healthy, both databases present, reachable on the mapped host port. Guide: [docs/LOCAL_DEV.md](docs/LOCAL_DEV.md) |
| B0.8 | **Do first:** deploy today's mock-data build to a password-protected preview URL so the client can review it | 🟨 | Target `https://continuum.fillforge.cloud` on the Hostinger VPS, behind the existing Traefik with basic auth + `noindex`. Manual step-by-step guide: `docs/PREVIEW_DEPLOY.md`. Synthetic data only. Not the staging environment (B0.4) |

### B1 — Database
| ID | Task | Status | Notes |
|---|---|---|---|
| B1.1 | Schema for every entity in `web/src/lib/types.ts` + `sessions`, `auth_tokens`, `leads`, `activity_events` | ✅ | 18 tables in `web/src/server/db/schema/` (accounts, content, learning, platform) + 6 Postgres enum types. Options, questions and attempt answers are **tables, not JSON**, so answers carry real foreign keys. **PKs are `text`**: the seed reuses the mock's ids so the 74 tests can become the contract suite unrewritten (BD12) |
| B1.2 | Constraints: unique lower-cased email; unique (user, module) assignment/progress; unique (user, checkpoint) response; `facility_id NOT NULL` except Super Admin; foreign keys with `RESTRICT` on answered content | ✅ | All of them, plus a check that a Super Admin has no facility and everyone else has one, and that `completed_at` exists exactly when status is COMPLETED. 10 check constraints, 32 foreign keys. Facility-owned tables carry a denormalised `facility_id` kept honest by a **composite FK** `(user_id, facility_id) → users(id, facility_id)`. Verified: deleting answered content and mis-claiming a facility are both refused |
| B1.3 | Row-level security policies on facility-owned tables (BD5) | ✅ | `drizzle/0001_row_level_security.sql`: `app.*` helper functions reading `SET LOCAL` settings, policies on all 9 facility-owned/platform tables, grants for the non-superuser `continuum_app`. **Fails closed** — no context returns no rows. Verified as `continuum_app`: Harbor admin sees 7 users / 0 leaked, Pinecrest 4 / 0, Super Admin 12; moving a learner between facilities and assigning into another facility are both refused; the role cannot run DDL. **Revised by B3** in `drizzle/0003_admin_policies.sql`: `auth_tokens` and `sessions` were closed to everyone but the authentication context, which refused two ordinary administrative acts — see the change log. Full matrix still due in B8.2; B4.1 added policies to the seven **content** tables, which B1.3 had deliberately left open, via `drizzle/0004_content_policies.sql` |
| B1.4 | First migration + migration workflow documented (no manual production changes, §15) | ✅ | `drizzle/0000_tables.sql` (generated) and `0001_row_level_security.sql` (hand-written). Workflow, the two-connection model and the one trap — a new facility-owned table gets grants automatically but **no policy** — in [web/src/server/db/README.md](web/src/server/db/README.md) |
| B1.5 | Seed script = the mock seed (same facilities, people, modules) for dev and staging | ✅ | `npm run db:seed` **imports `createSeed()` from the mock** rather than restating it, so the two cannot drift. Refuses to run when `APP_ENV=production`. Loaded: 2 facilities, 12 users, 3 modules, 6 checkpoints + 24 options, 3 assessments with 13 questions + 52 options, 6 assignments, 3 progress, 6 responses, 3 attempts, 1 lead, 4 events. Not seeded: passwords (argon2id is B2.1) and the mock's demo inbox |
| B1.6 | Indexes for the main queries (facility roster, assignments by learner, activity feed) | ✅ | 47 indexes: facility roster by status, assignments by facility and by learner, progress by facility and status, attempts by learner and assessment, the activity feed overall and per facility, sessions by user and by expiry |

### B2 — Authentication & sessions — **8/8 done**
| ID | Task | Status | Notes |
|---|---|---|---|
| B2.1 | Password hashing (argon2id) + the rules in `lib/auth/password.ts` | ✅ | `@node-rs/argon2` (prebuilt binaries, no compiler on Windows or Vercel); OWASP params m=19456, t=2, p=1. Verified: `$argon2id$v=19$m=19456,t=2,p=1$…`, right password true, wrong false, null hash false, corrupt hash false rather than throwing. The seed now hashes `Demo#2026` for the 11 non-invited accounts |
| B2.2 | Login / logout / current session; identical error for unknown email and wrong password | ✅ | One message for all five failures (unknown email, wrong password, invited, deactivated, facility switched off). Timing levelled by verifying unknown emails against a well-formed dummy hash — measured 167 ms unknown vs 179 ms wrong password over HTTP. Verified against all five cases |
| B2.3 | Session cookie + table; sliding expiry; revoke all sessions on deactivation, facility switch-off or password change | ✅ | 32-byte opaque token, SHA-256 in the table, httpOnly + Secure + SameSite=lax + `__Host-` in production. 14-day sliding expiry, touched at most hourly. Verified: logout deletes the row; deactivating a signed-in learner killed their session on the next request |
| B2.4 | Invite and reset tokens: random, stored hashed, single-use, expiring (7 days / 1 hour) | ✅ | Single-use enforced by `UPDATE … WHERE used_at IS NULL` in the same transaction. Verified end to end: check, spend, reuse refused, old password dead, new one live; invite also flipped the account INVITED → ACTIVE |
| B2.5 | Forgot-password always answers the same way | ✅ | Always 200 `{ok:true}` — unknown address, deactivated account, even rate-limited. Verified identical for a real and an unknown address; tokens created only for the real one |
| B2.6 | Rate limiting on login, reset and token endpoints | ✅ | Sliding window in Postgres (migration `0002`), buckets hashed so the table is not a log of who tried from where. Login 10/15 min per email plus 50/15 min per IP. Verified: blocked after 10 on one email, a different email unaffected |
| B2.7 | Server-side route protection (Next.js `proxy`) — signed-out users never receive app pages | ✅ | Optimistic cookie check only, as the Next 16 docs require; the authoritative check is `resolveSession`. **Behind `AUTH_MODE`, default `mock`** — enforcing now would bounce every visitor of the mock build, the client preview included. B7.1 flips it to `api`. Verified with `AUTH_MODE=api`: `/learn` → 307 `/login?next=%2Flearn`, `/login` and the public site untouched |
| B2.8 | CSRF protection for state-changing requests (SameSite cookie + Origin check) | ✅ | SameSite=lax plus an Origin check on every non-GET. Verified: `origin: https://evil.example` → 403 FORBIDDEN, the app's own origin → 200 |

### B3 — Accounts & facilities API (Gate 3)
| ID | Task | Status | Notes |
|---|---|---|---|
| B3.1 | Request context: who is calling, role, facility — built once per request from the session | ✅ | Built with B2 in `authedRoute`; B3 added the authorisation layer on top in [guards.ts](web/src/server/http/guards.ts) — `requireSuperAdmin`, `requireAdmin`, `resolveFacility`, `assertSameFacility`. A `facilityId` in a path or body is a *request*: `resolveFacility` reconciles it with the session and the session wins. 14 unit tests |
| B3.2 | Error mapping: service errors → 400/401/403/404/422; other facilities' data → **404** | ✅ | `errorResponse` existed from B2; B3 **fixed a hole in it**: `parseOrThrow` threw a plain `Error`, so every malformed field on every endpoint — B2's included — answered **500 NETWORK** instead of 422 VALIDATION, and the screens showed "Can't reach the server" with a Try again button that could never work. Now a `ServiceError`, with the schema's own wording and no field name glued on. Regression-tested |
| B3.3 | Super Admin: facilities CRUD + activate/deactivate | ✅ | `GET/POST /admin/facilities`, `PATCH /admin/facilities/:id`, `POST .../activate` and `.../deactivate`. Duplicate names refused case-insensitively. Switching a facility off ends every session in it **in the same transaction** as the flag — verified: its learner and its admin were both signed out on their next request, could not sign in again, and everything came back on reactivation with nothing deleted. List counts (admins, learners, assignments, completion) checked against independently written SQL |
| B3.4 | Super Admin: Facility Admins (invite, edit, deactivate, resend invite, reset access) | ✅ | `GET/POST /admin/facility-admins`, `PATCH`, `activate`/`deactivate`, `invite`, `password-reset`. Created INVITED with a link (D8); several per facility (D11). Reactivating someone who never set a password returns them to INVITED, not ACTIVE. "Reset access" refuses an INVITED admin with "Resend the invite instead." |
| B3.5 | Facility Admin: learners (add, edit, deactivate/reactivate, resend invite) | ✅ | `GET/POST /facilities/:id/learners`, `PATCH /learners/:id`, `activate`/`deactivate`/`invite`. Deactivating ends their sessions at once — verified against a signed-in learner. An email already held **in another facility** is refused with the right message, which needs the unique index rather than a lookup: behind row-level security the lookup cannot see it (see the change log) |
| B3.6 | Profile: update own name/job title, change password | ✅ | `PATCH /me` for name and job title; `POST /me/password` came with B2.3. Email, role and facility sent in the body are ignored — verified that a learner cannot promote themselves |
| B3.7 | Activity events written for critical admin actions (scope §6.2 "audit … where practical") | ✅ | Written **in the same transaction as the action**, so the feed cannot disagree with the data — verified by reconciliation: 1 facility created → 1 FACILITY_CREATED, 2 people created → 2 USER_CREATED, and the refused creates left no line at all. Messages are composed and stored as text, so renaming someone later does not rewrite history |

### B4 — Training content & learning API (Gate 4)
| ID | Task | Status | Notes |
|---|---|---|---|
| B4.1 | Content editor API: modules, video, checkpoints, assessment, status; refuse to delete answered content | ✅ | 6 endpoints under `/admin/modules`. Rules imported from `lib/content.ts`, not reimplemented, so the editor and the server say the same sentence. Answered content is protected twice: the service names the item, and ON DELETE RESTRICT is the guarantee. New migration `0004_content_policies.sql` makes "only a Super Admin writes content" a database rule — B1.3 had left these seven tables without policies |
| B4.2 | Publishing rules (`publishProblems`), DRAFT only if never assigned, DISABLED blocks new assignments | ✅ | One `POST /admin/modules/:id/status` for all three states, because the rules are about the transition. Publishing demands a complete module and lists what is missing; a DRAFT can be complete and simply unpublished |
| B4.3 | Assignments: many × many, ACTIVE modules only, skip existing pairs | ✅ | `POST /facilities/:id/assignments`. Learners scoped by `managedPerson`, exported from B3 rather than copied. Idempotent through `onConflictDoNothing`, so the count returned is what the constraint actually created; a pair lost to a race reads as skipped |
| B4.4 | Playback bundle + checkpoint responses (first answer wins) | ⬜ | |
| B4.5 | Progress: furthest point only moves forward, capped at video length; accept "video completed" only near the end | ⬜ | Stricter than the mock (handover §2) |
| B4.6 | Knowledge check: never send the answer key; server scoring; attempt limits; complete on pass | ⬜ | `lib/learning.ts` |
| B4.7 | Learner views (`/me/training…`) and facility reports (roster, assignments, progress, learner report) | ⬜ | Smaller than planned: the **facility roster** (`GET /facilities/:id/learners`, with per-learner assigned / not started / in progress / completed) shipped with B3.5, since the learner-management screen cannot work without it. Assignments, progress and the learner report remain |
| B4.8 | Super Admin platform summary, activity feed, leads list | ⬜ | |

### B5 — Video & media
| ID | Task | Status | Notes |
|---|---|---|---|
| B5.1 | Mux account + direct upload from the module editor | ⬜ | BD7; needs client videos |
| B5.2 | Duration read from Mux, stored on the video | ⬜ | Removes manual entry |
| B5.3 | Signed playback URLs, issued only to assigned learners (and Super Admin preview) | ⬜ | |
| B5.4 | Captions: upload WebVTT, attach as a Mux text track or serve from storage | ⬜ | Accessibility |
| B5.5 | Thumbnail upload to storage (BD8) | ⬜ | |
| B5.6 | Re-run the §7.1 proof-of-concept checklist on real hosting and real browsers (closes F1.9) | ⬜ | Gate 2 |

### B6 — Email, demo leads, website CMS
| ID | Task | Status | Notes |
|---|---|---|---|
| B6.1 | Email provider + sending domain (SPF/DKIM) | ⬜ | BD9; needs client domain DNS |
| B6.2 | Templates: learner invite, admin invite, password reset, lead notification | ⬜ | Plain, accessible HTML + text |
| B6.3 | Public demo-request endpoint: validation, rate limit, Turnstile, store as Lead | ⬜ | BD13 |
| B6.4 | Lead routing: also send to the client's inbox/CRM | ⏸ | Client decision (old D9) |
| B6.5 | Website CMS per BD10 | ⏸ | After client site review |
| B6.6 | Data retention note: what personal data is stored, for how long (scope §13.2) | ⬜ | |

### B7 — Switch the frontend to the real API
| ID | Task | Status | Notes |
|---|---|---|---|
| B7.1 | `ApiDataService` implementing `DataService` over `fetch`, mapping HTTP errors to `ServiceError` codes | ⬜ | The screens don't change |
| B7.2 | Session bootstrap: `getSession()` is synchronous, so load the session once at startup and cache it | ⬜ | Design point found in planning |
| B7.3 | Refresh after changes: `subscribe` fires after each successful mutation (all open screens refetch — fine at this size) | ⬜ | |
| B7.4 | Remove the demo toolbar and demo outbox from staging/production builds (env flag) | ⬜ | Handover §7 |
| B7.5 | Remove unused methods (`listFacilities`, `listUsers`, `listAssignments`, `listProgress`) and mock-only ones from the production interface | ⬜ | |
| B7.6 | The MVP success test (§17) passes end to end **on staging** with test accounts | ⬜ | Scope §5 acceptance principle |

### B8 — Security & QA
| ID | Task | Status | Notes |
|---|---|---|---|
| B8.1 | Contract suite (BD12) green against the real API | ⬜ | |
| B8.2 | Authorization matrix test: every endpoint × every role × own/other facility, by **direct API call** | ⬜ | Scope §13.2 |
| B8.3 | Input validation and output encoding review; no raw HTML from users | ⬜ | |
| B8.4 | Security headers: CSP, HSTS, frame-ancestors, referrer policy | ⬜ | |
| B8.5 | Dependency audit + secret scanning in CI | ⬜ | |
| B8.6 | Real-browser QA: Safari (iPhone + Mac), Firefox, Edge, throttled network | ⬜ | Closes F7.4 |
| B8.7 | Client review on staging (UAT); feedback logged as in-scope or change request | ⬜ | Scope §15 change control |
| B8.8 | Written list of known security limitations and risks before launch | ⬜ | Scope §13.2 |

### B9 — Production launch (Gate 5)
| ID | Task | Status | Notes |
|---|---|---|---|
| B9.1 | Production stack on the VPS: app + Postgres containers, Traefik labels, domain + SSL | 🟨 | **Compose written and validated** (`deploy/production/`): no published port on the database, `internal: true` network, named volume, www→apex redirect, `SITE_ALLOW_INDEXING` held at `false` until B9.5. Still needs the client's domain cutover — the apex currently serves their live Hostinger site, so staging goes up first |
| B9.2 | Automated backups + **one tested restore** | ⬜ | **Now a blocker, not a launch step (BD6).** Scripts written: `deploy/backup/backup.sh` (nightly `pg_dump`, size and content checked because `pg_dump` exits 0 on an empty database, then **refuses to succeed** unless the off-box copy works) and `deploy/backup/restore-drill.sh` (restores the newest dump into a throwaway database, prints row counts, drops it; never touches the live one). Both parse under `bash -n`. **Still needs a human:** pick the off-box destination, set `/etc/continuum-backup.env`, add the cron lines, run one real backup and one real drill — record the drill date here |
| B9.3 | Monitoring: Sentry, uptime check, alert contact | ⬜ | BD14. Self-hosting adds three things a managed database gave for free: **disk-space alerting**, container restart alerting, and a plan for Postgres major-version upgrades |
| B9.4 | First Super Admin account created securely (no default passwords) | ⬜ | |
| B9.5 | Turn on search indexing (`SITE_ALLOW_INDEXING`) and set `SITE_BASE_URL` | ⬜ | |
| B9.6 | Launch checklist + rollback plan | ⬜ | |
| B9.7 | Runbook: deploy, migrate, restore, rotate keys, add a facility | ⬜ | Larger under BD6 than it would have been: also covers VPS patching, Docker/Traefik restarts and Postgres upgrades |

---

## 4. Requirement coverage

| Scope requirement | Covered by |
|---|---|
| §6.2 secure login/logout, reset, activation, protected routes | B2 |
| §6.2 role checks on frontend **and** backend | F2 (UI) + B3.1, B8.2 |
| §6.2 / §8 facility scoping on server and database | BD5, B1.3, B3.1, B8.2 |
| §6.2 secure password hashing, protected sessions | B2.1, B2.3 |
| §6.2 basic audit of admin actions | B3.7 |
| §6.1 leads stored securely / routed | B6.3, B6.4 |
| §6.1 basic CMS | B6.5 (BD10) |
| §6.4 data-driven content, draft/active | B4.1, B4.2 |
| §6.6 hosted video, persistence across refresh | B5, B4.4, B4.5 |
| §6.7 server scoring, attempts stored | B4.6 |
| §13.1 production, SSL, backups, monitoring | B9 |
| §13.2 direct URL/API access tests across roles and facilities | B8.2 |
| §13.2 input validation, no PHI, limited personal data | BD11, B8.3, B6.6 |
| §15 version control, protected main, dev/staging/prod, migrations | B0.4–B0.6, B1.4 |
| Gate 3 / Gate 4 / Gate 5 | B3 / B4 + B7.6 / B9 |

**Still excluded (Phase 2+), do not build:** billing/Stripe, seats, certificates, CSV/PDF exports, due dates & reminders, org/region hierarchy, Org Admin role, self-service signup, SSO, AI features.

---

## 5. Needs from the client / team

| Item | Needed for | Status |
|---|---|---|
| Approve decisions BD1–BD14 (internal) | B0 | ✅ 2026-11-24 (BD10 open) |
| ~~Neon account + two projects~~ | — | ❌ Dropped 2026-12-16 (BD6 → Hostinger VPS) |
| ~~Vercel account + two projects~~ | — | ❌ Dropped 2026-12-16 (BD6 → Hostinger VPS) |
| VPS headroom check: CPU, RAM and **disk** for two Postgres stacks beside `n8n`, `artweel-*`, `fdgsms-*` | B0.4, B9.1 | ⬜ New with BD6 — the box already runs other client workloads |
| Off-box destination for database backups (object storage or another host) | B9.2 | ⬜ New with BD6 — blocks real data |
| GitHub branch protection on `main` | B0.6 | ⬜ Deferred by the project lead 2026-12-16, not blocked — `gh` is authenticated and CI is green, so it is a one-command change when wanted |
| Domain + DNS access; hosting account ownership | B6.1, B9.1 | 🟨 Domain received 2026-11-30: `thecontinuumstandard.com` (live public site on Hostinger web hosting, Hostinger DNS, no MX yet). Still open: DNS access, apex vs `www`, hosting ownership |
| Where demo requests should go besides the admin page | B6.4 | ⬜ |
| Website review → CMS needs | B6.5 | ⬜ |
| Real videos, captions, checkpoint content, quiz content, pass criteria | B5, B4 | ⬜ |
| Named client reviewer for staging review | B8.7 | ⬜ |
| A VPS Postgres container, so the schema can be applied somewhere other than a laptop | B1 → B7 | ⬜ Migrations and seed are ready and tested locally |

---

## 6. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Client content arrives late | Can't finish B5 or run UAT on real modules | Placeholder content stays clearly labelled (D14); everything else proceeds |
| Tenant-isolation bug | Data leak between facilities — the worst possible failure | Two layers (BD5) + the full authorization matrix test (B8.2) |
| Safari video behaviour differs (native HLS) | Checkpoint pause timing | Test on real iPhone early, in B5.6, not at the end |
| Auth built in-house (BD4) | Security mistakes | Small surface, standard primitives, checklist in handover §3, review in B8 |
| No domain/hosting access | Launch blocked | Ask now (§5); staging can run on the hosting provider's default domain |

---

## 7. Change log

| Date | Change |
|---|---|
| 2026-12-17 | **B4 part one built (B4.1–B4.3), 3/8, verified over HTTP against local Postgres.** Seven endpoints: six under `/admin/modules` for the content editor and publishing, one for assignments. 62 checks driven through the running server as five callers — signed out, learner, Harbor admin, Pinecrest admin, Super Admin — all passing, plus 10 new unit tests (124 total), typecheck, lint and build green. **Shape of it:** the content rules in `lib/content.ts` are *imported*, not reimplemented, so an author sees the same sentence from the editor and from the server — the point of having put them in `lib/` when the mock was built (BD12). One transaction per operation, as in B3. **Migration 0004 closes content to everyone but a Super Admin.** B1.3 deliberately left the seven content tables without policies, reasoning that content belongs to no facility — which answered the tenancy question but not the blast-radius one. These are the only tables every facility shares, so one forgotten `requireSuperAdmin()` in one route handler would have let a single tenant rewrite the platform's training material. Reads stay open, because everyone needs them; writes now require `app.is_super_admin()`. Verified with identities actually set in a transaction — the first attempt used `SET LOCAL` outside one, so nothing was set and *both* the admin and the Super Admin were refused, which would have read as a pass. **The schemas were stealing the content rules' words.** Zod carried `passPercent: min(1).max(100)`, a *rule*, already written in `assessmentProblems`; a pass mark of 0 came back as "Too small: expected number to be >=1" instead of "Pass mark must be a whole number from 1 to 100." The numeric bounds are now deliberately generous — shape here, rules and wording there — and a test pins the division. The same duplication was removed from `estimatedMinutes` and the title limits. **Answered content is protected twice:** the service checks what learners have answered and names the item, while ON DELETE RESTRICT is the guarantee, translated through the cause-chain walk B3 needed for duplicate emails — now shared in `db/errors.ts` and tested for both codes, so "that already exists" and "that is still in use" cannot be confused. **Checked against independent SQL,** after B3's five plausible zeros: all five columns of the content list match for all five modules, and the activity feed reconciles — 6 content edits, 3 status changes, 3 assignment events, with the refused writes leaving no line and the Super Admin's cross-facility assignment the only event with no facility, so no single admin sees it. Every assignment row carries the learner's own facility, not the caller's. **Also found:** four of the first run's five failures were wrong expectations in my own script, not product bugs — `mod-boundaries` is complete and merely unpublished, and both of `mod-intake`'s decision points have been answered. A draft is not the same as an incomplete module. **Not in part one:** playback and checkpoint responses, progress, scoring, the learner's own views and the platform summary (B4.4–B4.8) |
| 2026-12-17 | **B3 built (7/7), verified over HTTP against local Postgres.** 11 new endpoints: facilities, Facility Admins, learners, and `PATCH /me`. 59 checks driven through the running server as four different callers — signed out, learner, Harbor admin, Pinecrest admin, Super Admin — all passing, plus 20 new unit tests (114 total), typecheck, lint and build green. **Shape of it:** one transaction per operation, opened by the service with `withRequestContext`, holding the change, any link it issues, any sessions it ends and the activity line that records it; repositories take that transaction rather than opening their own. Authorisation sits in `http/guards.ts`, where the 404-not-403 rule lives: a Facility Admin naming another facility is told it does not exist, while a role that cannot perform an operation at all gets a 403, because that leaks nothing. **Four problems worth keeping.** First, `auth_tokens` and `sessions` were closed to everyone but the authentication context, so adding a learner (account + invite link, one transaction, as a Facility Admin) and deactivating one (status + sessions) were both refused. Migration `0003_admin_policies.sql` widens them — only a Facility Admin, only over a LEARNER, only in their own facility, and for tokens only the INVITE purpose — rather than reaching for the authentication context, which 0001 reserves and `grep auth_context` is meant to keep honest. Second, in the first draft of that migration SELECT stayed closed, and issuing a fresh invite reported **UPDATE 0** while the UPDATE policy allowed it: an UPDATE must *find* its rows, so the SELECT policies decide what its WHERE can match, and `INSERT … RETURNING` — which Drizzle emits for every `.returning()` — raised outright. Third, `parseOrThrow` threw a plain `Error`, so every validation failure since B2 answered 500 NETWORK instead of 422 VALIDATION. Fourth, every correlated sub-select in the new repository returned **0**: inside a `sql` template Drizzle renders a column unqualified, so `${users.facilityId} = ${facilities.id}` compiled to `WHERE "facility_id" = "id"` and Postgres resolved both against the subquery's own table. Valid SQL, no error, five plausible zeros — found by checking the counts against SQL written independently, not by reading the output. **Also:** a duplicate email in *another* facility cannot be found by looking, because row-level security hides it; the platform-wide unique index is the only component that sees everything, so the insert is attempted and its violation translated — and Drizzle wraps the driver's error, so the code is on `cause`. The friendly pre-check stays, as an optimisation rather than the guarantee. **Not in B3:** assignments, progress and the learner report (B4), and email delivery (B6.2) — invite and reset links are logged in local development only and never returned in a response |
| 2026-12-17 | **Tracker corrections.** Five places had fallen behind the work they describe, all found by reading the trackers against the repository rather than against each other. The §1 overview still showed **B2 as ⬜ 0 / 8** while §3's own B2 heading said "8/8 done" with every task ✅ — the phase was recorded twice and only one copy was updated. `ROADMAP.md` §1 still read "B0 in progress", two phases behind. The learning doc §5.14 still called authentication **📐 Planned** although §5.17 of the same document is **🛠 Built (B2)**, and its §4 still marked the whole HLD **📐 Planned** — now a per-box statement of what is real (frontend, database, authentication) and what is not (the rest of the API, video, email, storage). Two rows inside §4 had been overtaken by decisions rather than by time, and are corrected with them: multi-tenancy is **two** layers since BD5, not "enforced by code on every query", and reliability is owned rather than bought since BD6. **B1 moved 🟨 → ✅**: all six of its tasks are done, and the one thing still outstanding — running the migrations somewhere other than a laptop — is not a B1 task but a §5 need and part of B7, so leaving the phase amber was recording the same gap in two places and making the phase look unfinished. The convention this settles: **a phase's status reflects its own tasks; blockers that live elsewhere are linked, not duplicated.** No code or scope changed |
| 2026-12-16 | **Deployment stacks written for the VPS** (B0.4, B9.1, B9.2 groundwork). `deploy/staging/` and `deploy/production/` are separate compose files rather than one parameterised file — a little duplication bought in exchange for no edit on staging ever reaching production. In each: the app on `n8n_default` for Traefik and on an `internal: true` network for the database; **Postgres with no published port**, reachable only by its own app container as host `db`, with no route to the internet in either direction; a named volume per environment; and a one-shot `migrate` service built from a new Dockerfile target that connects as the **owner**, so the running app still cannot alter its own schema (B1.3). Production adds a www→apex redirect and holds `SITE_ALLOW_INDEXING` at `false` until B9.5. Backup scripts written too, since BD6 made B9.2 a blocker: `backup.sh` verifies the dump's size and that a `users` table is in it (`pg_dump` exits 0 on an empty database) and **fails loudly** rather than finishing quietly when the off-box copy is not configured; `restore-drill.sh` restores into a throwaway database, prints row counts and drops it. Verified: both compose files pass `docker compose config`; the resolved output shows no published ports, `internal: true`, the app on `continuum_app` and migrate on `continuum`; and the `$$` escape in the redirect was confirmed against a real container's labels (`docker compose config` re-escapes it, so reading that output alone would not have proved it). Guide: `docs/VPS_DEPLOY.md`. **Not yet run on the VPS** — needs the headroom check first |
| 2026-12-16 | **BD6 changed: hosting moves to the Hostinger VPS, database included.** Vercel + Neon is dropped; staging and production become two Docker stacks on the VPS already running the client preview, each with its own Postgres container and named volume, behind the Traefik that is already there. **No application code changed** — BD1 put the API inside the app behind a framework-free service layer and nothing uses a provider-specific API, so `DATABASE_URL` simply points somewhere else. What the team gains: infrastructure it already operates, a proven Traefik pattern, no connection-pool workarounds (a long-running Node process suits this better than serverless), one bill, no egress, no lock-in. What it takes on, stated plainly when the decision was made: backups, restores, disk alerting and Postgres upgrades stop being a managed checkbox. **B9.2 is therefore now a blocker rather than a launch step** — nightly dumps copied *off* the VPS and a rehearsed restore, before any real client data lands. The database container publishes no port. Two new items in §5: a VPS headroom check (the box also runs `n8n`, `artweel-*`, `fdgsms-*`, `booking-redis`) and an off-box backup destination; the Neon and Vercel account rows are dropped. Updated: BD6, BD8 (Vercel Blob out, S3 or MinIO open), §2a approval record, B0.4, B9.1–B9.3, B9.7, §5, `docs/ENVIRONMENTS.md` §3, and the learning journal (#123–#125, with #92 marked superseded) |
| 2026-12-16 | **B2 built (8/8), verified end to end against local Postgres.** Sign-in, sign-out, the session endpoint, invite and reset links, change-password, rate limiting, CSRF and proxy route protection — all exercised over HTTP against the running server, not only unit-tested. Shape of it: argon2id via `@node-rs/argon2`; a 32-byte opaque token stored as a SHA-256 hash in an httpOnly, Secure, SameSite=lax, `__Host-`-prefixed cookie; services that throw `ServiceError` and know nothing of HTTP, with one place translating to the five status codes the frontend already understands. User enumeration closed on every path: all five sign-in failures give one message with levelled timing, forgot-password always answers 200, and unknown, used, expired and wrong-purpose links are indistinguishable. Rate limiting is a sliding window in Postgres (migration `0002`) with hashed buckets, so the table never becomes a record of who tried to sign in from where. **Three bugs found by testing, all worth remembering.** First, the password reset reported success and silently changed nothing: under row-level security an UPDATE the policy disallows affects zero rows without raising anything, and the auth context widens only the SELECT policies. Fixed by passing the user's own id into the context so the ordinary "you may update your own row" rule applies — no policy widened — and the repository now asserts the row count instead of assuming. Second, the catch-all error handler swallowed one of Next's internal control-flow errors (a prerender bail-out from `cookies()`); `unstable_rethrow` now passes those back to the framework. Third, in my own test: the timing guard asserted an absolute duration (>10 ms), which passed locally at ~28 ms and failed on CI at 8 ms — a test of the hardware, not the code. Rewritten as a ratio against a real verification, and mutation-tested both ways. That rewrite also corrected a wrong explanation I had recorded: a *made-up but correctly shaped* argon2 hash costs full price (19.7 ms, same as a real one); only a *malformed* string short-circuits (0.0 ms). The earlier "33 ms against 42 ms" figure was unwarmed single-sample noise. 94 tests pass (74 + 20 new), typecheck, lint and build green. **Deliberately off:** `AUTH_MODE` defaults to `mock`, so the proxy enforces nothing until B7.1 switches the frontend over — otherwise the client preview would bounce every visitor to the login page |
| 2026-12-16 | **B1 built (6/6), verified against local Postgres.** 18 tables, 6 enum types, 10 check constraints, 32 foreign keys, 47 indexes, and row-level security on every facility-owned table. (Re-counted 2026-12-16 after B2: 19 tables and 49 indexes, the difference being `rate_limit_attempts` and its index from migration `0002`.) Three design decisions worth noting: primary keys are `text` so the seed can reuse the mock's ids and keep the contract suite (BD12) free; facility-owned tables carry a denormalised `facility_id` made drift-proof by a composite foreign key to `users(id, facility_id)`; and the application connects as a non-superuser (`DATABASE_URL`) while migrations and the seed use the owner (`MIGRATION_DATABASE_URL`), because Postgres exempts an owner from its own policies. RLS **fails closed**: a query with no request context returns nothing. Verified as the app role — cross-facility reads, writes and facility-switching all refused, content with answers undeletable, no DDL. The seed imports the mock's own `createSeed()`, so the two cannot drift. Still open: nothing in B1 for code, but none of it has run on Neon yet (B0.4 accounts) |
| 2026-12-16 | **CI fix.** First CI run failed: `tsc` cannot see Next's generated `LayoutProps`/`PageProps` types on a fresh checkout because `.next/types` is git-ignored. `typecheck` now runs `next typegen` first, which also fixes a fresh clone (PR #12) |
| 2026-12-16 | **B0 started and mostly done (5/8).** Server boundary created (`web/src/server/`, server-only + lint guard, dependency direction documented); typed environment with Zod schemas, `serverEnv()` / `dbEnv()`, `publicEnv`, `.env.example` and `npm run check:env`; local Docker Postgres 17 with a test database and a non-superuser app role, verified running; GitHub Actions CI running the same four checks as local development; environments designed in `docs/ENVIRONMENTS.md` and local setup in `docs/LOCAL_DEV.md`. The site origin and indexing switch became configuration (`SITE_BASE_URL` via `metadataBase`, `SITE_ALLOW_INDEXING`) — verified by building with each setting and reading the generated `robots.txt`, canonical tags and `sitemap.xml`. Dependencies added: `zod`, `server-only`, `tsx`, `@next/env`. `npm audit` cleared (2 transitive dev-dependency advisories, 1 critical) and now reports 0. All 74 tests, typecheck, lint and build green. **Open in B0:** B0.4 needs Neon and Vercel accounts, B0.6 needs GitHub settings, B0.8 needs the client's sign-off |
| 2026-11-30 | **Preview live** at `https://continuum.fillforge.cloud` (401 without password, Let's Encrypt cert, other VPS sites unaffected). Client-facing walkthrough written: `docs/CLIENT_PREVIEW_GUIDE.md` (roles, DEMO bar, every admin screen, step-by-step tasks, guided tour, what's simulated, feedback template). B0.8 closes once signed-in checks pass and the link is sent |
| 2026-11-30 | **Client domain received:** `thecontinuumstandard.com`, already serving the client's live site from Hostinger web hosting. The preview stays on `continuum.fillforge.cloud` so the live site is untouched. `SITE_BASE_URL` placeholder still to be updated once apex vs `www` is chosen |
| 2026-11-30 | **B0.8 started.** Client preview to run on the Hostinger VPS at `continuum.fillforge.cloud`: one Docker container joined to the existing Traefik (`n8n_default` network, `mytlschallenge` certs) with basic-auth and `noindex` middlewares. Deploy guide written (`docs/PREVIEW_DEPLOY.md`); user deploys by hand. Production hosting (BD6) unchanged |
| 2026-11-24 | **Plan approved.** Defaults BD1–BD9 and BD11–BD14 agreed as written; BD10 waits for client site review; B0.1 done. Approval record added (§2a) |
| 2026-11-24 | Plan drafted from scope §6/§8/§9/§13/§15/§16 and the frontend handover. Decisions BD1–BD14 proposed, **awaiting review** |
