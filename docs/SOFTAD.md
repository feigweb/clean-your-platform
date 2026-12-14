# 软广检测（B站播放页）

目标：在播放页一键让模型找出视频里的商业推广片段，并给出**大概时间段**。

## 1. 交互

1. 播放页 `<video>` 右上角浮一个「检测广告」按钮（`sites.bilibili.softad.enabled` 控制显隐）。
2. 点击 → 面板展开，显示进度文案；同一 `bvid` 的检测结果会缓存，重复点击不再计费。
3. 结果：结论一句话 + 时间轴色带 + 片段列表（时间 / 类型 / 置信度 / 证据原文）。
4. 点片段或色带 → `video.currentTime = start` 并尝试播放。
5. 面板固定在视频右上角；播放器全屏时按钮会移入全屏元素，退出全屏再移回 `body`。

`autoRun` 打开后，进入视频页 1.5 秒自动跑一次（默认关闭：每个视频是一次模型调用）。未启用 LLM 时即使 `autoRun` 打开也跳过，只保留手动按钮。

## 2. 数据从哪来

```
content script (隔离世界)        page (主世界, bilibili-page.js)         B站接口
        │                                  │                              │
        │ ① cyp:page:inject                │                              │
        ├────────────► background ─────────┼─ scripting.executeScript ────►│
        │                                  │  files: bilibili-page.js     │
        │ ② postMessage {__cyp:'video:req'}│                              │
        ├─────────────────────────────────►│  __INITIAL_STATE__           │
        │                                  │  /x/web-interface/view ─────►│
        │                                  │  /x/player/v2 ──────────────►│
        │                                  │  subtitle_url JSON ─────────►│
        │ ③ postMessage {__cyp:'video:res'}│                              │
        │◄─────────────────────────────────┤                              │
        │ ④ cyp:video:analyze（文本）       │                              │
        ├────────────► background ──────────┼──── 你的模型端点 ───────────►│
```

- 必须在**主世界**执行：内容脚本在隔离世界读不到 `window.__INITIAL_STATE__`，也带不上页面 Cookie。
- 注入方式优先 `chrome.scripting.executeScript({ world: 'MAIN' })`（不受页面 CSP 限制）；
  失败时退回 `<script src=chrome.runtime.getURL(...)>`，需要 `web_accessible_resources`。
  若浏览器不支持 `world: 'MAIN'`，会走退回路径。
- 取不到的接口不会报错，只会降级：`warnings` 里依次可能是 `view-api`、`player-api`、`no-subtitle`。

## 3. 证据层级

| 层级 | 来源 | 能否给出时间段 | 说明 |
| --- | --- | --- | --- |
| 1 | 字幕（`aisubtitle` JSON） | ✅ 精确到秒 | AI 字幕需登录，且 UP 主/平台已生成 |
| 2 | 章节（`view_points`） | ✅ 按章节边界 | 「广告」「赞助」这类章节标题是强信号 |
| 3 | 简介里的时间戳 | ✅ 用户写的章节 | 由模型从 `description` 里解析 |
| 4 | 标题 / 标签 / 简介 | ❌ | 只能给整体结论，面板会写明「仅标题/简介」 |

**为什么不做抽帧看图**：B 站的视频流来自独立 CDN，`<video>` 未设置 `crossorigin`，画到 canvas 上会被判定为污染帧，`toDataURL()` 直接抛 `SecurityError`；`fetch(video.src)` 取帧又会撞上 Range/CORS 限制。所以这条路在当前实现里被明确放弃，而不是留一个会失败的开关。

## 4. 成本

- 字幕按 15 分钟 ≈ 12k 字符计，`maxChars`（默认 12000）控制单次上限，超出部分截断并在面板标注「字幕已截断」。
- 结果按 `bvid + cid + 模型` 缓存在 `storage.local` 的 `videoCache`（上限 500 条，LRU 淘汰），命中即 0 调用。
- 与文本分类共用同一份每日 Token 预算与每分钟限速。

## 5. 调参

| 设置 | 默认 | 作用 |
| --- | --- | --- |
| `softad.enabled` | 开 | 是否在播放页显示按钮 |
| `softad.autoRun` | 关 | 进页面自动检测（需要 LLM 已启用） |
| `softad.minConfidence` | 0.55 | 片段列表与色带的最低置信度 |
| `softad.showMarkers` | 开 | 时间轴色带（关掉只留列表） |
| `softad.maxChars` | 12000 | 单次发送的字幕字符上限 |

## 6. 排错

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 点按钮后一直「正在读取视频信息…」 | 主世界脚本注入失败 / CSP | 看控制台是否有 `cyp:page:inject` 失败；不支持 world 的浏览器会走 script 标签退回路径 |
| 面板写「没有可用字幕」 | 视频无 AI 字幕或未登录 | 属正常降级，结论基于标题/简介/章节 |
| 「检测失败：auth …」 | 模型 Key 无效 | 设置页测试连接 |
| 同一个视频重复点击仍请求 | `cid` 变化（切换 P）或换了模型 | 缓存键含 cid 与模型名，属预期 |
| 全屏后按钮消失 | 全屏元素限制 | 已在 `fullscreenchange` 时迁移，仍异常就退出全屏再点 |
