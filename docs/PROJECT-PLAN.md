# OpsPilot 项目计划（2026-12-06）

> 范围：OpsPilot 开源项目（AI 任务助手 + 外部信源简报）。
> 单师傅 SaaS 的维护另列在最后一节，不混入本计划。
> 目标：从当前 MVP 走到 **可公开使用、可自托管、可维护、可继续扩展** 的 v0.2/v0.3。

## 1. 项目目标

### 产品目标

> 开源的本地 AI 任务助手：在群里说一句话，帮你建任务、排今天、写周报；
> 通过 RSS/网站简报和推送，扩展到更多办公场景。

### 成功指标（90 天）

| 指标 | 目标 |
|---|---:|
| 周活跃自托管实例 | 30 |
| 试用安装 | 100 |
| GitHub stars | 300 |
| 外部贡献者 | 8 |
| 简报生成成功率 | >98% |
| AI 建议人工采纳率 | >40% |

## 2. 范围

### 做

- 任务核心：任务、今日、周报、Telegram
- 多租户：登录、团队、邀请、租户隔离
- 文件空间：按团队隔离的附件存储
- AI 底座：Pi + Ollama / OpenAI-compatible
- AI 动作：任务捕获、今日计划、周报复盘
- 外部简报：RSS/网站监控、频率配置、简报页、Telegram 推送
- 文档、测试、部署、运维、发布

### 不做（本阶段）

- 自动回复邮件、自动发消息
- 全量邮箱同步
- 全网爬虫/绕过付费墙
- 完整办公套件（文档/表格/IM）
- 在线支付/云托管计费
- 租户自定义 Pi 扩展市场

## 3. 工作流分解（WBS）

### A. 文档与设计

| ID | 任务 | 产出 |
|---|---|---|
| A1 | 产品定位与范围 | README、PROJECT-PLAN |
| A2 | 架构设计 | docs/ARCHITECTURE.md |
| A3 | 租户/RLS 设计 | docs/TENANCY.md |
| A4 | AI Worker/Pi 设计 | docs/AI.md |
| A5 | 简报设计 | docs/OFFICE-BRIEF.md |
| A6 | API 契约 | docs/API.md |
| A7 | 部署/运维设计 | docs/DEPLOYMENT.md、docs/OPERATIONS.md |

### B. 核心平台

| ID | 任务 | 依赖 | 验收 |
|---|---|---|---|
| B1 | PostgreSQL 16 测试环境 | — | 测试/预发使用 PG16 |
| B2 | 登录/注册 | A3 | 可注册、登录、退出 |
| B3 | 团队/邀请/成员 | B2 | 两团队数据隔离 |
| B4 | 文件空间 | B3 | 每团队目录/对象前缀，越权测试通过 |
| B5 | 审计日志 | B3 | 关键写操作可追溯 |

### C. AI 智能体底座

| ID | 任务 | 依赖 | 验收 |
|---|---|---|---|
| C1 | AI Worker 骨架 | A4 | Node 服务可启动，健康检查 |
| C2 | Pi RPC Client | C1 | 可 spawn Pi，超时/取消/异常可控 |
| C3 | Ollama provider | C2 | qwen3.5 本地调用成功 |
| C4 | MCP 工具网关 | C1 | tasks.list / reports.weekly 只读工具 |
| C5 | weekly.review | C3,C4 | 输出可读复盘，来源可追溯 |
| C6 | task.capture | C3,C4 | 生成任务草稿，人工确认后入库 |
| C7 | 降级/规则模式 | C5,C6 | 模型失败不影响主流程 |

### D. 外部简报

| ID | 任务 | 依赖 | 验收 |
|---|---|---|---|
| D1 | brief 数据模型 | A5 | settings/sources/items/briefs |
| D2 | 源管理 API/UI | D1 | 增删改查、启停 |
| D3 | 频率设置 | D2 | daily/twice、时区、时间 |
| D4 | RSS 抓取/解析/去重 | D2 | 手动生成成功 |
| D5 | 定时调度 | D3,D4 | 到点生成，幂等 |
| D6 | Pi 摘要 | C3,D5 | 结构化摘要/重要度/动作 |
| D7 | 简报页 | D5 | 历史、来源、转任务 |
| D8 | Telegram 推送 | D5 | 群消息格式、失败重试 |
| D9 | 网页监控 | D4 | RSS 发现/正文提取/SSRF 防护 |

### E. 前端

| ID | 任务 | 验收 |
|---|---|---|
| E1 | 登录/团队页 | 可用 |
| E2 | 设置页（AI/简报/推送） | 配置可保存 |
| E3 | 简报页 | 列表/详情/转任务 |
| E4 | AI 建议对话 | 草稿/确认/复制 |
| E5 | 移动端适配 | 390px 不溢出 |

### F. 测试与质量

| ID | 任务 | 验收 |
|---|---|---|
| F1 | 单元测试 | repository/service |
| F2 | API 集成测试 | CRUD/错误码/鉴权 |
| F3 | 跨租户测试 | A 不能读写 B |
| F4 | AI 安全测试 | 提示词注入不触发工具 |
| F5 | SSRF/抓取测试 | 内网/file 被拒绝 |
| F6 | 简报幂等测试 | 同一 slot 不重复 |
| F7 | Docker smoke | compose 一键启动 |
| F8 | 备份恢复演练 | 恢复后数据一致 |

### G. 文档

| 文档 | 内容 |
|---|---|
| README | 定位、截图、5 分钟启动 |
| docs/USAGE.md | 老板/成员/Telegram 使用 |
| docs/CONFIGURATION.md | 环境变量、模型、推送 |
| docs/API.md | 接口、鉴权、错误码 |
| docs/ARCHITECTURE.md | 分层、租户、RLS、AI Worker |
| docs/DEVELOPMENT.md | 本地开发、测试、调试 |
| docs/DEPLOYMENT.md | Docker/反代/TLS/升级 |
| docs/OPERATIONS.md | 备份、监控、日志、故障 |
| docs/TROUBLESHOOTING.md | 常见问题 |
| CONTRIBUTING / AGENTS | 贡献规范 |
| CHANGELOG | 版本记录 |
| SECURITY.md | 安全策略/漏洞报告 |

### H. 部署与运维

| ID | 任务 | 验收 |
|---|---|---|
| H1 | Docker Compose（app+PG） | 一键启动 |
| H2 | 反向代理 + TLS | HTTPS 可访问 |
| H3 | 环境分离 | dev/staging/prod |
| H4 | 备份/恢复 | pg_dump + 文件备份 |
| H5 | 监控/日志 | 健康检查、错误告警 |
| H6 | CI/CD | 测试、构建、镜像/发布 |
| H7 | 升级/回滚 | 版本化、回滚脚本 |

### I. 发布与社区

| ID | 任务 | 验收 |
|---|---|---|
| I1 | 30 秒演示 GIF | README/社媒可用 |
| I2 | Seed user 10 个 | 连续用 7 天 |
| I3 | Hacker News/Reddit/V2EX | 发布 |
| I4 | 中文内容（掘金/小红书/B站） | 3 条 |
| I5 | 反馈闭环 | issue/roadmap |

## 4. 里程碑（8–9 周）

| 周 | 里程碑 | 交付 |
|---|---|---|
| W1 | M0 基线 | 计划/文档/CI/PG16 测试环境 |
| W2–W3 | M1 多租户闭环 | 登录、团队、邀请、文件、RLS 测试 |
| W3–W4 | M2 AI 底座 | AI Worker、Pi + MCP、Ollama、weekly.review |
| W5–W6 | M3 外部简报 | RSS、调度、简报页、Telegram 推送 |
| W7 | M4 质量/文档 | 测试、部署、运维文档 |
| W8 | M5 发布候选 | Docker smoke、备份恢复、安全清单 |
| W9 | M6 社区发布 | 10 个 seed 用户 + 发布 |

> 可调整：如果优先社区影响力，M2/M3 可并行；但 M1 是公开使用前必须完成的。

## 5. 质量门禁

每个 PR/发布必须：

- `npm run typecheck`
- `npm test`
- `npm run build`
- CI 通过
- 新增租户行为有跨租户测试
- 新增外部抓取有 SSRF 测试
- 文档链接检查
- 无密钥/凭证入库
- Docker compose smoke（发布前）
- 备份恢复演练（发布前）

## 6. 测试矩阵

| 类型 | 覆盖 |
|---|---|
| 单元 | repository、调度计算、摘要解析、去重 |
| 集成 | API + Postgres + RLS |
| 安全 | 跨租户、SSRF、提示词注入、越权 |
| 端到端 | 注册→建任务→简报→推送 |
| 运维 | 启动、重启、备份、恢复、升级 |
| 兼容 | Node 20/22、PG14/16、Docker |

## 7. 部署架构

```text
Internet
  ↓ TLS
Caddy/Nginx
  ├─ /        OpsPilot web
  ├─ /api     Node app
  └─ /mcp     AI Worker（仅内网）
       ↓
  PostgreSQL 16
  AI Worker（Pi + Ollama）
  Telegram Bot
```

- 单机 Docker Compose 为默认自托管方式
- 生产建议独立 PG + 备份
- AI Worker 与主服务分开，限制 CPU/内存/网络
- Ollama 可本地，也可换 OpenAI-compatible
- 严禁把 Postgres/Pi 端口暴露公网

## 8. 风险与应对

| 风险 | 应对 |
|---|---|
| Pi 不是沙箱 | 容器/进程隔离，禁用 shell，MCP 白名单 |
| 本地模型质量 | 先只读建议，人工确认，规则兜底 |
| 提示词注入（网页/邮件） | 内容当数据，工具白名单，不自动执行 |
| RSS/网页合规 | 只抓用户配置源，短摘要+链接，遵守 robots/条款 |
| 调度重复推送 | 唯一约束 + pushed_at 幂等 |
| 范围膨胀 | 办公功能全部走 skill/connector，不进任务核心 |
| 测试服务器 PG10 | 升级 PG16，CI 固定 PG16 |
| 单兵维护 | 文档/测试/CI 优先，减少手工部署 |

## 9. 角色（可由 AI 团队承担）

| 角色 | 负责 |
|---|---|
| Lead | 范围/优先级/发布 |
| Dev | 核心/后端/AI Worker |
| QA | 测试矩阵/安全/发布验收 |
| Docs | 使用/开发/部署文档 |
| Ops | 服务器/备份/监控 |
| Growth | seed 用户/发布内容 |

## 10. 立即执行（本周）

1. 补 `docs/DEVELOPMENT.md`、`docs/API.md`、`docs/DEPLOYMENT.md`
2. 测试服务器 PostgreSQL 升级到 16（或新建 staging）
3. 搭 AI Worker + Pi RPC + `weekly.review`（本地 Ollama）
4. 建 `brief_settings/sources/briefs` 表 + 示例 RSS 手动生成
5. 确定 Telegram 推送群和 RSS 测试源

## 11. 关联项目：单师傅 SaaS

OpsPilot 之外，单师傅仍需独立维护：

- P0：域名备案/DNSPod 解封（当前域名不可用）
- P0：试用激活漏斗（注册→建单→周报）
- P1：老板 H5 客户模块体验
- P1：AI 运营能力（等 OpsPilot Pi 底座成熟后复用）
- 不把单师傅和 OpsPilot 合并；共享方法论，不共享代码库
