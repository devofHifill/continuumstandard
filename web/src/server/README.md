# `src/server` — server-only code

Nothing in this folder may ever reach the browser. It holds the database connection,
queries, business rules and HTTP handlers for the Phase 1 backend (BACKEND_PLAN.md).

## The boundary

Two guards keep this folder off the client:

1. **`import "server-only"`** at the top of every module here. If a client component
   imports it (directly or through a chain), the **build fails** with a clear error.
   This is the guard that actually cannot be bypassed.
2. **An ESLint rule** (`web/eslint.config.mjs`) that forbids `@/server/*` imports from
   `src/components/**` and `src/lib/**` — the two places client code lives. This catches
   the mistake in the editor, before the build does.

Allowed to import from here: route handlers (`src/app/**/route.ts`), `proxy.ts`, server
components, and other modules inside `src/server`.

## Layout

| Folder | Holds | Knows about |
|---|---|---|
| `db/` | Drizzle schema, migrations, the connection pool | Postgres only |
| `repositories/` | Typed queries. **Every function takes the caller's scope** (role + facility) and filters by it — no repository is ever called without one (BD5) | `db/` |
| `services/` | Business rules and orchestration. Throws domain errors, never HTTP ones | `repositories/` |
| `http/` | Request context, error mapping, Zod validation, response shaping | `services/` |

Dependencies point downward only: `http → services → repositories → db`. A repository
never calls a service; `db/` never imports anything above it.

## Where the rules already live

The pure rule modules written during the frontend phase — `src/lib/content.ts`,
`src/lib/learning.ts`, `src/lib/auth/roles.ts`, `src/lib/auth/password.ts` — contain no
browser or React code and are imported by both sides. They stay where they are and are
used by `services/`, so the mock and the real API apply **identical** rules (BD12).
