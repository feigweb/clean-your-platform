# 净流 Clean Feed · 信息流净化

> 跑在浏览器里的信息流净化扩展：本地分层规则先判，广告 / Bot / 卖课 / 引战 / NSFW 各自可关；规则拿不准的条目，才交给你自己带 Key 的模型。

**EN** — Clean Feed (净流) — a BYOK feed cleaner for X, Bilibili, Reddit, YouTube, TikTok and any site: a local layered rule engine first, an optional model pass for ambiguous items. No build step, no telemetry, MIT.

[English](README.en.md) · [GitHub](https://github.com/feigweb/clean-your-platform) · Chrome / Edge（Manifest V3）· Node ≥ 20.11（仅测试用）

每个能力都是独立开关：广告、Bot、垃圾引流、诈骗、NSFW、辱骂、淫秽、键盘政治、AI 量产账号。
识别分两层——**内置分层规则集**（默认启用，零成本）与**可选的 BYOK 模型识别**（只处理规则拿不准的条目，带缓存与自适应）。

<img src="docs/shots/popup.png" width="300" alt="popup" align="right" />

<img src="docs/shots/options-x.png" width="640" alt="per-site settings" />

<img src="docs/shots/options-xhs.png" width="640" alt="小红书设置" />

## 能力矩阵

| 平台 | 广告/推广 | 卖课引流 | 极端言论 | Bot/垃圾 | 标记账号 | NSFW | 辱骂/淫秽 | 键盘政治 | AI 量产账号 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **X / Twitter** | 时间线 "Promoted"、赞助位 | 词库 | 词库 | handle/命名特征 + 词库 + LLM | 模仿 / 评论 / 粉丝 / 自动化（可选类型） | 平台敏感内容提示 + 文本与媒体线索 | 词库 + LLM | 词库 + LLM | — |
| **Bilibili** | 卡片广告标、广告位 | 稿件与评论区 | 词库 | 评论区机器人 / AI 刷评 | — | — | 评论区辱骂、淫秽 | 评论区引战 | 名单 + 署名/标题特征 + 低质特征 |
| **小红书** | 赞助标、带货卡 | 训练营 / 陪跑 / 资料包 | 性别对立 / 地域黑 / 仇恨 | 词库 | — | — | 辱骂 / 淫秽 | 词库 | — |
| **Discord** | 频道内推广 | 词库 | 词库 | Bot 标签、APP 消息 | — | — | 词库 | 可选 | — |
| **Reddit** | `shreddit-ad-post`、promoted 标签 | 词库 | 词库 | AutoModerator、`*bot`、flair=Bot | 自动化账号 | 帖子 `nsfw` 属性/标签 | 词库 | 词库 + LLM | — |
| **YouTube** | 信息流/Shorts 广告位 | 词库 | 词库 | 词库 | — | — | 词库 | 标题/频道的键政话术 | — |
| **TikTok** | `ad-label`、Sponsored | 词库 | 词库 | 词库 | — | — | 词库 | 文案的键政话术 | — |
| **任意站点** | 可选 | 可选 | 可选 | 可选 | — | — | 可选 | 可选 | — |

所有开关都在 popup 里一键切换，完整参数在设置页（`设置 → 对应平台`）。

每个平台还有一个**判定档位（小 / 中 / 大）**：小只认确凿词，中加语境词，大再加弱信号并压低阈值。档位只影响词库评分，广告/Bot/标记账号这类平台硬标记不受影响。

## 安装

### Chrome / Edge（开发者模式）

1. 打开 `chrome://extensions`，启用右上角「开发者模式」。
2. 「加载已解压的扩展程序」，选择本仓库的 `extension/` 目录。
3. 打开 x.com / bilibili.com 等站点，点工具栏图标即可看到本页拦截数与开关。

打包分发：`npm run zip` → `dist/clean-your-platform-<version>.zip`。

### Edge

代码与包和 Chrome 完全一致。上架材料（文案、截图、权限说明、审核备注）见 [docs/EDGE.md](docs/EDGE.md)；目前尚未提交到 Edge Add-ons。

## B站软广检测（播放页）

播放页右上角会浮一个「检测广告」小按钮（可在设置里关掉）。点一下才会发请求：

1. 读取当前视频的 `aid/cid/标题/简介/标签/时长`，再尝试取**章节**与**字幕**（AI 字幕需要登录且视频有字幕）。
2. 有字幕就把字幕按时间压成片段交给模型；没有字幕就退化成「标题 + 简介 + 章节」判断，并在面板里说明。
3. 模型返回 `{hasAd, summary, segments:[{start,end,type,confidence,evidence}]}`，按置信度过滤后在面板里列出，附带一条时间轴色带。
4. 点任意时间段会直接跳到对应位置播放。

```
片段 0:12–0:48  口播赞助  90%  本视频由某某咖啡赞助
片段 3:48–4:22  产品植入  74%  链接在评论区，报暗号减30
片段 8:06–8:55  卖课引流  83%  训练营名额有限，加助教领资料
```

同一视频的结果会缓存（按 bvid+cid+模型），再点不会重复计费。实现细节见 [docs/SOFTAD.md](docs/SOFTAD.md)。

## 判定流程

```
DOM 变化 ─→ 适配器抽取记录 ─→ ① 名单层 ─→ ② 平台标记层 ─→ ③ 分层词库评分 ─→ ④ LLM（可选）
                                   ↓            ↓                  ↓                ↓
                                命中即折叠   命中即折叠      分数 ≥ 阈值即折叠   置信度达标才折叠
                                   └────────────┴────── 占位条（可“显示 / 屏蔽作者”）──────┘
```

1. **名单层**：作者黑名单（含自学习到的作者）直接屏蔽；作者白名单、白名单词直接放行。
2. **平台标记层**：平台自己给出的确定性信号——广告标记、Bot 标签、账号标记、敏感内容提示、帖子 `nsfw` 属性。
3. **分层词库评分**：词条分三档，档位越高越确凿。同一档出现两次的权重低于两个不同档位，避免单个词刷分。分数低于阈值但落在「模糊带」的条目会交给 LLM。
4. **LLM**：只对模糊带（或你选择的全部条目）调用，带哈希缓存、作者记忆与每日预算。

**灵敏度**（默认 55）直接换算成阈值 `100 - sensitivity`。想更干净就往右拉，误伤多就向左。

**政治内容层级**：1 = 只处理仇恨/灭绝类极端表达；2 = 阵营对骂与键政话术（默认）；3 = 连泛政治词汇一起算。层级之外的词不会参与评分，只记为 `suppressed`。

## LLM（BYOK）

- 兼容任何 OpenAI Chat Completions 端点：填 `https://api.openai.com/v1`、本地网关或中转都行。
- 内置 13 家常见服务商预设（OpenAI、DeepSeek、Kimi、智谱 GLM、通义千问、Gemini、Groq、OpenRouter、硅基流动、xAI、Mistral、Ollama、LM Studio）：选一家就填好地址与默认模型，Key 仍自己填。
- 自带测速：单模型跑 3 次取中位耗时并给 tok/s；「对比本服务商的模型」把预设模型各跑 2 次、按速度排序，点「选用」直接换。最近一次结果会显示在 popup 上。
- Key 只存 `chrome.storage.local`，请求由**后台 Service Worker** 发出，页面上下文永远拿不到 Key。
- 成本控制四件套：① 仅模糊条目送模型 ② 相同文本走缓存（跨站复用）③ 同一作者两次被模型屏蔽后转为本地规则 ④ 每日 Token 预算用尽自动退回纯规则模式。
- 发送前可开启脱敏：`@用户名`、链接、邮箱替换为占位符。
- 接口域名需要授权：点「授权接口域名」或「测试并测速」，浏览器会弹权限框。

细节（提示词契约、缓存键、预算公式、视频检测）见 [docs/LLM.md](docs/LLM.md) 与 [docs/SOFTAD.md](docs/SOFTAD.md)。

<img src="docs/shots/softad.png" width="360" alt="软广检测面板" />

## 误伤怎么办

折叠后的占位条上有两个按钮：

- **显示**：恢复该条内容，同时把它记为一次负面反馈——同一词条累计 3 次后自动从评分中淡出，该分类的整体权重也会轻微下调。
- **屏蔽作者**：立即屏蔽当前页该作者的全部内容，并写入作者黑名单。

popup 里「恢复本页」可一次性展开本页所有被折叠内容。

## 界面

弹窗只回答三件事：这一页是什么站点、拦了多少、要不要动手。逐条开关收在「本站规则」里，
点开才展开——首屏不该是一堵开关墙。

- **判定档位**：小 / 中 / 大三格，选中即生效。
- **统计**：本页 / 今日 / 累计，等宽数字，列宽不跳。
- **快捷键**：`Alt+Shift+C` 打开设置，`Alt+Shift+R` 恢复本页（manifest `commands` 注册）。
- 设置页按「站点 / 系统」两组排，纯文字导航，不再给每个平台配一个几何符号。

颜色、字号、组件规格与文案原则都写在 [docs/UI.md](docs/UI.md)；改界面前先读那一页。

## 目录结构

```
extension/                 # 唯一真源（Chrome 直接加载这个目录）
├── manifest.json
├── assets/               # 图标（tools/make-icons.py 生成）
├── css/base.css          # 占位条与隐藏原语
└── src/
    ├── background.js     # 唯一的网络出口：LLM、缓存、学习、日志、角标
    ├── content.js        # 入口：选适配器、启动引擎、响应 popup RPC
    ├── shared/           # ns / util / defaults / lexicon / rules / store / engine / llm
    ├── sites/            # common + x / bilibili(+softad+bilibili-page) / discord / reddit /
│                     # youtube / tiktok / xiaohongshu / generic
    └── ui/               # popup + 设置页（由 defaults.js 的 schema 驱动渲染）
tests/                     # 89 项检查：逻辑 / DOM 适配器 / 引擎端到端 / manifest 校验
tools/                     # 图标生成、打包
docs/                      # 规则表、LLM 契约、界面规范、开源检查表
docs/EDGE.md               # Edge Add-ons 上架步骤
store/                     # Edge 商店文案、截图与素材
.github/                   # CI、issue 模板、PR 模板
```

无构建步骤：所有脚本用 IIFE 挂到 `globalThis.CYP`，manifest 里按顺序声明，浏览器直接加载。

## 开发

需要 Node ≥ 20.11（测试用），Python 3 + Pillow（重生成图标）。

```bash
npm ci               # 只装 linkedom（测试用）
npm test             # 逻辑测试 + DOM 适配器测试
npm run check        # manifest/文件引用/加载顺序校验
npm run icons        # 重新生成图标
npm run zip          # 产出 dist/*.zip
```

改选择器时先跑 `npm test`：`tests/dom.mjs` 覆盖每个平台的抽取→判定链路，`tests/engine.mjs` 跑真实引擎（扫描→折叠→占位条→恢复），选择器写错会直接失败。

## 已知限制

- **选择器会漂移**。平台的 A/B 实验、类名混淆（Discord、TikTok）随时可能让某条选择器失效；失效时插件只是“不生效”，不会误删页面结构。
- **YouTube 播放器内插播广告不做处理**，只清理信息流/推荐位广告，避免影响播放协商。
- **Discord 消息是虚拟列表**，被折叠的行滚出视口后会被框架回收，重新滚回来时会重新判定（有会话级缓存）。
- **原文会被发送给模型**（仅在你开启 LLM 时，且仅模糊条目）。不想外发就保持 LLM 关闭，纯本地规则集不需要任何网络。
- 插件只改本地渲染结果：不调用平台接口、不修改账号数据、不代你操作。

## 隐私

- 默认零网络请求：内置规则集完全本地运行。
- 开启 LLM 后，只有被判为“模糊”的文本会发往**你自己配置的**端点；可开脱敏。
- 不收集遥测。所有统计（拦截数、缓存条目、Token 用量）都在本机 `storage.local`。
- 设置可导出/导入 JSON，便于备份与迁移。

完整隐私政策见 [PRIVACY.md](PRIVACY.md)。

## 参与

- 开发环境、测试要求、怎么加一个站点适配器或模型服务商：[CONTRIBUTING.md](CONTRIBUTING.md)
- 安全问题怎么报（先走私密渠道，别开公开 issue）：[SECURITY.md](SECURITY.md)
- 版本变更：[CHANGELOG.md](CHANGELOG.md)
- 仓库发布前的检查表：[docs/OPEN-SOURCE.md](docs/OPEN-SOURCE.md)

## 致谢

- B站评论区的人格刷评指纹参考了 [ybyz2/bilibili-dafeiyu-blocker](https://github.com/ybyz2/bilibili-dafeiyu-blocker) 的判定思路（三档强度、简繁通吃、真 @ 判定、置顶豁免），改写成适配本扩展规则层的形式。
- 测试里的 DOM 解析用 [linkedom](https://github.com/WebReflection/linkedom)（MIT，仅开发依赖）。
- 图标与界面草图都在本仓库内生成，没有引入第三方字体或图标库。

## 许可

[MIT](LICENSE)。与 X、Bilibili、Discord、Reddit、YouTube、TikTok、小红书均无隶属关系；扩展只改本地渲染，不调用平台接口、不修改账号数据。
