# OpsPilot

**Self-hosted ops employee for small teams.**  
Turn group chat into tasks, reminders, and a Friday weekly report — without asking your team to install another app.

[![CI](https://github.com/zhangrui1019/opspilot/actions/workflows/ci.yml/badge.svg)](https://github.com/zhangrui1019/opspilot/actions/workflows/ci.yml)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](package.json)

![OpsPilot dashboard](docs/screenshot.png)

## Why

Small teams don’t need another SaaS dashboard. They need fewer missed jobs, fewer “who’s doing this?” messages, and a weekly report they can paste into the group.

OpsPilot is built around three ideas:

1. **Chat is the UI.** Create and complete tasks from Telegram. No app for workers.
2. **Self-hosted by default.** Your data stays on your machine. One Docker command.
3. **Small on purpose.** Tasks, reminders, weekly report. Nothing else.

## What it does

- Create tasks from Telegram with `/task`
- See today + overdue with `/today`
- Complete tasks with `/done 12`
- Get a weekly summary with `/weekly`
- Web dashboard for the owner: overview, tasks, weekly report
- Optional AI: bring any OpenAI-compatible model later (roadmap)

## Quick start

Requires **Node.js 22.5+** (the app uses Node's built-in `node:sqlite`; no native build step).

```bash
git clone https://github.com/zhangrui1019/opspilot.git
cd opspilot
cp .env.example .env
docker compose up -d
```

Open [http://localhost:3000](http://localhost:3000). Demo data is enabled with `SEED_DEMO=true`.

### Local development

```bash
npm install
cp .env.example .env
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

The due field accepts `tomorrow 3pm`, `next Friday 10am`, `in 2 hours`, and `2026-12-10 15:00`.
The clock times in these examples use the server's local time. `next Friday` means the next
occurrence of Friday, one week later if today is Friday. Invalid dates use the default due time.

The bot uses long polling, so no public webhook is required.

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
