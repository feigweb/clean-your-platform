# Edge Add-ons 上架文案（zh-CN）

提交入口：<https://partner.microsoft.com/dashboard/microsoftedge/overview>

## 基本信息

| 字段 | 内容 |
| --- | --- |
| 名称 | Clean Your Platform — 内容净化 |
| 简短描述 | 清理 X、B站、小红书、Reddit、YouTube、TikTok 信息流里的广告、机器人、卖课与引战内容。内置分层规则，可选自带 Key 的模型识别。 |
| 分类 | 生产力（Productivity） |
| 语言 | 中文（简体） |
| 价格 | 免费 |
| 网站 | https://github.com/feigweb/clean-your-platform |
| 支持 | https://github.com/feigweb/clean-your-platform/issues |
| 隐私政策 | https://github.com/feigweb/clean-your-platform/blob/main/PRIVACY.md |

简短描述必须与 `extension/manifest.json` 的 `description` 完全一致（Edge 从包内读取，不能单独改）。

## 详细描述

```
Clean Your Platform 把信息流里不想看的内容折起来，而不是删掉：广告、引流、卖课、机器人、辱骂、引战、NSFW。

· 本地规则先判
分层词库 + 平台标记，默认零网络请求，不收集任何数据。

· 三档强度
小 / 中 / 大，误伤与漏过自己调；广告、Bot、标记账号这类平台硬标记不受档位影响。

· 折叠可恢复
每条被折叠的内容留一行占位条，点「显示」立刻还原，也可以顺手屏蔽作者。

· 每站独立开关
X、B站、小红书、Discord、Reddit、YouTube、TikTok 各自配置；任意站点可授权启用通用规则。

· 模型识别可选
规则拿不准的条目才发给你自己配置的模型端点。内置 13 家服务商预设，支持测速与模型对比；Key 只存本机。

· 无遥测
统计、缓存、日志都在本地，设置页一键清空。

适合想少看广告与引战、又不想把整条信息流交给算法的人。
```

## 搜索词（最多 7 个）

```
广告拦截, 内容过滤, 信息流, 去广告, B站, 小红书, 屏蔽机器人
```

## 单一用途说明

> 在一个信息流页面里，按用户配置的规则识别并折叠广告、引流、机器人、辱骂、引战、NSFW 等内容，并把折叠结果以可恢复的占位条呈现。

## 权限说明

| 权限 | 提交时的说明 |
| --- | --- |
| `storage` | 保存设置、判定缓存、统计与最近 300 条拦截日志，全部在本机。 |
| `scripting` | 仅在用户点击「为此站点启用」并授权后，向该站点注入通用净化脚本；脚本随包分发，不加载远程代码。 |
| `activeTab` | 用户点击工具栏图标时，读取当前标签页以显示站点状态与本页拦截数。 |
| `tabs` | 读取当前标签页地址来选择站点适配器，并向该页内容脚本发送「重新扫描 / 恢复本页」消息；不读取浏览历史。 |
| 站点访问权限（8 个平台） | 在这些平台的信息流、评论区与播放页运行净化逻辑。 |
| `optional_host_permissions: *://*/*` | 仅用于两处用户主动发起的场景：任意站点启用通用净化、调用用户自己填写的模型端点。安装时不申请，点击时才弹权限框。 |
| `commands` | 注册 `Alt+Shift+C`（打开设置）与 `Alt+Shift+R`（恢复本页）两个快捷键。 |

## 远程代码

**否。** 所有 JS/CSS 都在 `.zip` 内；没有 `eval`、`new Function`、远程脚本、动态 `import()`。模型请求只返回 JSON 文本，作为数据解析，不执行。

## 数据使用披露

按隐私表单逐项如实填写，口径与 [PRIVACY.md](../PRIVACY.md) 保持一致：

- **网站内容 / Website content**：是。页面文本只在本地参与判定；开启模型识别后，仅「规则拿不准」的文本会发往用户自己配置的端点。
- **个人通信 / Personal communications**：是（Discord / Reddit 评论与消息会被读取用于判定）。同样只在本机处理；开启模型识别时可能进入上述最小化请求。
- **身份验证信息 / Authentication information**：API Key 存在本机 `storage.local`，只用于向用户填写的端点发起请求；开发者不接收。
- **浏览历史**：否。只读取当前标签页地址，不记录历史。
- **位置、健康、财务、个人身份信息**：否。
- **出售 / 转让给第三方**：否。
- **用于广告或信用评估**：否。
- **开发者遥测**：无。

## 审核备注（给审核员）

- 不需要测试账号。安装后打开 `https://x.com/home` 或 `https://www.bilibili.com`，点击工具栏图标即可看到本页状态。
- 模型识别默认关闭；保持关闭时扩展不会发出任何网络请求，可直接验证纯本地模式。
- 想验证模型识别：在设置页「模型识别」选择任意服务商预设，填入自己的 Key，点「测试并测速」；没有 Key 时该功能保持关闭即可。
- 验证通用站点：在任意非内置站点点击弹窗里的「为此站点启用」，浏览器会弹出该站点的权限请求。
- 验证占位条：X 首页或 B站推荐流中出现广告/推广时，会被折叠成一行「已净化 · 广告 / 推广」，点「显示」可恢复。
- 所有代码都在包内，无远程代码、无混淆、无 `update_url`。

## 素材

| 用途 | 文件 | 尺寸 |
| --- | --- | --- |
| 商店 Logo | `store/assets/logo-300.png` | 300×300 |
| 小促销图块 | `store/assets/promo-440x280.png` | 440×280 |
| 大促销图块（可选） | `store/assets/promo-1400x560.png` | 1400×560 |
| 截图 1（主视觉） | `store/assets/screenshot-1-popup.png` | 1280×800 |
| 截图 2（折叠效果） | `store/assets/screenshot-2-feed.png` | 1280×800 |
| 截图 3（分站设置） | `store/assets/screenshot-3-per-site.png` | 1280×800 |
| 截图 4（模型识别） | `store/assets/screenshot-4-model.png` | 1280×800 |
