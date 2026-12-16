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
| `auth/` | Password hashing, token creation, the session cookie | nothing above it |
| `http/` | The route wrapper, error mapping, Zod validation, CSRF, response shaping | `services/`, `auth/` |

Dependencies point downward only: `http → services → repositories → db`, with `auth/` as a
leaf anything may use. A repository
never calls a service; `db/` never imports anything above it.

## Where the rules already live

The pure rule modules written during the frontend phase — `src/lib/content.ts`,
`src/lib/learning.ts`, `src/lib/auth/roles.ts`, `src/lib/auth/password.ts` — contain no
browser or React code and are imported by both sides. They stay where they are and are
used by `services/`, so the mock and the real API apply **identical** rules (BD12).

## Two rules worth stating outright

**A caller's facility comes from the session, never from the request.** `authedRoute` builds a
`RequestContext` from the session row and hands it to the handler; a `facilityId` in a body or
query string is input, not identity.

**Every query runs inside `withRequestContext`.** That is what sets `app.user_id`, `app.role`
and `app.facility_id` for the database's own policies. Outside it the policies see NULL and
return nothing — deliberately, so a forgotten context shows up as an empty screen rather than
as a cross-tenant leak. The single exception is `withAuthContext`, used only in
`repositories/auth.ts`, because signing in happens before a session exists.
