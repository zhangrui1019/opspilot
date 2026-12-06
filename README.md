# OpsPilot

**Open-source AI task assistant for small teams.**  
Chat-first, local-first, self-hosted. Turn a message into a task, a day plan, or a weekly review — with Ollama or any model you trust.

> AI is in early preview. The task core is stable; the Pi + Ollama agent layer is being integrated now.

[![CI](https://github.com/zhangrui1019/opspilot/actions/workflows/ci.yml/badge.svg)](https://github.com/zhangrui1019/opspilot/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](package.json)

![OpsPilot dashboard](docs/screenshot.png)

## Why

Small teams don’t need another SaaS dashboard. They need fewer missed jobs, fewer “who’s doing this?” messages, and a weekly report they can paste into the group.

OpsPilot is built around three ideas:

1. **Chat is the UI.** Create and complete tasks from Telegram. No app for workers.
2. **Local-first AI.** Run the assistant with Ollama on your own machine; cloud models are optional.
3. **Human in the loop.** The assistant drafts tasks, plans, and reviews; you confirm before anything is sent.

## What it does

- Create tasks from Telegram with `/task`
- See today + overdue with `/today`
- Complete tasks with `/done 12`
- Get a weekly summary with `/weekly`
- Web dashboard for the owner: overview, tasks, weekly report
- Briefs: RSS + web-page sources, daily/twice-daily schedule, manual generate
- AI assistant (early preview): Pi as the agent runtime, Ollama for local inference
- Quick capture: one sentence → editable task draft → human confirmation

## Where it is going

The task core is the wedge. The assistant will grow into a small **office
assistant**, not another bloated suite:

- meeting notes → action items
- RSS / web sources → scheduled brief
- push briefs to Telegram
- calendar / email / Slack / WeCom connectors
- files and knowledge search
- customer follow-up and quote drafts

Everything stays local-first, and every write action is confirmed by a human.

## Quick start

Requires **Node.js 20+** and **PostgreSQL 14+**.

```bash
git clone https://github.com/zhangrui1019/opspilot.git
cd opspilot
cp .env.example .env
docker compose up -d
```

Open [http://localhost:3000](http://localhost:3000). Demo data is enabled with `SEED_DEMO=true`.

### Sign in

Auth is cookie-based (HttpOnly, SameSite=Lax). Registering creates a team and
makes you its owner; the sidebar can create/switch teams.

With `SEED_DEMO=true`, a local demo owner is available:

```text
demo@opspilot.local / demo1234
```

Set `SEED_DEMO=false` in production. Team owners can create a one-time invite
link from the sidebar; email delivery is not implemented yet, so copy the link.
Owners can also open `/team.html` to view members, remove members, revoke
pending invites, and transfer ownership. Password reset and email delivery are
not implemented.

### Local development

```bash
npm install
cp .env.example .env
docker compose up -d postgres
npm run dev
```

- API: `http://localhost:3000/api/tasks`
- Bot: set `TELEGRAM_BOT_TOKEN` in `.env` and restart

### Telegram bot

1. Create a bot with [@BotFather](https://t.me/BotFather)
2. Put the token in `.env` as `TELEGRAM_BOT_TOKEN`
3. Restart the server
4. Add the bot to a group and try:

```text
/task Deep clean — Alex — tomorrow 3pm
/today
/weekly
/done 12
```

The bot uses long polling, so no public webhook is required.

### Local AI with Ollama (early preview)

The agent layer is being built on [Pi](https://pi.dev/) with an Ollama provider:

```bash
ollama pull qwen3.5
```

Planned `.env`:

```env
AI_ENABLED=true
AI_LANGUAGE=en
PI_BIN=pi
PI_MODEL=ollama/qwen3.5:latest
AI_TIMEOUT_MS=90000
OLLAMA_BASE_URL=http://localhost:11434/v1
OLLAMA_MODEL=qwen3.5:latest
```

Local smoke test already passed with Pi 1.8.0 + `qwen3.5:latest`.
The dashboard has an AI weekly-review card behind `AI_ENABLED=true`.
On Windows, set `PI_CLI_JS` to Pi's `dist/bundle/cli.js` path; see
[docs/AI.md](docs/AI.md).

Run the optional AI Worker separately:

```bash
AI_ENABLED=true AI_WORKER_PORT=3900 npm run worker
AI_ENABLED=true AI_WORKER_URL=http://127.0.0.1:3900 npm run dev
```

Or use the Docker worker profile (Ollama on the host):

```bash
AI_ENABLED=true AI_WORKER_URL=http://ai-worker:3900 \
  docker compose --profile ai up -d --build
```

### Briefs

Open `/briefs.html` to add RSS/Atom or web-page sources, set a daily or twice-daily
schedule, and generate a brief. Set `BRIEF_SCHEDULER_ENABLED=true` to let the
server generate at the configured times. The scheduler is idempotent per
`(date, slot)`.

Web-page sources try RSS autodiscovery first; without a feed they create one
item when the page content changes.

Optional AI summaries use the same `AI_WORKER_URL`; Telegram delivery needs:

```env
BRIEF_PUSH_ENABLED=true
TELEGRAM_CHAT_ID=...
```

Use the “Push to Telegram” button for a manual send.

## API

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | Health check |
| GET | `/api/tasks` | List tasks + summary |
| POST | `/api/tasks` | Create a task |
| POST | `/api/tasks/:id/complete` | Complete a task |
| GET | `/api/summary` | Current summary |

Example:

```bash
curl -X POST http://localhost:3000/api/tasks \
  -H 'Content-Type: application/json' \
  -d '{"title":"Deep clean — Wang’s apartment","assignee":"Alex"}'
```

## Security (v0.1)

This is an MVP. There is **no authentication** on the web dashboard or API yet.
Run it on a trusted LAN, behind a VPN, or put it behind an authenticated reverse proxy.
Do not expose it directly to the public internet.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the request flow, tenant
invariant (shared PostgreSQL + `tenant_id` + RLS), and how to add a feature.

See [docs/PROJECT-PLAN.md](docs/PROJECT-PLAN.md) for the full project plan:
documentation, development, testing, usage/development docs, deployment, and release.

## Roadmap

- [x] Web dashboard + task list
- [x] Telegram bot: `/task`, `/today`, `/done`, `/weekly`
- [x] Weekly summary + copy
- [ ] Slack connector
- [ ] WeCom (企业微信) connector
- [ ] Optional natural-language task parsing via OpenAI-compatible models
- [ ] Simple auth / team invite
- [ ] Reminder scheduler

See [docs/ROADMAP.md](docs/ROADMAP.md) for details.

## Contributing

Issues and PRs are welcome. Start with a `good first issue`, or open a discussion with your use case.

- [CONTRIBUTING.md](CONTRIBUTING.md)
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

## License

Apache-2.0. See [LICENSE](LICENSE).
