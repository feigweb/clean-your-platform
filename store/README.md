# 商店素材

Edge Add-ons 的上架文案与图片。提交步骤见 [docs/EDGE.md](../docs/EDGE.md)。

## 文件

| 文件 | 用途 | 尺寸 |
| --- | --- | --- |
| `listing.zh-CN.md` | 名称、简短/详细描述、搜索词、权限说明、审核备注 | — |
| `assets/logo-300.png` | 商店 Logo | 300×300 |
| `assets/promo-440x280.png` | 小促销图块 | 440×280 |
| `assets/promo-1400x560.png` | 大促销图块（可选） | 1400×560 |
| `assets/screenshot-1-popup.png` | 主视觉（弹窗 + 卖点） | 1280×800 |
| `assets/screenshot-2-feed.png` | 折叠效果（演示信息流） | 1280×800 |
| `assets/screenshot-3-per-site.png` | 分站设置（B站） | 1280×800 |
| `assets/screenshot-4-model.png` | 模型识别与测速 | 1280×800 |
| `src/feed-demo.html` | 截图 2 的演示页，不是扩展的一部分 | — |
| `src/feed.png` / `src/options-*.png` | 截图 2–4 的原始 2× 素材 | 2560×1600 |

## 重新生成

```bash
npm run store
```

- Logo、促销图块与截图 1 由 `tools/make-store-assets.py` 用 PIL 合成（字体：Hiragino Sans GB）。
- 截图 2–4 从 `store/src/` 的 2× 原图缩到 1280×800；原图来自真实 UI 与 `feed-demo.html` 的截图。
- 改了界面之后，重拍 `store/src/` 里的原图，再跑一次脚本。

## 注意

- 简短描述由 `extension/manifest.json` 的 `description` 决定，商店字段必须与它一致。
- 更新扩展时版本号要大于商店里的版本，三处（manifest / package / ns.js）同步改。
- 隐私政策 URL 指向根目录 [PRIVACY.md](../PRIVACY.md)，提交前确保已推送。
