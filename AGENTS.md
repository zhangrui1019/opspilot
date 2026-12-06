# Agent & contributor rules

These rules apply to both humans and coding agents working on OpsPilot.

## Before changing code

1. Read `docs/ARCHITECTURE.md`.
2. Run the app/tests once to establish a baseline.
3. Keep changes in one logical scope; do not mix refactors with features.

## Hard rules

- **Never** read `tenant_id` from a request body/query. Resolve it from auth context.
- **Never** query `tasks` or `files` with a raw pool connection. Use `withTenant()`.
- **Never** remove RLS or connect the app as a PostgreSQL superuser.
- Keep HTTP handlers thin: validation → repository → response.
- Put SQL in repositories, not route handlers.
- New behavior needs a test; tenant changes need a cross-tenant test.
- Comments explain **why**, not **what**.
- No secrets in the repo; use `.env.example`.

## Checks

```bash
npm run typecheck
npm test
npm run build
```

## Commit style

`feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`

Small commits are preferred. If a change touches database behavior, include the
migration/schema note in the commit body.
