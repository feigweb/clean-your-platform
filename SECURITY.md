# 安全策略

## 支持范围

当前维护 `0.3.x`。更早的版本不再单独修，请先升级。

## 怎么报

**不要开公开 issue。** 在仓库的 **Security → Report a vulnerability** 里提交私密报告（GitHub Security Advisory），附：

- 影响版本与浏览器（Chrome / Edge）
- 复现步骤或最小 PoC
- 影响面：Key 泄漏、绕过过滤、页面脚本执行、权限提升，还是别的
- 你希望的披露时间（默认 90 天）

会在 3 个工作日内确认收到，修好后在 advisory 与 [CHANGELOG](CHANGELOG.md) 里致谢（除非你想匿名）。

## 这个扩展的信任边界

| 资产 | 位置 | 说明 |
| --- | --- | --- |
| 模型 API Key | `chrome.storage.local` | 只由 background 读取；content script 永远拿不到。**未额外加密**：能读浏览器 profile 的人就能读，这是浏览器扩展的通用限制。 |
| 页面内容 | 本地 | 默认不出网。开启模型识别后，只有判定为「模糊」的文本会发往用户自己填的端点。 |
| 缓存 / 统计 / 日志 | `storage.local` | 本机，可一键清空；日志最多 300 条。 |
| 主机权限 | 按需申请 | 内置站点在 manifest 里声明；任意站点与模型端点用 `optional_host_permissions` 在用户点击时申请。 |

## 重点关注的漏洞类型

- content script 或页面上下文能读到 Key（例如把配置塞进 DOM、postMessage 没校验来源）。
- 模型返回内容被当成 HTML 注入设置页或占位条（当前一律 `textContent`）。
- `baseUrl` / 服务商预设导致向非预期主机发请求，或权限申请范围过大。
- 缓存键碰撞导致把 A 内容的判定套到 B 上。
- 占位条按钮的事件冒泡影响宿主页面（当前 `stopPropagation` + 命名空间隔离）。
- manifest 权限、`web_accessible_resources` 暴露面扩大。

## 不在范围内

- 平台改版导致选择器失效（属于功能问题，开普通 issue）。
- 过滤误伤、词库争议（开普通 issue，附原文与判定档位）。
- 第三方模型端点的可用性、计费与数据政策。
- 用户自己把 Key 贴进截图、issue 或聊天记录。
