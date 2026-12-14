/* Default settings + the schema the options page renders + the flat per-site
   "profile" that the rule engine consumes. Keeping all three next to each other
   is the only way this stays consistent as fields are added. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});

  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function siteDefaults(over) {
    var base = {
      enabled: true,
      level: 'medium',
      ads: true,
      spam: true,
      bots: true,
      abuse: true,
      sexual: true,
      course: false,
      extreme: false,
      persona: { enabled: false, tier: 'brand' },
      politics: { enabled: false, tier: 2 },
      nsfw: { enabled: false, aggressiveness: 'balanced' },
      labeled: { enabled: false, kinds: ['parody', 'commentary', 'fan', 'automated'] },
      ai: { enabled: true, mode: 'pattern', list: [] },
      hideMode: 'bar',
      minChars: 0
    };
    var out = CYP.util.deepMerge(base, over || {});
    // deepMerge returns fresh objects for nested keys but shares untouched
    // branches; clone so callers can never mutate another site's defaults.
    return clone(out);
  }


  /* Common OpenAI-compatible endpoints. A preset only fills baseUrl + a default
     model; the key always stays the user's own. Model IDs move fast, so every
     field remains editable and the options page can benchmark them. */
  var PROVIDERS = [
    {
      id: 'openai',
      label: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      models: ['gpt-5.4-mini', 'gpt-5.4', 'gpt-5.5'],
      note: '官方端点，模型最全'
    },
    {
      id: 'deepseek',
      label: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      models: ['deepseek-v4-flash', 'deepseek-v4-pro'],
      note: '便宜、中文语境好，flash 适合高频判定'
    },
    {
      id: 'kimi',
      label: 'Kimi（Moonshot）',
      baseUrl: 'https://api.moonshot.cn/v1',
      models: ['kimi-k3', 'kimi-k3.1-pro', 'kimi-k2.7-code-highspeed'],
      note: '长上下文；highspeed 档更快'
    },
    {
      id: 'zhipu',
      label: '智谱 GLM',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      models: ['glm-4.6', 'glm-4.5-air'],
      note: 'air 便宜，适合只做分类'
    },
    {
      id: 'qwen',
      label: '通义千问（DashScope）',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      models: ['qwen3.8-flash', 'qwen3.7-plus', 'qwen4-max'],
      note: '国内直连；flash 最便宜'
    },
    {
      id: 'gemini',
      label: 'Google Gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      models: ['gemini-3.8-flash', 'gemini-3.8-pro'],
      note: 'OpenAI 兼容层，flash 延迟低'
    },
    {
      id: 'groq',
      label: 'Groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      models: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'llama-3.3-70b-versatile'],
      note: '出字最快的一档，适合每页都要判'
    },
    {
      id: 'openrouter',
      label: 'OpenRouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      models: ['openai/gpt-5.4-mini', 'google/gemini-3.8-flash', 'deepseek/deepseek-v4-flash'],
      note: '一个 Key 走多家，模型名带作者前缀'
    },
    {
      id: 'siliconflow',
      label: '硅基流动 SiliconFlow',
      baseUrl: 'https://api.siliconflow.cn/v1',
      models: ['Qwen/Qwen3.6-27B', 'Pro/deepseek-ai/DeepSeek-V3.2'],
      note: '开源模型托管，按量计费'
    },
    {
      id: 'xai',
      label: 'xAI Grok',
      baseUrl: 'https://api.x.ai/v1',
      models: ['grok-4.3'],
      note: '旧 Grok 4 系列已自动重定向到 4.3'
    },
    {
      id: 'mistral',
      label: 'Mistral',
      baseUrl: 'https://api.mistral.ai/v1',
      models: ['mistral-small-latest', 'mistral-large-latest'],
      note: '欧洲节点，small 快'
    },
    {
      id: 'ollama',
      label: 'Ollama（本机）',
      baseUrl: 'http://localhost:11434/v1',
      models: ['qwen3:8b', 'llama3.2:3b', 'gemma3:4b'],
      local: true,
      note: '本机跑，不出网，Key 留空'
    },
    {
      id: 'lmstudio',
      label: 'LM Studio（本机）',
      baseUrl: 'http://localhost:1234/v1',
      models: ['local-model'],
      local: true,
      note: '先在 LM Studio 里加载模型再测速'
    }
  ];

  var DEFAULTS = {
    version: 1,
    global: {
      enabled: true,
      sensitivity: 55,
      showPlaceholder: true,
      pauseWhenHidden: true,
      badge: true,
      debug: false,
      dryRun: false
    },
    llm: {
      enabled: false,
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-5.4-mini',
      apiKey: '',
      jsonMode: true,
      temperature: 0,
      minConfidence: 0.6,
      mode: 'ambiguous',
      batchSize: 12,
      debounceMs: 800,
      requestsPerMinute: 20,
      dailyTokenBudget: 150000,
      maxCharsPerItem: 500,
      redactHandles: true,
      lazyVisibleOnly: true,
      learnAuthors: true
    },
    sites: {
      x: siteDefaults({
        labeled: { enabled: true, kinds: ['parody', 'commentary', 'automated'] },
        nsfw: { enabled: true, aggressiveness: 'balanced' }
      }),
      bilibili: siteDefaults({
        ai: { enabled: true, mode: 'pattern', list: ['大肥鱼'] },
        course: true,
        persona: { enabled: true, tier: 'brand' },
        politics: { enabled: true, tier: 2 },
        softad: {
          enabled: true,
          autoRun: false,
          minConfidence: 0.55,
          showMarkers: true,
          maxChars: 12000
        },
        comments: {
          enabled: true,
          abuse: true,
          sexual: true,
          ai: true,
          course: true,
          extreme: true,
          politics: { enabled: true, tier: 2 }
        }
      }),
      discord: siteDefaults({
        ads: true,
        bots: true,
        spam: true,
        // Discord virtualises the message list; a sibling bar would disturb its
        // layout maths, so rows are stripped. "恢复本页" still works.
        hideMode: 'strip',
        politics: { enabled: false, tier: 2 },
        skipDMs: true,
        allowChannels: []
      }),
      reddit: siteDefaults({
        labeled: { enabled: true, kinds: ['automated'] },
        nsfw: { enabled: true, aggressiveness: 'balanced' }
      }),
      youtube: siteDefaults({ politics: { enabled: true, tier: 2 } }),
      tiktok: siteDefaults({
        politics: { enabled: true, tier: 2 },
        // The FYP feed is a full-screen snap list: a bar would become its own slide.
        hideMode: 'strip'
      }),
      xiaohongshu: siteDefaults({
        ads: true,
        spam: true,
        course: true,
        abuse: true,
        extreme: true,
        sexual: false,
        bots: true,
        politics: { enabled: false, tier: 2 }
      }),
      generic: siteDefaults({
        enabled: false,
        ads: false,
        bots: false,
        politics: { enabled: true, tier: 2 },
        minChars: 16
      })
    },
    user: {
      blockAuthors: [],
      allowAuthors: [],
      extraTerms: [],
      allowTerms: [],
      siteAllow: []
    }
  };

  var SITE_META = [
    { id: 'x', name: 'X / Twitter', host: 'x.com' },
    { id: 'bilibili', name: 'Bilibili 哔哩哔哩', host: 'bilibili.com' },
    { id: 'discord', name: 'Discord', host: 'discord.com' },
    { id: 'reddit', name: 'Reddit', host: 'reddit.com' },
    { id: 'youtube', name: 'YouTube', host: 'youtube.com' },
    { id: 'tiktok', name: 'TikTok', host: 'tiktok.com' },
    { id: 'xiaohongshu', name: '小红书', host: 'xiaohongshu.com' },
    { id: 'generic', name: '通用页面（任意站点）', host: '*' }
  ];

  /* Returns the switches common to every platform, split into a head (basic
     categories) and a tail (politics + hide mode) so platform-specific groups can
     be spliced in between without index arithmetic. */
  function commonSiteItems(id) {
    var p = 'sites.' + id + '.';
    var head = [
      { path: p + 'enabled', type: 'switch', label: '在此站点启用净化' },
      {
        path: p + 'level',
        type: 'select',
        label: '判定档位',
        hint: '小只认确凿词，中加语境词，大再加弱信号。广告和 Bot 这类平台硬标记不受档位影响。',
        options: [
          { value: 'small', label: '小 · 只认确凿词' },
          { value: 'medium', label: '中 · 平衡（推荐）' },
          { value: 'large', label: '大 · 覆盖更广' }
        ]
      },
      { path: p + 'ads', type: 'switch', label: '屏蔽广告 / 推广位', hint: '平台自己标的广告与赞助内容。' },
      { path: p + 'spam', type: 'switch', label: '屏蔽垃圾 / 引流 / 诈骗' },
      {
        path: p + 'course',
        type: 'switch',
        label: '屏蔽卖课 / 陪跑 / 付费社群',
        hint: '训练营、私教、资料包、报名咨询这类招生引流。'
      },
      {
        path: p + 'extreme',
        type: 'switch',
        label: '屏蔽极端言论（性别对立 / 地域黑 / 仇恨）',
        hint: '与「键盘政治」分开：这里管的是骂战、群体攻击与煽动。'
      },
      { path: p + 'bots', type: 'switch', label: '屏蔽机器人内容' },
      { path: p + 'abuse', type: 'switch', label: '屏蔽辱骂 / 人身攻击' },
      { path: p + 'sexual', type: 'switch', label: '屏蔽淫秽 / 色情文本' }
    ];
    var tail = [
      {
        type: 'group',
        title: '键盘政治与偏激言论',
        items: [
          { path: p + 'politics.enabled', type: 'switch', label: '屏蔽政治议题引战内容' },
          {
            path: p + 'politics.tier',
            type: 'select',
            label: '敏感层级',
            hint: '决定哪些词算「政治」：层级越高覆盖越广。实际生效的是它与站点档位取小值——档位选「小」时这里选 3 也只按一档词算。',
            options: [
              { value: 1, label: '仅极端表达（仇恨 / 灭绝 / 侮辱群体）' },
              { value: 2, label: '阵营对骂与键政话术（推荐）' },
              { value: 3, label: '含泛政治词汇（最激进）' }
            ]
          }
        ]
      },
      {
        type: 'group',
        title: '隐藏方式',
        items: [
          {
            path: p + 'hideMode',
            type: 'select',
            label: '处理方式',
            options: [
              { value: 'bar', label: '折叠为占位条（可一键恢复）' },
              { value: 'strip', label: '直接移除，不留痕迹' }
            ]
          }
        ]
      }
    ];
    return { head: head, tail: tail };
  }

  var SCHEMA = [
    {
      id: 'general',
      title: '通用',
      items: [
        { path: 'global.enabled', type: 'switch', label: '总开关', hint: '关掉后所有站点都停止处理，脚本还在，只是不动手。' },
        {
          path: 'global.sensitivity',
          type: 'slider',
          label: '判定灵敏度',
          min: 20,
          max: 90,
          step: 5,
          hint: '调高更敢动手，误伤也多。'
        },
        { path: 'global.showPlaceholder', type: 'switch', label: '显示占位条', hint: '被屏蔽的内容折成一行字，点“显示”还原。' },
        { path: 'global.badge', type: 'switch', label: '图标角标显示本页数量' },
        { path: 'global.pauseWhenHidden', type: 'switch', label: '标签页不可见时暂停处理', hint: '省电，也省模型调用。' },
        { path: 'global.dryRun', type: 'switch', label: '演练模式（只记录不隐藏）', hint: '只记录不隐藏，用来试误伤。' },
        { path: 'global.debug', type: 'switch', label: '控制台调试日志' }
      ]
    }
  ];

  function labeledGroup(id) {
    return {
      type: 'group',
      title: '账号标记与敏感内容',
      items: [
        { path: 'sites.' + id + '.labeled.enabled', type: 'switch', label: '屏蔽被打上特殊标记的账号', hint: '模仿账号（parody）、评论账号（commentary）、粉丝账号、自动化账号。' },
        {
          path: 'sites.' + id + '.labeled.kinds',
          type: 'tags-select',
          label: '标记类型',
          options: [
            { value: 'parody', label: '模仿 / Parody' },
            { value: 'commentary', label: '评论 / Commentary' },
            { value: 'fan', label: '粉丝 / Fan' },
            { value: 'automated', label: '自动化 / Automated' },
            { value: 'bot', label: '机器人 / Bot' }
          ]
        },
        { path: 'sites.' + id + '.nsfw.enabled', type: 'switch', label: '在信息流屏蔽 NSFW 标记内容' },
        {
          path: 'sites.' + id + '.nsfw.aggressiveness',
          type: 'select',
          label: 'NSFW 判定强度',
          options: [
            { value: 'strict', label: '严格：只处理平台已标记的敏感内容' },
            { value: 'balanced', label: '均衡：平台标记 + 文本/媒体线索（推荐）' },
            { value: 'aggressive', label: '激进：含暗示性文本与纯媒体帖' }
          ]
        }
      ]
    };
  }

  function bilibiliGroups() {
    return [
      {
        type: 'group',
        title: '人格刷评',
        items: [
          { path: 'sites.bilibili.persona.enabled', type: 'switch', label: '屏蔽 AI 人格评论', hint: '账号名、品牌词与刷屏 @ 的组合，简繁都算。' },
          {
            path: 'sites.bilibili.persona.tier',
            type: 'select',
            label: '指纹强度',
            options: [
              { value: 'brand', label: '保守：只认账号名与品牌词（推荐）' },
              { value: 'at', label: '标准：叠加批量 @ 与引用前缀' },
              { value: 'kill', label: '激进：再叠加单字「鱼/鲸」与全角标点（误伤高）' }
            ]
          },
          { path: 'sites.bilibili.comments.enabled', type: 'switch', label: '净化评论区' },
          { path: 'sites.bilibili.comments.abuse', type: 'switch', label: '评论区：辱骂 / 人身攻击' },
          { path: 'sites.bilibili.comments.sexual', type: 'switch', label: '评论区：淫秽内容' },
          { path: 'sites.bilibili.comments.ai', type: 'switch', label: '评论区：AI / 机器人刷评' },
          { path: 'sites.bilibili.comments.course', type: 'switch', label: '评论区：卖课引流' },
          { path: 'sites.bilibili.comments.extreme', type: 'switch', label: '评论区：极端言论' },
          { path: 'sites.bilibili.comments.politics.enabled', type: 'switch', label: '评论区：政治引战' }
        ]
      },
      {
        type: 'group',
        title: '量产账号',
        items: [
          { path: 'sites.bilibili.ai.enabled', type: 'switch', label: '屏蔽量产账号的稿件' },
          {
            path: 'sites.bilibili.ai.mode',
            type: 'select',
            label: '识别模式',
            options: [
              { value: 'seed', label: '仅名单内账号' },
              { value: 'pattern', label: '名单 + 署名/标题特征（推荐）' },
              { value: 'aggressive', label: '激进：叠加低质量产特征' }
            ]
          },
          { path: 'sites.bilibili.ai.list', type: 'tags', label: '账号名单', hint: '每行一个 UP 主昵称。' }
        ]
      },
      {
        type: 'group',
        title: '软广检测（播放页）',
        items: [
          { path: 'sites.bilibili.softad.enabled', type: 'switch', label: '在播放页显示「检测广告」按钮', hint: '播放页右上角出现一个小按钮，点了才发请求。' },
          { path: 'sites.bilibili.softad.autoRun', type: 'switch', label: '进入视频页自动检测', hint: '每个视频会消耗一次模型调用，建议先手动用几次再开。' },
          {
            path: 'sites.bilibili.softad.minConfidence',
            type: 'slider',
            label: '时间段最低置信度',
            min: 0.3,
            max: 0.95,
            step: 0.05
          },
          { path: 'sites.bilibili.softad.showMarkers', type: 'switch', label: '在进度条上标注时间段' },
          { path: 'sites.bilibili.softad.maxChars', type: 'number', label: '单次最多发送字符', min: 1000, max: 40000 }
        ]
      }
    ];
  }

  function discordGroup() {
    return {
      type: 'group',
      title: 'Discord 细节',
      items: [
        { path: 'sites.discord.bots', type: 'switch', label: '屏蔽 Bot 发言（含 APP 消息）' },
        { path: 'sites.discord.skipDMs', type: 'switch', label: '私信不处理', hint: '只清理服务器频道，避免影响一对一沟通。' },
        { path: 'sites.discord.allowChannels', type: 'tags', label: '白名单频道', hint: '每行一个频道名或 ID，命中则不处理。' }
      ]
    };
  }

  SITE_META.forEach(function (meta) {
    var parts = commonSiteItems(meta.id);
    var extra = [];
    if (meta.id === 'x' || meta.id === 'reddit') extra.push(labeledGroup(meta.id));
    if (meta.id === 'bilibili') extra = extra.concat(bilibiliGroups());
    if (meta.id === 'discord') extra.push(discordGroup());
    SCHEMA.push({
      id: meta.id,
      title: meta.name,
      items: parts.head.concat(extra, parts.tail)
    });
  });

  SCHEMA.push({
    id: 'llm',
    title: '模型识别（BYOK）',
    items: [
      { path: 'llm.enabled', type: 'switch', label: '启用模型识别', hint: '只发规则拿不准的条目，同一段文本不再请求。' },
      {
        type: 'group',
        title: '接入',
        items: [
          { type: 'provider', label: '服务商预设', hint: '选一家自动填好接口地址与默认模型，Key 仍要自己填。' },
          { path: 'llm.baseUrl', type: 'text', label: '接口地址', placeholder: 'https://api.openai.com/v1', hint: '任何 OpenAI 兼容端点；已填 /chat/completions 也能识别。' },
          { path: 'llm.model', type: 'text', label: '模型名', placeholder: 'gpt-5.4-mini' },
          { path: 'llm.apiKey', type: 'password', label: 'API Key', placeholder: 'sk-...', hint: '只存在本机，请求由后台发出；本机端点可留空。' },
          { path: 'llm.jsonMode', type: 'switch', label: '使用严格 JSON 输出模式', hint: '部分兼容网关不支持时请关闭。' },
          { action: 'llm.grant', type: 'action', label: '授权接口域名', hint: '没有该域名权限就发不出请求，点测试会自动申请。' },
          { action: 'llm.test', type: 'action', label: '测试并测速', title: '先判定 1 次，再测速 3 次；都是 max_tokens=24 的最小请求。' },
          { action: 'llm.race', type: 'action', label: '对比本服务商的模型', title: '每个预设模型跑 2 次最小请求，按实际 token 计费。' }
        ]
      },
      {
        type: 'group',
        title: '调度与成本',
        items: [
          {
            path: 'llm.mode',
            type: 'select',
            label: '调用范围',
            options: [
              { value: 'ambiguous', label: '只发拿不准的（推荐）' },
              { value: 'all', label: '全部条目都过一遍模型' }
            ]
          },
          { path: 'llm.batchSize', type: 'number', label: '单次批量条数', min: 1, max: 40 },
          { path: 'llm.debounceMs', type: 'number', label: '合并窗口（毫秒）', min: 200, max: 5000 },
          { path: 'llm.requestsPerMinute', type: 'number', label: '每分钟最多请求', min: 1, max: 120 },
          { path: 'llm.dailyTokenBudget', type: 'number', label: '每日 Token 预算', min: 1000, max: 5000000, hint: '用完今天退回纯规则。' },
          { path: 'llm.minConfidence', type: 'slider', label: '最低置信度', min: 0.3, max: 0.95, step: 0.05 },
          { path: 'llm.maxCharsPerItem', type: 'number', label: '单条最多发送字符', min: 120, max: 2000 },
          { path: 'llm.redactHandles', type: 'switch', label: '发送前脱敏 @用户名与链接' },
          { path: 'llm.lazyVisibleOnly', type: 'switch', label: '仅对进入视口的条目调用', hint: '滚到才发，省钱。' },
          { path: 'llm.learnAuthors', type: 'switch', label: '把模型结论沉淀为账号级规则', hint: '同一作者下次直接命中本地规则。' }
        ]
      },
      {
        type: 'group',
        title: '缓存',
        items: [
          { action: 'cache.stats', type: 'action', label: '查看缓存统计' },
          { action: 'cache.clear', type: 'action', label: '清空识别缓存' },
          { action: 'log.clear', type: 'action', label: '清空拦截日志' }
        ]
      }
    ]
  });

  SCHEMA.push({
    id: 'custom',
    title: '自定义与名单',
    items: [
      { path: 'user.extraTerms', type: 'terms', label: '自定义屏蔽词', hint: '每行：词 | 分类 | 层级。分类：spam / abuse / sexual / politics / ai。' },
      { path: 'user.allowTerms', type: 'tags', label: '白名单词', hint: '命中即永不屏蔽，用于压制误伤。' },
      { path: 'user.blockAuthors', type: 'tags', label: '作者黑名单', hint: '每行一个作者名或 @handle。' },
      { path: 'user.allowAuthors', type: 'tags', label: '作者白名单' },
      { path: 'user.siteAllow', type: 'tags', label: '站点白名单', hint: '每行一个域名，整站不处理。' }
    ]
  });

  SCHEMA.push({
    id: 'log',
    title: '拦截日志',
    items: [{ type: 'log', path: '_log' }]
  });

  SCHEMA.push({
    id: 'about',
    title: '关于与备份',
    items: [
      { type: 'about', path: '_about' },
      { action: 'settings.export', type: 'action', label: '导出设置 JSON' },
      { action: 'settings.import', type: 'action', label: '导入设置 JSON' },
      { action: 'settings.reset', type: 'action', label: '恢复默认设置' }
    ]
  });

  function migrate(raw) {
    var merged = CYP.util.deepMerge(clone(DEFAULTS), raw || {});
    merged.version = DEFAULTS.version;
    return merged;
  }

  /* Flat, rule-engine friendly view of one site's settings. */
  function profile(settings, siteId) {
    var s = settings && settings.sites ? settings.sites[siteId] : null;
    var g = (settings && settings.global) || DEFAULTS.global;
    if (!s) s = siteDefaults();
    var sensitivity = typeof g.sensitivity === 'number' ? g.sensitivity : 55;
    /* 档位：小 = 只认一档词（确凿），中 = 加二档，大 = 再加三档并把阈值压低。
       硬规则（广告/Bot/标记账号/NSFW/人格/AI）不受档位影响——它们本身就是
       平台给的确定性信号，不存在"弱证据"。 */
    var level = s.level === 'small' || s.level === 'large' ? s.level : 'medium';
    var maxTier = level === 'small' ? 1 : level === 'large' ? 3 : 2;
    var baseThreshold = CYP.util.clamp(100 - sensitivity, 12, 84);
    var threshold = level === 'large'
      ? CYP.util.clamp(baseThreshold - 8, 8, 84)
      : baseThreshold;
    return {
      site: siteId,
      enabled: !!g.enabled && !!s.enabled,
      level: level,
      maxTier: maxTier,
      ads: !!s.ads,
      spam: !!s.spam,
      bots: !!s.bots,
      abuse: !!s.abuse,
      sexual: !!s.sexual,
      course: !!s.course,
      extreme: !!s.extreme,
      persona: {
        enabled: !!(s.persona && s.persona.enabled),
        tier: (s.persona && s.persona.tier) || 'brand'
      },
      politics: {
        enabled: !!(s.politics && s.politics.enabled),
        tier: (s.politics && s.politics.tier) || 2
      },
      nsfw: {
        enabled: !!(s.nsfw && s.nsfw.enabled),
        aggressiveness: (s.nsfw && s.nsfw.aggressiveness) || 'balanced'
      },
      labeled: {
        enabled: !!(s.labeled && s.labeled.enabled),
        kinds: (s.labeled && s.labeled.kinds) || []
      },
      ai: {
        enabled: !!(s.ai && s.ai.enabled),
        mode: (s.ai && s.ai.mode) || 'pattern',
        list: (s.ai && s.ai.list) || []
      },
      threshold: threshold,
      sensitivity: sensitivity,
      hideMode: s.hideMode || 'bar',
      placeholder: !!g.showPlaceholder,
      dryRun: !!g.dryRun,
      debug: !!g.debug,
      minChars: s.minChars || 0,
      skipDMs: siteId === 'discord' ? !!s.skipDMs : false,
      allowChannels: (siteId === 'discord' && s.allowChannels) || [],
      softad: s.softad || null
    };
  }

  CYP.DEFAULTS = DEFAULTS;
  CYP.PROVIDERS = PROVIDERS;
  CYP.SITE_META = SITE_META;
  CYP.SCHEMA = SCHEMA;
  CYP.migrateSettings = migrate;
  CYP.profile = profile;
  CYP.siteDefaults = siteDefaults;
})();
