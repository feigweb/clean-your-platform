# LLM 智能识别（BYOK）

目标：让模型只回答“规则拿不准的那一部分”，并且同一份内容永远不重复付费。

## 1. 数据流

```
content script          background service worker              你的端点
     │                            │                              │
     │ 批次 { key, text, flags }   │                              │
     ├───────────────────────────>│  1. 查本地缓存（hash）         │
     │                            │  2. 未命中 → 限速/预算检查     │
     │                            │  3. POST /chat/completions ──>│
     │                            │<── JSON results ──────────────│
     │<── { key: verdict } ───────│  4. 写缓存 + 作者记忆 + 用量   │
     │  折叠 / 放行                │                              │
```

Key 只在 background 里读取，页面上下文（content script）不持有、不接触 Key，也从不直接 `fetch` 外部端点。

## 2. 请求契约

- 端点：`baseUrl` 归一化后一定是 `.../chat/completions`。
  - `https://api.openai.com` → `https://api.openai.com/v1/chat/completions`
  - `https://api.openai.com/v1/` → `.../v1/chat/completions`
  - `http://127.0.0.1:11434/v1` → `.../v1/chat/completions`
  - 已经是 `.../chat/completions` 则原样使用
- 鉴权：`Authorization: Bearer <key>`；`*.openai.azure.com` 自动改用 `api-key`。
- 请求体：`messages[0]` 是固定的判定器 system prompt（版本 `p1`），`messages[1]` 是 `{"items":[...]}`。
- `response_format: {"type":"json_object"}` 默认开启；部分兼容网关不支持时在设置里关掉。
- `temperature: 0`，`max_tokens = min(1600, 80 + 90 × 条数)`。
- 参数回退：400 里提到 `max_tokens` 就改发 `max_completion_tokens`；提到 `temperature` 或 `response_format` 就去掉该参数重试（最多 2 次）。同一「端点 + 模型」会记住结论，后续请求直接跳过不兼容参数。

模型必须返回：

```json
{"results":[{"id":"<原样返回>","verdict":"block","category":"spam","confidence":0.82,"reason":"引流话术"}]}
```

约束：`verdict` 只能是 `block` / `allow`；`category` ∈ `ad spam scam bot nsfw abuse sexual politics ai none`；
`confidence < minConfidence`（默认 0.6）的 `block` 会被降级为放行。解析器兼容纯 JSON、带前后缀的 JSON、以及裸数组。

## 2.5 服务商预设与测速

`CYP.PROVIDERS`（`src/shared/defaults.js`）内置常见 OpenAI 兼容端点：OpenAI、DeepSeek、Kimi、智谱 GLM、通义千问、Gemini、Groq、OpenRouter、硅基流动、xAI、Mistral，以及本机的 Ollama / LM Studio。预设只负责填 `baseUrl` 与默认模型，Key 始终由用户自己填，三个字段都可改。

测速入口在设置页「模型识别 → 接入」：

- **测试并测速**：先发一次真实判定（确认模型能返回合法 JSON），再对当前模型跑 3 次最小请求，给出中位耗时、tok/s 与每轮明细。
- **对比本服务商的模型**：对预设里最多 4 个模型各跑 2 次，按中位耗时排序；失败的模型排在最后并带错误码，点「选用」直接写入模型名。

`CYP.llm.bench(cfg, models, rounds)` 的实现约定：

- 每次请求 `max_tokens: 24`，提示词只要求回 `ok`，串行执行，避免多个模型互相抢连接。
- `medianMs` 取中位数抗抖动，`bestMs` 与每轮明细一起返回；响应带 `usage.completion_tokens` 时计算 `tokensPerSec`，没有就显示 `—`。
- 从第二轮起复用连接，中位数不会被首次 TLS 握手拖死。
- 后台把最近一次结果写进 `llmBench`（`store.readBench()`），popup 的模型识别行显示 `· 0.8s`。
- 计费：单模型 3 次、四个模型 8 次最小请求；本机端点不产生费用。测速不会自动重复执行。

## 3. 提示词纪律

- 明确“证据不足给 allow 并给低置信度”，从源头降低误伤。
- `politics` 限定为“以阵营对骂/仇恨/煽动对立为核心目的”，客观提及不算。
- `abuse` 限定为人身与群体攻击，尖锐批评不算。
- 禁止复述原文、禁止说教——输出越短越省 token。

改提示词请同时改 `PROMPT_VERSION`，否则旧缓存会被错误复用。

## 3.5 视频软广检测

`llm.analyzeVideo(payload, cfg)` 是同一套端点上的第二种调用（详见 [SOFTAD.md](SOFTAD.md)）：

```json
{
  "title": "…", "uploader": "…", "duration": 612,
  "tags": ["…"], "description": "…",
  "chapters": [{"from": 0, "to": 60, "title": "开场"}],
  "transcript": "12s 本视频由某某赞助\n18s …",
  "transcriptMeta": {"used": 312, "total": 312, "truncated": false}
}
```

模型返回：

```json
{"hasAd": true, "summary": "开头有赞助口播",
 "segments": [{"start": 12, "end": 48, "type": "sponsor", "confidence": 0.9, "evidence": "本视频由X赞助"}]}
```

客户端会再加工：`start/end` 夹到 `[0, duration]`、丢掉 `end <= start` 的项、非法 `type` 归为 `other`、相邻 3 秒内的片段合并。置信度过滤发生在 UI 层（`softad.minConfidence`），不是模型层。

缓存键：`hash('video' | promptVersion | model | bvid | cid | mode)`，存在独立的 `videoCache`（上限 500 条）。

## 4. 缓存

- 键：`hash(PROMPT_VERSION | model | site | kind | compact(text))`。
  `compact()` 去掉标点、空白、大小写与零宽字符，所以转发/改标点会命中同一条。
- 值：`{ v: 'block'|'allow', cat, c: confidence, r: reason, t: 时间戳 }`。
- 上限 2 万条，超出时按时间戳淘汰最旧的 25%。
- 热点在后台 worker 的内存 Map 里，写盘按 2.5 秒防抖合并，避免每批都重写整个缓存对象。
- 内容脚本同一会话内还有一层内存 Map，滚动回来不重复发消息。

## 5. 成本控制

| 手段 | 行为 |
| --- | --- |
| 只处理模糊条目 | `llm.mode = ambiguous`（默认）时，只有分数落在模糊带或适配器标记可疑的条目会入队 |
| 可见性延迟 | `lazyVisibleOnly`：用 IntersectionObserver，滚动进视口（+250px 预取）才发送 |
| 批量合并 | `batchSize`（默认 12）+ `debounceMs`（默认 800）合并同一屏的条目 |
| 限速 | `requestsPerMinute`（默认 20），超限时在 worker 内部等待而非丢请求 |
| 每日预算 | `dailyTokenBudget`（默认 15 万 tokens），用尽当天退回纯规则模式并返回 `budget` 错误 |
| 作者记忆 | 同一作者 2 次模型屏蔽 → 转本地作者规则，后续零调用 |
| 脱敏 | `redactHandles`：`@xxx` → `@user`，URL → `[link]`，邮箱 → `[email]`；`author` 字段默认不发送 |

Token 估算用 `字符数 / 2.6`（中英混排的保守值），仅在响应没有 `usage` 时兜底。

## 6. 权限

扩展用 `optional_host_permissions: ["*://*/*"]`，安装时不申请任何接口域名。
点「授权接口域名」或「测试连接」时才对 `baseUrl` 的 origin 发起 `permissions.request`。
换端点后需要重新授权一次。

## 7. 排查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| popup 显示「LLM 已暂停：…」 | 返回 401/403 或配置缺失 | 检查 Key / 模型名；错误码会写进提示 |
| 「失败：auth …」 | 鉴权失败 | 换 Key；Azure 请用 `api-key` 端点 |
| 「失败：parse …」 | 网关没按 JSON 返回 | 关掉 jsonMode，换支持 JSON 输出的模型 |
| 一直「规则命中」不走模型 | 条目不在模糊带 | 把 `llm.mode` 改为 `all` 试跑，确认链路后再切回 |
| 费用偏高 | 页面信息流很长 | 打开 `lazyVisibleOnly`，调小 `batchSize`/`dailyTokenBudget` |
