# External Brief: RSS / web sources → brief → push

> Status: MVP implemented (RSS + brief page + schedule + AI summary + Telegram push)
> 目标：监控用户配置的外部网站/RSS，按频率生成简报，并推送到消息渠道。

## 1. 范围

**v1 做外部信源简报，不做邮箱。**

- 信源：RSS / Atom + 网页监控（RSS 自动发现、无 feed 时页面变化检测）
- 频率：每个团队可配置
  - 每天一次（默认 08:30）
  - 每天两次（默认 08:30 / 18:30）
- 输出：网站「简报」页 + 推送消息
- 推送：Telegram 群/频道优先；企业微信/飞书后续
- 邮件聚合：放到后续版本，不和外部简报混在第一版

## 2. 用户配置

```text
简报设置
  频率：每天一次 / 每天两次
  时间：08:30（可改）
  时区：Asia/Shanghai
  语言：中文 / English
  每条简报最多：5 / 10 条
  关键词：可选，命中才推送
  推送渠道：Telegram / 网页 / 企业微信（后续）
```

```text
信源管理
  添加 RSS：名称 + URL + 分类 + 是否启用
  添加网页：URL + 选择器/自动发现 RSS（第二阶段）
  每个信源可单独设置关键词/排除词
```

## 3. 链路

```text
调度器（每 5 分钟检查）
        ↓
到点任务（08:30 / 18:30）
        ↓
读取启用的 sources
        ↓
抓取 RSS / 网页（带 ETag/Last-Modified、超时、大小限制）
        ↓
去重（GUID / URL hash）+ 关键词过滤
        ↓
Pi Agent（本地 Ollama / 云模型）
  ├─ 单条摘要
  ├─ 为什么重要
  └─ 建议动作
        ↓
生成 Brief（tenant_id）
        ↓
网站简报页 + Telegram 推送
```

## 4. 简报内容

```text
今日简报 · 2026-12-06 08:30

1. OpenAI 发布新模型
   来源：xxx.com · 2 小时前
   摘要：……
   为什么重要：……
   建议动作：……

2. 行业政策更新
   ……

[查看原文] [转任务] [复制到群]
```

要求：

- 每条必须有来源标题 + URL + 发布时间
- 摘要短，不全文转载
- 不确定内容标 `needs_review`
- 不编造事实
- 最多 10 条，按相关度排序

## 5. 数据模型（草案）

```text
brief_settings
  tenant_id, frequency(daily|twice), times, timezone,
  language, max_items, channels, keywords, updated_at

brief_sources
  id, tenant_id, type(rss|url), name, url, category,
  active, keywords, exclude_keywords, last_fetch_at, etag, last_modified

brief_items
  id, tenant_id, source_id, guid, title, url, published_at,
  summary, importance, action_hint, hash, fetched_at

briefs
  id, tenant_id, slot(daily_am|daily_pm), brief_date,
  content_json, generated_at, pushed_at, push_error
```

所有表带 `tenant_id`，与 tasks/files 相同的 RLS 策略。

## 6. 调度与幂等

- 调度器每 5 分钟查一次 `brief_settings` 是否到点
- 用 `(tenant_id, brief_date, slot)` 唯一约束防重复
- 推送成功写 `pushed_at`；失败记录 `push_error`，可重试
- 手动「立即生成」不受频率限制
- 时区统一存 IANA 时区，计算用 UTC
- v1 只支持单团队默认配置；多租户后按租户循环

## 7. 推送

### Telegram（v1）

- 复用 OpsPilot bot
- 用户配置 `chat_id` / 群 ID
- 消息格式：
  - 标题 + 日期
  - 3–5 条摘要
  - 每条带原文链接
  - “查看完整简报”链接（可选）
- 不自动 @所有人
- 失败重试 2 次，降级为网站内通知

### 企业微信 / 飞书（后续）

- Webhook 或机器人
- 同样只推简报，不推广告
- 每个团队可单独配置

## 8. 安全与合规

- **只抓用户配置的来源**，不做全网爬虫
- SSRF 防护：禁止内网 IP / localhost / file 协议
- 遵守 robots、站点条款；不绕过付费墙/登录
- 抓取超时、大小限制、限速；失败不阻塞其他源
- 网页内容是不可信输入，防提示词注入：
  - 只当数据
  - 不让网页内容触发工具调用
  - 不自动点击链接/执行脚本
- 摘要只引用短段，附原文链接，避免版权问题
- 推送频率最多每天两次，用户可随时关闭

## 9. 实施顺序

1. `brief_settings` / `brief_sources` / `briefs` 数据模型
2. 简报页 + 手动「立即生成」（先用示例 RSS）
3. RSS 抓取/解析/去重
4. 定时调度（daily/twice）
5. Pi + Ollama 生成摘要/建议
6. Telegram 推送
7. 网页监控（选择器/正文提取）
8. 企业微信/飞书

## 10. 需要确认

1. 测试 RSS 源：给 2–3 个真实 RSS URL
2. 推送渠道：先用 Telegram 群，还是先只做网站页？
3. 默认频率：每天一次 08:30，还是每天两次 08:30/18:30？
4. 关键词过滤：先不做，还是第一版就要？
5. 语言：中文、英文，还是跟随来源？
