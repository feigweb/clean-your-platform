# 界面规范

一句话：**像一件工具，不像一张产品落地页。**

净流最早一版的界面是标准的「AI 生成 SaaS」长相：靛紫渐变星标、`#4f46e5` 主色、
12px 圆角卡片叠双层投影、每个导航项前面挂一个几何符号、文案里到处是「智能」。
这些元素单看都没错，凑在一起就只剩模板感。这一版把装饰全部拆掉，用纸色、墨色、
一条苔绿和一个发丝线网格重新搭。

## 设计令牌

`extension/src/ui/ui.css` 的 `:root` 是唯一来源，两个页面共用。

| Token | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- |
| `--paper` | `#f3f1ea` | `#131311` | 页面底色（暖纸） |
| `--surface` | `#fdfcf8` | `#1a1a17` | 顶栏、表单面板 |
| `--surface-2` | `#ece8de` | `#23231f` | 分组带、次级按钮 |
| `--line` | `#e0dbcf` | `#2e2e28` | 发丝分割线 |
| `--line-2` | `#cdc7b8` | `#3e3e36` | 控件描边 |
| `--ink` | `#1b1a17` | `#eae6dc` | 主文字、主按钮底 |
| `--ink-2` | `#45413a` | `#c9c3b6` | 正文次级 |
| `--muted` | `#7c7669` | `#928c7f` | 说明文字 |
| `--accent` | `#3f6b4e` | `#7fae8d` | 开关开启、状态点、焦点环 |
| `--accent-ink` | `#2e5239` | `#9fc7ab` | 链接、选中文字 |
| `--warn` | `#8a5a1e` | `#d2a05e` | 提醒 |
| `--danger` | `#a4372a` | `#e2836f` | 危险动作 |

规则：

- **一个强调色**。苔绿只出现在「开、状态、焦点」三类位置，不铺面积、不做渐变。
- **不用投影分层**，用底色差 + 1px 线分层。阴影只在浮层（toast）里出现。
- **深色模式不是反色**，是把纸压成炭、墨提成米白，强调色提亮两档。

## 字号阶梯

| 位置 | 字号 / 字重 |
| --- | --- |
| 弹窗站点名 | 17 / 640，`-0.015em` |
| 设置页标题 | 20 / 650，`-0.02em` |
| 正文 | 13.5 / 400 |
| 字段名 | 13 / 560 |
| 控件文字、按钮 | 12.5 |
| 说明 | 11.5 / 400，行高 1.55 |
| 小标题（本站规则、分组名） | 11 / 600，`0.1em` 字距 |
| 元信息（域名、版本、计数、时间） | 10.5 / monospace |
| 统计数字 | 21 / 640，`font-variant-numeric: tabular-nums` |

中文不做全大写，不做 0.06em 的「伪英文小标题」；小标题靠字号与字距拉开层级。
数字一律等宽，翻页时列宽不动。

## 形状

- 圆角：面板 8px，控件 6px，状态点 50%，其余不用。
- 描边：`1px solid var(--line)`；控件用深一档的 `--line-2`。
- 分隔：字段之间只留发丝线，不加卡片。
- 控件高度：开关 36×20（滑块 14），按钮 30，分段 26。

## 组件

| 组件 | 规格 | 文件 |
| --- | --- | --- |
| 品牌标 | 苔绿方块 + 三条递减白杠（与工具栏图标同构） | `popup.css` `.mark` / `options.css` `.brand__mark` |
| 开关 | 36×20，开=苔绿；关闭时轨道 `--line-2` | `ui.css` `.sw` |
| 分段档位 | 三格，选中=墨底纸字 | `popup.css` `.seg` |
| 主按钮 | 墨底纸字；次级=纸底描边；幽灵=无描边 | `ui.css` `.btn` |
| 统计 | 三列，列间发丝线，数字在上标签在下 | `popup.css` `.stats` |
| 折叠规则 | `<details>`，摘要右侧显示条数 | `popup.css` `.rules` |
| 分组带 | 设置页里成组字段用 `--surface-2` 通栏，标题 11px | `options.css` `.panel .group` |
| 占位条 | 左 2px 竖线 + 8% 底 + 下划线动作；被折叠条目本身作为占位容器；窄栏动作自动换行 | `css/base.css` `.cyp-bar` / `.cyp-holding` |
| 测速表 | 四列：模型 / 中位 / 吞吐 / 选用；失败行标错误码 | `options.css` `.bench` |
| toast | 墨底纸字，底部居中 | `ui.css` `.toast` |

占位条优先「就地」：被折叠的条目自己变成容器（X 的绝对定位时间线、B站网格卡、普通信息流），避免新节点落到错误布局里变成浮层。Reddit / YouTube 这类 web component 有 shadow DOM，退回「隐藏条目 + 兄弟占位条」。宽度不够时 `.cyp-bar__actions` 整体换到下一行，不挤压标签。

## 文案

写界面文字时按这四条来：

1. **从动作开始**。「重新扫描」「恢复本页」「去设置」，不写「点击此处以…」。
2. **一句一口气**。说明控制在 20 字上下，能删的从句都删。
3. **不解释原理**。原理留给 `docs/`，界面只说会发生什么。
4. **不用这些词**：智能、AI 驱动、赋能、一站式、无缝、极致、全新体验。
   模型相关一律写「模型识别」，本地规则写「内置规则」。

## 反模式清单

| 去掉的 | 换成 |
| --- | --- |
| 靛紫→青色渐变星标 | 纯色苔绿方块 + 三条杠 |
| `#4f46e5` 主色 | `#3f6b4e` 苔绿，只做状态 |
| 12px 圆角卡片 + 双层阴影 | 8px 平面 + 发丝线 |
| 每个导航项前一个 ◆ / ✦ / ≡ | 纯文字导航，按「站点 / 系统」分组 |
| 弹窗一屏开关墙（滚到一半被裁） | 「本站规则 10」折叠，首屏只讲这一页 |
| 「智能识别（LLM）」「AI 量产账号」 | 「模型识别」「量产账号」 |
| 「缓存命中」这类内部指标 | 「本页 / 今日 / 累计」 |

## 截图

- [弹窗（浅色）](shots/popup.png)
- [设置 · 通用](shots/options-general.png)
- [设置 · X](shots/options-x.png)
- [设置 · 小红书](shots/options-xhs.png)
- [设置 · 模型识别](shots/options-llm.png)

## 如果要丢进 Stitch

把下面这段当 seed prompt，颜色与结构都已在上面确定：

> A compact 380px browser-extension popup for a content-filtering tool. Warm paper
> background `#F3F1EA`, warm-white surface `#FDFCF8`, ink text `#1B1A17`, hairline
> rules `#E0DBCF`, one moss accent `#3F6B4E`. No gradients, no glow, no purple, no
> emoji. System sans for UI, monospace for domains and counts, tabular numerals.
> Header: 18px moss square with three descending bars + wordmark + master toggle.
> Body: site name 17px, status dot, three tabular stats split by hairline, a black
> primary button, a collapsible "site rules" list. Settings: 244px text-only sidebar
> with a black active pill, 760px form sheet with hairline rows and tinted group bands.
