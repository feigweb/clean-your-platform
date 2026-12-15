# 隐私政策 · Privacy Policy

生效日期：2026-12-14 · 适用版本：0.3.x

Clean Your Platform 是一个在本地运行的浏览器扩展。**开发者不收集、不上传、不出售任何用户数据**，也没有账号体系与遥测。

## 1. 扩展在本机保存什么

| 数据 | 用途 | 位置 |
| --- | --- | --- |
| 设置（开关、档位、名单、模型配置） | 记住你的选择 | `storage.local` |
| 判定缓存（文本哈希与结论） | 避免重复请求模型 | `storage.local` |
| 统计（拦截数、缓存条目、Token 用量） | 在弹窗与设置页展示 | `storage.local` |
| 拦截日志（最近 300 条） | 排查误伤 | `storage.local` |
| 最近一次模型测速结果 | 在弹窗显示延迟 | `storage.local` |

这些数据只存在你的浏览器里。设置页提供清空缓存、清空日志、恢复默认；卸载扩展会删除全部本地数据。

## 2. 网络请求

- **默认零请求**：内置规则集完全本地运行，不联网。
- **可选的模型识别（BYOK）**：只有你主动开启并填写端点后，扩展才会把「规则拿不准」的文本发往**你自己配置的** OpenAI 兼容端点。请求由扩展后台发出，开发者不经过、也看不到这些请求。
  - 发送前可开启脱敏：`@用户名`、链接、邮箱替换为占位符。
  - 单条文本有长度上限，命中缓存的内容不会重复发送。
  - 该端点的运营方可能按其自身隐私政策处理数据，请自行确认。
- **API Key**：只保存在本机 `storage.local`，不会同步、不会上传；浏览器扩展的存储未额外加密，能读取本机浏览器配置的人可以读到它。
- **主机权限**：内置站点在安装时声明；「任意站点」与模型端点在你点击授权时才会申请。

## 3. 我们不做什么

- 不收集浏览历史、账号信息、设备标识或使用统计。
- 不向开发者或第三方发送遥测、崩溃报告或广告标识。
- 不出售、不出租、不交换用户数据。
- 不调用平台接口、不修改账号数据、不代替你操作。

## 4. 权限说明

| 权限 | 为什么需要 |
| --- | --- |
| `storage` | 保存设置、缓存、统计与日志 |
| `scripting` | 在你授权的站点注入通用净化脚本 |
| `activeTab` | 点击扩展图标时读取当前标签页，显示本页状态 |
| `tabs` | 读取当前标签页地址以选择站点适配器、向页面发消息 |
| 站点访问权限 | 在 X / B站 / 小红书 / Discord / Reddit / YouTube / TikTok 上运行 |
| 可选站点权限 | 「任意站点」模式与你配置的模型端点，按需申请 |
| `commands` | 提供 `Alt+Shift+C` / `Alt+Shift+R` 快捷键 |

## 5. 联系与变更

问题与数据请求请开 GitHub issue：<https://github.com/feigweb/clean-your-platform/issues>。
安全漏洞请走私密渠道，见 [SECURITY.md](SECURITY.md)。政策有实质变更时会更新本文件与版本号。

---

**English summary** — The developer collects no data and runs no telemetry. Settings, caches, counters and logs stay in `storage.local` and can be cleared in the options page. The optional BYOK model feature sends only ambiguous text to the endpoint you configure, directly from your browser; the developer never sees it. Your API key stays local and is not encrypted beyond browser storage. No data is sold or shared by the developer.
