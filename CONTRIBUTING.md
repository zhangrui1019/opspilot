# Contributing

Thanks for considering a contribution.

## Development setup

```bash
npm install
cp .env.example .env
npm run dev
```

- Web: http://localhost:3000
- API: http://localhost:3000/api/tasks
- Bot: set `TELEGRAM_BOT_TOKEN` to enable

## Checks

```bash
npm run typecheck
npm run build
npm test
```

## Coding standards

- TypeScript strict mode; no `any` unless there is a comment explaining why.
- Resolve tenant context from auth, never from request bodies.
- Use `withTenant()` for every query against tenant tables.
- Keep route handlers thin; SQL belongs in `src/repositories/`.
- Comments should explain **why** (security invariant, trade-off), not narrate syntax.
- Add a cross-tenant test when changing tenant-scoped behavior.

## Pull requests

1. Open an issue first for anything larger than a small fix.
2. Keep PRs focused; one change per PR.
3. Include a screenshot/GIF for UI changes.
4. Update README/docs when behavior changes.
5. Be kind in review.

## Good first issues

- Add a `/help` command
- Add a due-time parser for “tomorrow 3pm”
- Add task delete
- Add Slack connector
- Add a dark mode toggle
- Improve mobile layout

## Commit style

`feat: ...`, `fix: ...`, `docs: ...`, `chore: ...`
