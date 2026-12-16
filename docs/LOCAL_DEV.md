# Local development setup (Windows)

What you need to run Continuum-Standard on your own machine: Node, the app, and a local
PostgreSQL database in Docker (BACKEND_PLAN B0.7).

Staging and production run their own Postgres containers on the Hostinger VPS — see
[ENVIRONMENTS.md](ENVIRONMENTS.md). Nothing
here ever touches them.

---

## 1. Prerequisites

| Tool | Version used | Notes |
|---|---|---|
| Node.js | 22.17 (any 22.x) | `node -v` |
| npm | 10.9 | ships with Node |
| Docker Desktop | 29.8 | needs WSL 2; **must be running** before `npm run db:up` |

Docker Desktop does not start with Windows unless you turn that on. If a `db:*` command
says `failed to connect to the docker API at npipe:...`, Docker Desktop is not running —
start it from the Start menu and wait for the whale icon to stop animating.

## 2. First run

```powershell
cd web
npm install
Copy-Item .env.example .env.local
npm run db:up
npm run check:env
npm run dev
```

`.env.local` is git-ignored and already contains working local values — the Docker database
URL, `APP_ENV=local`, and the demo toolbar switched on. Nothing in it is secret.

The app runs at http://localhost:3000. Until B7 it still reads its data from the browser's
`localStorage`, not from Postgres: the database is in place ahead of the schema (B1).

## 3. The database

```powershell
npm run db:up      # start it in the background (detached)
npm run db:down    # stop it, keeping your data
npm run db:reset   # delete the volume and start clean — re-runs the init SQL
```

| | |
|---|---|
| Image | `postgres:17-alpine` — the same major version the deployed stacks run |
| Container | `continuum-db`, listening on `localhost:5432` |
| Databases | `continuum_dev` (development), `continuum_test` (automated tests) |
| Login | `continuum` / `continuum` — deliberately public; localhost only, synthetic data only |
| Data | Docker named volume `web_continuum-pgdata`, so it survives `db:down` |

### Two roles, on purpose

The init script also creates a **non-superuser** role, `continuum_app`. This matters for
row-level security (BD5): Postgres lets superusers, and a table's owner, bypass RLS
policies entirely unless the table is set to `FORCE ROW LEVEL SECURITY`. If the app
connected as the owner locally, every isolation policy would appear to work here and fail
in a way nobody noticed.

From B1.3 onward, migrations run as the owner (`continuum`) and the application connects as
`continuum_app`, locally and on the VPS alike, so the policies are exercised the same way
everywhere.

### Applying the schema

```powershell
npm run db:migrate   # create the tables, policies and grants
npm run db:seed      # the same synthetic data the mock backend uses
```

Full migration workflow, and how row-level security is wired:
[`web/src/server/db/README.md`](../web/src/server/db/README.md).

### Opening a psql prompt

```powershell
docker exec -it continuum-db psql -U continuum -d continuum_dev
```

### If port 5432 is already in use

Something else (an older Postgres service, or another project's container) has it. Either
stop that, or change **only the left-hand side** of the port mapping in
`web/docker-compose.dev.yml` and the port in `DATABASE_URL`:

```yaml
ports:
  - "5433:5432"
```

## 4. Checks to run before pushing

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

CI runs exactly these four on every pull request (B0.5), so a green local run means a green
pipeline.

The API itself is not covered by those four — CI has no Postgres yet (B8.1 adds one). To
exercise sign-in by hand, set `AUTH_MODE=api` in `.env.local`, start the dev server, and:

```powershell
curl -s -X POST http://localhost:3000/api/v1/auth/login -H "content-type: application/json" -d '{\"email\":\"dana@harborlight.test\",\"password\":\"Demo#2026\"}' -c cookies.txt
```

Every seeded account except the INVITED one uses `Demo#2026`.

## 5. Things that will catch you out

- **`src/server` is server-only.** Importing it from `src/components` or `src/lib` fails
  lint, and importing it from a client component fails the build. See
  [`web/src/server/README.md`](../web/src/server/README.md).
- **`process.env` is not read directly** anywhere in the app. Server values come from
  `serverEnv()` / `dbEnv()` in `src/server/env.ts`; browser values from
  `publicEnv` in `src/lib/publicEnv.ts`.
- **A new `NEXT_PUBLIC_*` variable is baked into the JavaScript bundle at build time.**
  Changing one needs a rebuild, and its value is public forever. Never put a secret there.
- **`.env.local` beats `.env`.** If a value seems to be ignored, check which file set it.
- **`LayoutProps` and `PageProps` are generated types.** Next.js writes them into
  `.next/types`, which is git-ignored, so a fresh clone cannot typecheck until they exist.
  `npm run typecheck` runs `next typegen` first for exactly this reason — don't "simplify"
  it back to plain `tsc --noEmit`, or CI breaks on a clean checkout while passing locally
  (where an old `.next` is lying around). `npm run typegen` generates them on their own.
- **Scripts that import `src/server` need `--conditions=react-server`.** Those modules carry
  an `import "server-only"` guard whose job is to throw outside a server runtime, and a plain
  `tsx` process is not one. `npm run db:seed` already passes it; a new script that touches
  `src/server` must too. Vitest handles it by aliasing `server-only` to a stub
  (`src/test/server-only.stub.ts`) — see `vitest.config.mts`.
- **`export const dynamic` is rejected by this project.** `next.config.ts` sets
  `cacheComponents: true`, which is incompatible with the route segment config. Reading
  `cookies()` already marks a route per-request, so it is not needed.
- **Don't swallow Next's errors in a `catch`.** `redirect()`, `notFound()` and request-time
  APIs such as `cookies()` all work by throwing. `src/server/http/errors.ts` calls
  `unstable_rethrow` first for this reason; a catch-all that skips it will log framework
  control flow as an application error and can break static generation.
- **`AUTH_MODE` is `mock` by default.** The screens still read from localStorage, so the
  proxy enforces nothing. Set `AUTH_MODE=api` in `.env.local` to exercise real sign-in and
  route protection — and set it back, or the mock preview will redirect you to `/login`.
