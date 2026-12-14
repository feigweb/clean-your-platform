# 参与开发

先谢谢愿意花时间。这个项目的目标是「可审计的本地净化」：规则能读、判定能解释、Key 不出本机。改动请围绕这三点。

## 先读哪几页

| 文档 | 什么时候读 |
| --- | --- |
| [README](README.md) | 安装、能力矩阵、已知限制 |
| [docs/RULES.md](docs/RULES.md) | 改词库、判定层级、站点适配器契约 |
| [docs/LLM.md](docs/LLM.md) | 改模型请求、缓存键、服务商预设、测速 |
| [docs/UI.md](docs/UI.md) | 改 popup / 设置页 / 占位条之前 |
| [docs/OPEN-SOURCE.md](docs/OPEN-SOURCE.md) | 第一次发版、改仓库设置 |

## 环境

- Node ≥ 20.11（只用于测试，扩展本身没有构建步骤）
- Python 3 + Pillow（只在重生成图标时需要：`npm run icons`）

```bash
npm ci          # 安装 linkedom（仅测试依赖）
npm test        # 87 项：逻辑 / DOM 适配器 / 引擎端到端 / manifest
npm run check   # 只跑 manifest、文件引用、加载顺序
npm run zip     # 产出 dist/clean-your-platform-<version>.zip
```

## 代码结构的三条纪律

1. **无构建步骤**。所有脚本是 IIFE，挂到 `globalThis.CYP`；manifest 按顺序声明，浏览器直接加载同一份代码。别引入 bundler、ES module 或 TS。
2. **单写者**。`settings` 只由 popup / options 写；`llmCache` / `learned` / `log` / `stats` / `llmBench` 只由 background 写。content script 只读设置，其余走消息。
3. **Key 只在 background**。任何会碰 `apiKey`、`fetch`、模型端点的代码都不许进 content script。manifest 测试会检查这一点。

## 加一个站点适配器

1. 在 `extension/src/sites/<id>.js` 里按 `CYP.pickSite` / `CYP.Engine.register` 的现有写法实现：`itemSelectors`、`extract(el)`、可选的 `skip(el)`。
2. 把文件加进 `extension/manifest.json` 的 `content_scripts[0].js`（顺序在 `common.js` 之后、`content.js` 之前）。
3. 在 `extension/src/shared/defaults.js` 的 `SITE_META` 与 `sites.<id>` 默认值里登记。
4. 在 `tests/dom.mjs` 里加一段真实结构的 HTML fixture，覆盖「正常内容不误伤 / 目标内容命中」两向。
5. `npm test`，再在真实页面点一遍 popup 的「重新扫描」。

选择器失效时插件只是不生效，不会删页面结构——宁可少拦，也别误伤。

## 加一个模型服务商

在 `extension/src/shared/defaults.js` 的 `CYP.PROVIDERS` 里追加一条：

```js
{
  id: 'example',
  label: '示例服务商',
  baseUrl: 'https://api.example.com/v1',
  models: ['model-small', 'model-large'],
  note: '一句话说明什么时候选它'
}
```

要求：

- `baseUrl` 是 OpenAI 兼容端点，`CYP.llm.endpoint()` 能归一化到 `/chat/completions`。
- 本地端点加 `local: true`，Key 可以留空。
- 模型名用官方当前文档里的 ID；预设只是默认值，用户仍可改。
- 顺手在 `tests/run.mjs` 的 preset 测试里保持「有 id / 有模型 / 能归一化」的约束。

测速与新模型的参数差异由 `CYP.llm.postChat()` 兜底（`max_completion_tokens`、去掉 `temperature` / `response_format`），不需要为单个模型写分支。

## 改界面

- 颜色、字号、圆角、间距只从 `extension/src/ui/ui.css` 的 token 取，别写魔法值。
- 不用渐变、发光、重投影、emoji 图标；状态用文字 + 一个苔绿点。
- 文案按 [docs/UI.md](docs/UI.md) 的四条：动作开头、一句话、不解释原理、不写「智能 / 赋能」。
- 改完把 `docs/shots/` 里对应截图更新掉（popup、设置页各一张，浅色即可）。

## 提交与 PR

- 一个 PR 做一件事：修选择器、加服务商、改界面分开提，diff 好读。
- 标题写「做了什么」，描述里写「为什么」和「怎么验证」，附 `npm test` 的尾行或截图。
- 提交前自查：
  - [ ] `npm test` 全绿
  - [ ] 没有把 `build/`、`dist/`、`node_modules/` 加进来
  - [ ] 没有真实 API Key、Cookie、带个人信息的页面截图
  - [ ] 新增开关 / 字段在 `defaults.js` 里有默认值，schema 测试能过
  - [ ] 用户可见的文案是中文，且符合上一条的文案原则

## 行为

参与即表示同意 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。安全问题按 [SECURITY.md](SECURITY.md) 走私密渠道。
