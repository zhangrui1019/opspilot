# Roadmap

## v0.1 — the wedge (now)

- [x] Web dashboard: tasks, overview, weekly summary
- [x] PostgreSQL persistence with tenant_id + RLS
- [x] Telegram bot: `/task`, `/today`, `/done`, `/weekly`
- [x] Docker Compose
- [ ] Screenshot + demo GIF in README

## v0.2 — make it useful for real teams

- [ ] Simple auth / admin token
- [ ] Team members list
- [ ] Reminder scheduler (morning digest, overdue nudge)
- [ ] Task delete / edit from web
- [ ] Slack connector
- [ ] Better natural-language task parsing

## v0.3 — AI, optional

- [ ] Pi agent runtime (RPC / one-shot print mode)
- [ ] Ollama local model provider
- [ ] Natural-language task capture (draft + confirm)
- [ ] Daily plan
- [ ] Weekly narrative from tasks
- [ ] OpenAI-compatible provider

## v0.4 — China-friendly connectors

- [ ] WeCom (企业微信) group robot
- [ ] DingTalk / Feishu webhook

## v0.5 — office assistant

- [ ] Meeting notes → action items
- [ ] Read-only IMAP email → daily brief
- [ ] RSS / web sources → brief highlights
- [ ] Calendar / email / file search
- [ ] Customer follow-up and quote drafts
- [ ] Skills / MCP connector catalog
- [ ] Chinese UI

## Non-goals

- Full CRM / ERP
- Payroll / invoicing
- Per-seat SaaS
- Personal WeChat automation (ban risk)
