# 上架 Microsoft Edge Add-ons

Edge 与 Chrome 共用 MV3 扩展格式，当前 `extension/` 可以直接打包提交，不需要改代码。上架本身是 Partner Center 的手工流程，需要你的 Microsoft 账号与开发者注册。

## 1. 兼容性检查

| 项 | 状态 |
| --- | --- |
| Manifest V3 | ✅ |
| 包格式 | ✅ Edge 接受与 Chrome 相同的 ZIP（`manifest.json` 在根目录） |
| `update_url` | ✅ 没有（Edge 自己托管更新） |
| `key` | ✅ 没有固定 key |
| 图标 | ✅ 16 / 32 / 48 / 128 |
| `optional_host_permissions` | ✅ Edge 116+ 支持，按需申请 |
| `scripting.registerContentScripts` | ✅ Edge 116+ 支持 |
| `commands` 快捷键 | ✅ 支持 |
| 远程代码 / `eval` | ✅ 无 |
| 权限 | `storage`、`scripting`、`activeTab`、`tabs` + 8 个站点匹配 + 可选全站 |

`minimum_chrome_version: 116` 是 Chrome 的字段，Edge 会忽略它；不影响安装。Edge 版本本身按 Chromium 116+ 的能力实现，所需 API 均可用。

## 2. 账号与前置

1. 用 Microsoft 账号登录 <https://partner.microsoft.com/dashboard/microsoftedge/overview>。
2. 首次进入按提示注册 Edge 扩展开发者（免费），接受 Microsoft Edge Add-ons Developer Agreement。
3. 完成发布者资料（显示名称、联系邮箱）。个人开发者即可，不需要公司主体。

## 3. 打包

```bash
npm run zip
# → dist/clean-your-platform-0.3.0.zip
```

ZIP 根目录必须是 `manifest.json`、`assets/`、`css/`、`src/`，不能多包一层文件夹。`tools/package.sh` 已经这样打。

首次提交版本随意；**后续更新必须严格大于商店里的版本号**，否则上传会被拒绝。发版前同步改这三处：

- `extension/manifest.json` 的 `version`
- `package.json` 的 `version`
- `extension/src/shared/ns.js` 的 `CYP.VERSION`

## 4. 提交流程

1. Partner Center → **Create new extension**。
2. 上传 ZIP，等待包校验通过（会检查 manifest、图标、权限）。
3. **Store listing**：按 [store/listing.zh-CN.md](../store/listing.zh-CN.md) 填名称、简短描述、详细描述、分类、搜索词、网站、支持链接。
4. **Assets**：上传 Logo 300×300、小促销图块 440×280、截图（1280×800，最多 6 张）。大促销图块 1400×560 可选。
5. **Privacy**：
   - 单一用途说明（listing 文档里有现成句子）。
   - 逐条权限说明（`storage` / `scripting` / `activeTab` / `tabs` / 站点权限 / 可选权限 / `commands`）。
   - 数据使用披露：网站内容、个人通信、认证信息（Key 本机），不出售、不用于广告。
   - 隐私政策 URL：`https://github.com/feigweb/clean-your-platform/blob/main/PRIVACY.md`（提交前先把这个文件推到 `main`）。
6. **Remote code**：选择「否」，说明所有代码随包分发。
7. 审核备注：把 listing 文档里的「审核备注」整段贴进去。
8. 提交，等待认证。通常 1–7 个工作日；被拒会给出具体条款，改完重新提交即可。

## 5. 常见拒绝原因与规避

| 原因 | 规避 |
| --- | --- |
| 简短描述与 manifest 不一致 | 用 `extension/manifest.json` 的 `description`，不要另写 |
| 隐私政策 URL 打不开 / 与数据披露不一致 | 先 push `PRIVACY.md`，再逐项对照表单 |
| 权限说明太笼统 | 用 listing 文档里的逐条说明，写清「为什么需要」与「什么时候申请」 |
| 远程代码 | 本包没有；不要为了热更新引入远程脚本 |
| 截图尺寸不对 | 只交 1280×800 或 640×480；当前素材都是 1280×800 |
| 单一用途不清 | 用 listing 文档里的那句话 |
| 更新版本号没涨 | 三处版本同步递增 |

## 6. 更新与回滚

1. 改代码、跑 `npm test`（89 项）。
2. 三处版本号一起加。
3. `npm run zip`。
4. Partner Center → 该扩展 → **Update** → 上传新 ZIP → 提交。
5. Edge 审核期间旧版本继续在线；审核通过后自动替换。回滚只能重新提交更高版本号的旧代码。

## 7. 商店页面之外的准备

- **支持渠道**：GitHub Issues 已开；审核员与用户都能看到。
- **隐私政策**：根目录 [PRIVACY.md](../PRIVACY.md)，中英双语摘要。
- **截图**：`store/assets/`，由 `python3 tools/make-store-assets.py` 重新生成。
- **演示页**：`store/src/feed-demo.html` 用于截图 2，不是扩展的一部分。

## 8. 当前状态

- 包：`dist/clean-your-platform-0.3.0.zip`（40 个文件，约 100 KB）
- 文案：`store/listing.zh-CN.md`
- 素材：`store/assets/` 7 张，尺寸已核对
- 隐私政策：`PRIVACY.md` 已写好，**需要先 commit + push 才能作为商店 URL 使用**
- 账号：需要你自己的 Microsoft 账号在 Partner Center 完成注册与提交
