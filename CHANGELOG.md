# 变更记录

格式按 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号按 SemVer。
`0.1.0` / `0.2.0` 是早期迭代，未单独留档；下面是当前版本。

## [未发布]

### 变更

- 扩展显示名改为「净流 Clean Feed — 信息流净化」，popup 与设置页副标题加长；商店文案、宣传图与截图同步更新。包名 `clean-your-platform` 与仓库地址保持不变。

### 修复

- 占位条改为「就地占位」：被折叠的条目本身就是占位容器，X 的绝对定位时间线、B站网格卡片与普通信息流都不会再让占位条浮在别的卡片上。
- B站内外两层视频卡只按最外层网格单元计一次，避免重复计数与双占位。
- 窄栏（B站三/四列、侧栏）里操作按钮自动换到下一行，不再横向溢出。
- 框架重渲染把占位条冲掉时，自动补回。
- 去掉「已净化 · 广告 / 推广」后面重复的原因文本。

## [0.3.0] — 2026-12-13

### 新增

- **13 家模型服务商预设**：OpenAI、DeepSeek、Kimi、智谱 GLM、通义千问、Gemini、Groq、OpenRouter、硅基流动、xAI、Mistral、Ollama、LM Studio。选一家自动填好接口地址与默认模型，Key 仍由用户自己填。
- **模型测速**：单模型 3 次取中位耗时并给 tok/s；「对比本服务商的模型」把预设模型各跑 2 次、按速度排序，可直接「选用」。最近一次结果写入 `llmBench`，popup 显示 `· 0.8s`。
- **真实快捷键**：`Alt+Shift+C` 打开设置、`Alt+Shift+R` 恢复本页，走 manifest `commands` + background。
- 开源工程文件：MIT LICENSE、CONTRIBUTING、SECURITY、CODE_OF_CONDUCT、CHANGELOG、GitHub CI 与 issue / PR 模板。

### 变更

- 开源版本只保留 Chrome / Edge（Manifest V3）路线：Safari 转换工程、脚本与文档不随仓库分发。
- 界面重做（`docs/UI.md`）：纸色底 + 墨色字 + 单一苔绿强调色；去掉渐变星标、靛紫主色、卡片投影和几何图标导航；工具图标改为纯色 filter 标。
- popup 首屏只保留站点、档位、三项统计与两个动作，逐条开关收进「本站规则」折叠区。
- 设置页导航改纯文字，按「站点 / 系统」分组；分组字段改为通栏色带。
- 文案去「智能」化：「智能识别」→「模型识别」、「AI 量产账号」→「量产账号」，说明句改短。
- 默认模型从 `gpt-4o-mini` 换成 `gpt-5.4-mini`；LLM 请求层按端点记住参数兼容性。

### 修复

- 侧栏与页脚显示 `v0.1.0` 而 manifest 是 `0.3.0`：统一版本常量。
- 关于页宣传的 `Alt+Shift+C / R` 实际不存在：现在真的注册并处理。
- 深色模式下原生 `select` / 输入框仍是浅色：补 `color-scheme`。
- popup「配置」只打开设置页、不定位模型识别：改为深链 `options.html#llm`。
- 开关缺 `aria-label`、档位缺 `aria-pressed`、按钮与导航缺 `focus-visible`：补齐。
- 新版模型拒绝 `temperature` / `max_tokens` / `response_format` 时请求直接失败：自动回退重试并记忆结论。
- 测速 / 缓存操作按钮排版松散：改为行内按钮，输出归到分组底部。

### 移除

- 未使用的 CSS（`.card`、`.chip`、`.kbd`、`.section-note`）与 schema 里的装饰性 `icon` 字段。
- 生成物 `build/`、`dist/` 不再入库，改用脚本重建。
