# AI assistant: Pi + Ollama

OpsPilot is an **open-source, local-first AI task assistant**.
The task core is stable; the AI layer is being added on top of [Pi](https://pi.dev/).

## Why Pi

Pi is a minimal, open-source agent harness:

- RPC and TypeScript SDK modes for embedding in a worker
- extensions, skills, prompt templates
- model-agnostic: OpenAI-compatible providers, including Ollama
- no built-in sandbox — security must be provided by the host

We use Pi as a **separate agent runtime**, not as a dependency inside the
OpsPilot web process.

## Architecture

```text
Web dashboard / Telegram
        │
        ▼
OpsPilot API (task core)
        │  internal HTTP + tenant token
        ▼
AI Worker (Node)
  ├─ task queue
  ├─ tenant context
  └─ Pi RPC client
        │
        ▼
Pi runtime (one process per job)
  ├─ skills: daily-plan / weekly-review / followup
  ├─ MCP tools: tasks.list, reports.weekly, tasks.create_draft
  └─ model: Ollama (local) or OpenAI-compatible
```

Rules:

- Pi never gets database credentials.
- Pi never gets a shell, the filesystem, or arbitrary network tools in production.
- Pi only sees MCP tools exposed by the worker, scoped to one tenant.
- Any write is a draft; the owner confirms before it is saved/sent.
- Failed/timeout AI calls fall back to deterministic commands.

## Local model

Tested locally:

- Pi 1.8.0
- Ollama 0.40.17
- `qwen3.5:latest`

`pi -p --model ollama/qwen3.5:latest "Reply with exactly: OK"` returned `OK`.

Pi `models.json` for Ollama:

```json
{
  "providers": {
    "ollama": {
      "baseUrl": "http://localhost:11434/v1",
      "api": "openai-completions",
      "apiKey": "ollama",
      "models": [{ "id": "qwen3.5:latest" }]
    }
  }
}
```

## Planned AI actions

| Action | Input | Output |
|---|---|---|
| `task.capture` | “tomorrow 3pm remind Alex to install the AC” | task draft + confirmation |
| `day.plan` | open tasks / due dates | suggested order + risks |
| `weekly.review` | weekly summary + overdue | Chinese/English narrative |
| `followup.draft` | customer + last service | talking points |
| `quote.draft` | service + amount | quote copy |

## What not to do

- No autonomous task deletion/completion without confirmation.
- No external messages sent by the agent.
- No tenant access to Pi extensions.
- Do not call Pi from a browser.

## Milestones

1. Local Pi RPC smoke test (done)
2. One-shot Pi provider + `POST /api/ai/weekly-review` (done, v0)
3. Extract provider into AI Worker + MCP tools
4. `task.capture` in the dashboard (done, v0)
5. Telegram `/ask` with confirmation buttons
6. Optional cloud model providers

## Running the v0 preview

```env
AI_ENABLED=true
AI_LANGUAGE=zh
PI_MODEL=ollama/qwen3.5:latest
PI_CLI_JS=.../node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js
```

The endpoint is deliberately disabled by default and has no auth yet; do not
enable it on a public instance until auth and quotas land.

## AI Worker + MCP (v0.2)

The AI provider is now also available as a separate worker:

```bash
# terminal 1
AI_ENABLED=true \
PI_MODEL=ollama/qwen3.5:latest \
AI_WORKER_PORT=3900 \
npm run worker

# terminal 2 (web process)
AI_ENABLED=true \
AI_WORKER_URL=http://127.0.0.1:3900 \
npm run dev
```

The worker:

- listens on `127.0.0.1:3900` by default
- optionally requires `AI_WORKER_TOKEN`
- creates a temporary Pi workspace with `.pi/mcp.json`
- starts `dist/mcp/server.js` as a stdio MCP server per job
- passes only the tenant id via environment, never via a tool argument
- disables Pi's built-in tools (`--no-builtin-tools`)
- bounds concurrency and queue depth (`AI_WORKER_CONCURRENCY`, `AI_WORKER_QUEUE_MAX`)

MCP tools:

| Tool | Access |
|---|---|
| `tasks_list` | read-only |
| `reports_weekly` | read-only |
| `tasks_create_draft` | draft only, no DB write |
| `tenant_info` | read-only |

Local verification: the worker called the MCP tools and produced a 440-char
Chinese weekly review from the demo data.

### Docker profile

The worker has its own image (`Dockerfile.worker`) so the web image stays
small. It expects Ollama on the host:

```bash
ollama serve
ollama pull qwen3.5

AI_ENABLED=true \
AI_WORKER_URL=http://ai-worker:3900 \
docker compose --profile ai up -d --build
```

The worker reaches Ollama via `host.docker.internal:11434`; the Compose file
maps `host-gateway` for Linux.

### Task capture

`POST /api/ai/task-capture` turns one message into a draft:

```json
{
  "text": "tomorrow 3pm remind Alex to clean the office"
}
```

The worker returns `title / assignee / dueAt / confidence`; the dashboard
shows editable fields and only calls `POST /api/tasks` after the user confirms.
No task is written by the AI call.

### Brief summaries

`POST /brief-summary` on the worker takes up to 10 feed items and returns
`why` + `action` for each. The web process calls it after `generateBrief`;
failure is non-fatal and keeps the raw RSS brief.

Only the first 5 items are sent to the model to keep latency bounded; items
6–10 keep their RSS summaries.

## Office roadmap

The assistant stays small and composable. New office capabilities should arrive
as **skills or connectors**, not as a rewrite of the task core:

| Phase | Capability | Form |
|---|---|---|
| 1 | task capture, daily plan, weekly review | core AI actions |
| 2 | meeting notes → action items | skill + file input |
| 3 | calendar / email / Slack / WeCom | connector |
| 4 | customer follow-up, quote drafts | skill + CRM/quote tools |
| 5 | files / knowledge search | MCP tool |

Guardrail: OpsPilot is an **assistant over existing tools**, not a replacement
for Notion/Feishu/Jobber. Every external write is confirmed by a human.

## Email and web brief

See [OFFICE-BRIEF.md](OFFICE-BRIEF.md). The first version is deliberately
source-monitoring only:

- RSS / web sources configured by the user
- daily or twice-daily schedule, per team
- website brief page + Telegram push
- source content is untrusted data (prompt-injection aware)
