# Architecture

OpsPilot is intentionally small: one Node process, one PostgreSQL database,
no frontend build step. The goal is that a new contributor can understand the
whole request path in one sitting.

## Request path

```text
Browser / Telegram
        │
        ▼
src/server.ts or src/bot.ts        transport / validation
        │
        ▼
src/repositories/tasks.ts          tenant-scoped data access
        │
        ▼
src/db/pool.ts                     Pool + withTenant() + RLS context
        │
        ▼
src/db/schema.ts                   schema / default tenant / demo seed
        │
        ▼
PostgreSQL (tasks, files, tenants)
```

## Layers

| Layer | Path | Rule |
|---|---|---|
| Config | `src/config.ts` | All `process.env` parsing lives here |
| Domain | `src/domain/` | Pure types, no database imports |
| DB infrastructure | `src/db/` | Pool, RLS context, schema |
| Repository | `src/repositories/` | SQL + tenant scoping |
| Transport | `src/server.ts`, `src/bot.ts` | HTTP/chat parsing and responses |
| Tests | `src/*.test.ts` | Real Postgres, real RLS |

## Tenant invariant

**Every business query must be tenant-scoped.**

- `tenant_id` is never read from request bodies or query strings.
- The current web build uses `DEFAULT_TENANT_ID` until auth lands.
- `withTenant(tenantId, fn)` starts a transaction, sets
  `app.tenant_id`, runs the callback, and commits.
- PostgreSQL RLS on `tasks` and `files` is the second line of defense.
- A raw `pool.query()` outside `withTenant()` must never touch tenant tables.

When adding auth, the only thing that changes is how `tenantId` is resolved:
JWT/session → middleware → same repository APIs.

## Database

Shared PostgreSQL cluster; all business tables carry `tenant_id`.

- `tenants` — control table
- `tasks` — tenant_id, status, due_at, assignee
- `files` — tenant_id, storage_key (file bytes live outside Postgres)

Schema lives in `src/db/schema.ts` and is currently idempotent
(`CREATE TABLE IF NOT EXISTS`). As the schema grows, move it to versioned
migrations rather than adding more conditionals.

## Adding a feature

1. Add/extend domain types in `src/domain/`.
2. Add SQL in the repository with `tenant_id` predicates.
3. Route: validate input, resolve tenant, call repository, return data.
4. Test: at least one happy path and one cross-tenant isolation case.
5. Comment **why** the code exists, not what the syntax already says.

## Comments

Prefer short comments that explain intent, security invariants, or trade-offs:

```ts
// set_config(..., true) is transaction-local so pooled connections cannot
// leak one tenant's RLS context into the next request.
```

Avoid comments that repeat the code (`// increment counter`).

## Tests

```bash
docker compose up -d postgres
npm test
```

The test suite connects as the non-superuser `opspilot_app` role; a superuser
would bypass RLS and make isolation tests meaningless.
