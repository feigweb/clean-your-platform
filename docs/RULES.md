# 规则集说明

规则层完全本地、确定性、可解释。每条被折叠的内容都能说出「因为哪一类、哪些词、多少分」。

## 1. 记录结构

适配器（`extension/src/sites/*.js`）把 DOM 节点抽成站点无关的记录：

```js
{
  site: 'x', kind: 'post' | 'video' | 'comment' | 'message' | 'text',
  title, text, author, handle, url,
  flags: {
    promoted, sponsored,      // 平台广告标记
    bot, botLabel,            // Bot 标签 / 命名特征
    accountLabel,             // 'parody' | 'commentary' | 'fan' | 'automated' | 'bot'
    nsfw, sensitive,          // 平台敏感内容提示
    aiAccount,                // 命中 AI 量产账号判定
    hasMedia,                 // 用于 NSFW 文本+媒体组合判定
    ambiguous                 // 适配器认为“结构上可疑”，推入 LLM 模糊带
  },
  links: [{ href, host }],
  localProfile               // 可选：覆盖站点 profile（B站评论区用）
}
```

## 2. 判定顺序

| 顺序 | 规则 | 结果 |
| --- | --- | --- |
| ① | 作者白名单 / 白名单词命中 | 放行，直接返回 |
| ① | 作者黑名单 / 自学习作者 | 屏蔽（`author` / `learned`） |
| ② | `promoted && ads` | 屏蔽（`ad`） |
| ② | `bot/botLabel && bots` | 屏蔽（`bot`） |
| ② | `accountLabel ∈ labeled.kinds && labeled.enabled` | 屏蔽（`labeled`）；类型未选中则记入 `suppressed` |
| ② | `aiAccount && ai.enabled` | 屏蔽（`ai`） |
| ② | `persona && persona.enabled` | 屏蔽（`persona`，B站 AI 人格刷评指纹） |
| ② | 档位 `小` 时 | 只让一档词参与评分，二/三档词记入 `suppressed` |
| ② | `pinned`（UP 主置顶） | 放行，直接返回 |
| ② | `nsfw/sensitive && nsfw.enabled` | 屏蔽（`nsfw`） |
| ③ | 词库评分 ≥ 阈值 | 屏蔽（分数最高的分类） |
| ④ | 模糊带 && LLM 开启 | 交模型；置信度 ≥ `minConfidence` 才折叠 |

`minChars` 会先过滤过短文本（通用站点默认 16 个紧凑字符），避免把导航碎片当成内容。

## 3. 档位（小 / 中 / 大）

每个平台一个档位开关，popup 里点一下就能切，设置页里是下拉框。它只影响**词库评分**，不影响平台硬标记。

| 档位 | 参与评分的词层 | 阈值 | 典型效果 |
| --- | --- | --- | --- |
| 小 | 只认一档（确凿词） | 不变 | 「加我微信」「傻逼」「训练营报名」这类仍然拦；「小粉红」「六四」这类语境词完全不参与，误伤最少 |
| 中（默认） | 一档 + 二档 | 不变 | 键政实体、阵营话术、卖课话术开始生效，需要两个词凑分 |
| 大 | 一档 + 二档 + 三档 | 阈值 −8 | 泛政治词、语气词也算分，覆盖最广，误伤最多 |

映射关系在 `profile()` 里：`小 → maxTier 1`、`中 → 2`、`大 → 3`，`大` 额外把阈值压低 8 分。
政治类别还有自己的「敏感层级」，实际生效的是两者取小：`min(politics.tier, maxTier)`。

**为什么硬规则不受档位影响**：广告标记、Bot 标签、账号标记、NSFW 提示、AI 人格指纹、AI 账号名单都是平台或结构性证据，不存在"弱证据"一说；把它们也调弱只会漏掉本该拦的东西。

## 4. 词条权重

```js
ads      t1 100
bot      t1 100
labeled  t1 100   t2 60
persona  t1 52    t2 26   t3 14
nsfw     t1 100   t2 46   t3 24
scam     t1 52    t2 26
extreme  t1 52    t2 26   t3 12
spam     t1 46    t2 24
course   t1 46    t2 24   t3 12
abuse    t1 46    t2 26   t3 12
sexual   t1 46    t2 20
politics t1 46    t2 26   t3 12
ai       t1 34    t2 18
```

同一档内：`score += w + (n-1) * w/2`，`n = min(命中数, 3)`。不同档位累加，分类总分封顶 100。
阈值 = `clamp(100 - sensitivity, 12, 84)`，默认灵敏度 55 → 阈值 45。

### 算例（默认阈值 45）

| 文本 | 命中 | 分数 | 结果 |
| --- | --- | --- | --- |
| `加我微信 日入过万` | spam t1 ×2 | 46 + 23 = 69 | 屏蔽 |
| `小粉红大战白左：政治正确的尽头` | politics t2 ×3 | 26 + 13 + 13 = 52 | 屏蔽 |
| `聊聊小粉红这件事` | politics t2 ×1 | 26 | 不屏蔽，进模糊带 |
| `你就是个傻逼` | abuse t1 ×1 | 46 | 屏蔽 |
| `3个月陪跑训练营，名额有限` | course t1 ×2 | 46 + 23 = 69 | 屏蔽 |
| `普信男真下头，男的都没一个好东西` | extreme t2 ×2 | 26 + 13 = 39 | 不屏蔽，进模糊带 |
| `I live in Sussex` | — | 0 | 放行（词边界，不会命中 sex） |
| `傻 逼` / `傻*逼` | abuse t1 ×1 | 46 | 屏蔽（紧凑化去干扰符） |

「模糊带」下界 = `max(12, 阈值 - 26)`。默认 45 → 19 分以上即可能送模型。

### 键政词库怎么分档

| 层 | 内容 | 例子 |
| --- | --- | --- |
| 一档 | 仇恨与灭绝表达 | `支那` `屠支` `杀光` `灭族` |
| 二档 | 政治实体 + 键政话术 | `中共` `党史` `六四` `文革` `毛泽东` `邓小平` `台独` `独裁` `政治迫害`；`丧心病狂` `揭秘` `内幕` `细思极恐` `删帖` `带节奏` `洗地` |
| 三档 | 泛政治词 | `政治` `政府` `选举` `移民` `关税` |

二档是"实体/话术"，单个词不定罪：`邓小平南巡的历史背景` 只有一个实体（26 分）不会屏蔽；
`六四 与 文革：毛泽东 邓小平 的路线斗争` 四个实体（封顶 100）会。这样历史/新闻类内容不会被一刀切，
而堆关键词的键政标题会稳定命中。

## 5. 文本归一化

- **紧凑化**：`compact()` 去掉标点、空白、零宽字符并折叠全角，`傻 逼` / `傻*逼` / `傻.逼` 都归一成 `傻逼`。缓存键也用它，所以改标点不会重复计费。
- **简繁折叠**：`toSimp()` 把繁体字映射到简体（内置约 120 个常用字，只覆盖词库里真实出现的字），于是 `肥魚` 命中 `肥鱼`、`賣課` 命中 `卖课`。不是完整 OpenCC 表，但零依赖、零分配。
- **拉丁词边界**：ASCII 词条用 `(?<![a-z0-9])term(?![a-z0-9])`，所以 `Sex` 不会命中 `Sussex`；同时执行 leet 折叠（`sh1t` → `shit`）。

## 6. B站 AI 人格刷评指纹

源自社区里广泛使用的「屏蔽大肥鱼」脚本，按三档递进（`sites.bilibili.persona.tier`）：

| 档位 | 判据 | 误伤 |
| --- | --- | --- |
| `brand`（默认） | 账号名含 `肥鱼/肥魚`，或正文出现 `大肥鱼 / 肥鱼 / 鲸鱼 / 本鲸 / 本鱼 / 鲸鱼娘` | 低 |
| `at` | 再加上「真的 @ 到人」（`12345@qq.com` 这类不算）与 `主人` 这类品牌词 | 中 |
| `kill` | 再叠加单字 `鱼/鲸`、全角 `：；`、破折号、直角引号 `「」` | 高，会误删正常吐槽 |

实现要点：

- 先剥掉 `回复 @某人：` 前缀再判 `@`，否则每条楼中楼都像"批量 @"。
- `@` 必须接一个真实用户名（中英日韩字符或连字符），邮箱与裸 `@` 不算。
- 置顶评论直接放行：那是 UP 主自己选出来展示的内容。
- 简繁通吃，`肥魚` 与 `肥鱼` 同权。

## 7. 自适应

- **词条淡出**：某词条被用户「显示」累计 3 次以上，且明显多于它的命中次数（`a >= 3 && a > 2b`），该词条停止计分。
- **分类降权**：每次「显示」把该分类权重乘 0.92（下限 0.4）；模型/人工确认屏蔽不加权，保持保守。
- **作者记忆**：同一作者被模型判为屏蔽 2 次后写入本地作者规则，此后零成本命中。

这些数据存在 `storage.local` 的 `learned` 键里，`cyp:learned:clear` 可重置。

## 8. 各平台抽取要点

| 平台 | 项选择器（主） | 关键信号 |
| --- | --- | --- |
| X | `article[data-testid="tweet"]` | `Promoted/Ad/广告` 叶子文本（排除推文正文与用户名）、`socialContext`、敏感内容提示、`Parody/Commentary` 标签、handle 数字后缀或 `bot` |
| Bilibili | `.bili-video-card`、`.feed-card`、`.reply-item` | 卡片 `广告` 标、UP 主名单、`AI数字人/AI生成` 等署名与标题特征、`aggressive` 模式叠加低质标记 |
| Discord | `li[id^="chat-messages-"]` | `botTag`、`aria-label=Bot`、作者名含 bot；私信默认跳过；频道白名单 |
| Reddit | `shreddit-post`、`shreddit-ad-post`、`shreddit-comment`、`.thing` | `promoted-label`、`nsfw` 属性、`AutoModerator`/`*bot`、flair 含 Bot |
| YouTube | `ytd-ad-slot-renderer` 等广告位 + `ytd-rich-item-renderer` 等卡片 | `#video-title`（优先 `@title` 全量文本）、频道名、metadata |
| TikTok | `[data-e2e="recommend-list-item-container"]` 等 | `ad-label`、`video-desc`、`video-author-uniqueid` |
| 小红书 | `section.note-item`、`div.comment-item` | 赞助/带货标、标题与正文、评论容器单独折叠 |
| 通用 | `article`、`[role=article]`、`p` | 文本长度过滤 + 同一套词库；`p` 命中时折叠其最近的块级容器 |

平台改版后，优先改这里的选择器；`tests/dom.mjs` 里对应的片段同步改，测试会立刻告诉你有没有写错。

## 9. 新增一个平台

1. 新建 `extension/src/sites/<id>.js`，`CYP.registerSite({ id, profileId, match, itemSelectors, extract, css })`。
2. 在 `manifest.json` 的 `content_scripts.js` 里 `common.js` 之后、`content.js` 之前加入该文件，并把域名加进 `matches`。
3. 在 `defaults.js` 的 `SITE_META` 与 `DEFAULTS.sites.<id>` 里加默认配置（`SCHEMA` 会自动生成设置页）。
4. `npm test && npm run check`。
