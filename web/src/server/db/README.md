# The database

PostgreSQL 17 with Drizzle ORM (BD2, BD3). Local setup: [docs/LOCAL_DEV.md](../../../../docs/LOCAL_DEV.md).
Which database each environment uses: [docs/ENVIRONMENTS.md](../../../../docs/ENVIRONMENTS.md).

## Two connections, on purpose

| Variable | Connects as | Used by | May it bypass RLS? |
|---|---|---|---|
| `DATABASE_URL` | `continuum_app` — owns nothing | the running app | **No** |
| `MIGRATION_DATABASE_URL` | the schema owner | `drizzle-kit`, `db:seed` | Yes |

Postgres exempts a table's owner from its own row-level security policies. That exemption is
what lets a migration and the seed write every facility's rows at once — and it is exactly
why the application must never hold an owner connection. Develop against the owner and every
isolation policy would appear to pass locally while protecting nothing in production.

## Migration workflow

Migrations are files in `web/drizzle/`, committed to git, applied in order, never edited once
they have run anywhere. **Production is never changed by hand** (scope §15).

```powershell
# 1. change the schema in src/server/db/schema/*.ts
npm run db:generate      # writes the next drizzle/NNNN_*.sql — read it before going on
npm run db:migrate       # applies anything outstanding to MIGRATION_DATABASE_URL
npm run db:seed          # synthetic data (refuses to run when APP_ENV=production)
```

`npm run db:reset` throws the local container's volume away and starts clean; follow it with
`db:migrate` and `db:seed`.

Two kinds of migration live here:

- **Generated** — `drizzle-kit generate` diffs the TypeScript schema against the recorded
  snapshot in `drizzle/meta/`. Always read the SQL it produces; a rename it cannot recognise
  comes out as a drop and an add, which on a real table means losing the column's data.
- **Hand-written** — `drizzle-kit generate --custom --name <what>` makes an empty file for
  SQL that Drizzle does not model. `0001_row_level_security.sql` is one of these.

Statements inside a migration are separated by `--> statement-breakpoint`, which matters for
anything dollar-quoted, such as a `CREATE FUNCTION` body.

### What drizzle-kit does not know about

Row-level security — the policies, the helper functions and the grants — lives entirely in
`0001_row_level_security.sql`, not in the TypeScript schema. drizzle-kit therefore has no
record of it and will neither drop nor recreate it, which is what we want.

The cost is that **a new facility-owned table gets no policy automatically**. When you add
one, write a second migration that enables RLS and adds its policy, and extend the
authorisation-matrix test (B8.2). The grants themselves are covered: `ALTER DEFAULT
PRIVILEGES` in `0001` gives `continuum_app` row access to any table added later — so a new
table is readable but, until you say otherwise, ungoverned. That asymmetry is the one trap
in this setup.

## How a request tells the database who is asking

One pooled connection serves many requests, so the caller cannot be the database user.
Each request opens a transaction and sets three local settings, which the policies read:

```sql
SET LOCAL app.user_id     = 'usr-h-l1';
SET LOCAL app.role        = 'LEARNER';
SET LOCAL app.facility_id = 'fac-harbor';
```

`SET LOCAL` ends with the transaction, so nothing leaks into the next request that borrows
the connection. With nothing set, every policy compares against NULL and **no rows come
back** — forgetting the context is a visible bug, never a silent leak.

`app.auth_context` is the single deliberate exception: signing in must read `users` before a
session exists. Only the authentication code sets it. Grep for `auth_context` to audit every
use.

## Schema layout

| File | Tables | Facility-owned |
|---|---|---|
| `schema/accounts.ts` | facilities, users, sessions, auth_tokens | users |
| `schema/content.ts` | modules, videos, checkpoints + options, assessments, questions + answer options | no — platform-wide |
| `schema/learning.ts` | assignments, progress, checkpoint responses, attempts + answers | all of them |
| `schema/platform.ts` | leads, activity_events | no |

Imports run one way: `learning → accounts, content`.

### Two decisions worth knowing

**Primary keys are `text`, not `uuid`.** The seed inserts the same ids the mock backend uses
(`fac-harbor`, `mod-intake`), so the 74 tests written against the mock become the contract
suite for the real API without being rewritten (BD12) — and `psql` output is readable. Ids
created at runtime are a prefix plus 128 random bits (`ids.ts`).

**Facility-owned tables carry a denormalised `facility_id`**, so a policy can check one
column instead of joining to `users` on every row. It cannot drift, because each of those
tables also declares a composite foreign key `(user_id, facility_id) → users(id, facility_id)`.
Postgres refuses a row whose facility disagrees with its user's. Verified: inserting progress
for a Harbor learner while claiming Pinecrest is rejected.

## What the database does not enforce

- **The answer key.** Whether a learner may see `answer_options.is_correct` depends on
  whether they have passed, and the server's own scoring needs it regardless, so no policy
  can express it. It stays an API rule (handover §3, B4.6).
- **"Learners see only their own records."** That is authorisation, not tenancy; RLS narrows
  to the facility and the repository layer narrows to the person.
- **Passwords.** `users.password_hash` is null in the seed until argon2id arrives in B2.1.
