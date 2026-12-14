/* Tiered lexicons. Tier 1 = unambiguous (one hit is enough given the category
   weight), tier 2 = likely, tier 3 = weak/contextual. Weights live in rules.js:
   keeping data and scoring apart lets the options page edit terms without
   touching the decision logic.
   These lists are filter data, not judgements: a term present here is a signal,
   never a verdict on its own. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});

  var AD_LABELS = [
    'ad', 'ads', 'promoted', 'sponsored', 'sponsorisé', 'anzeige', 'werbung',
    'advertisement', 'paid partnership', 'partner content',
    '广告', '推广', '赞助', '品牌赞助', '付费推广', '商业推广', 'promotion',
    'プロモーション', '광고', 'publicidad'
  ];

  /* Account-badge phrases. Matched as whole words / exact phrases because these
     strings are short and appear inside ordinary sentences otherwise. */
  var ACCOUNT_LABELS = {
    parody: ['parody account', 'parody', 'parodie', '模仿账号', '戏仿账号', '高仿账号', '山寨账号'],
    commentary: ['commentary account', 'commentary', 'kommentar', '评论账号', '时评账号', '点评账号'],
    fan: ['fan account', 'fan page', '粉丝账号', '应援账号', '站姐账号'],
    automated: ['automated account', 'automated', 'automation', '自动化账号', '自动发布', '自动转发'],
    bot: ['bot account', 'automated bot', 'bot', '机器人账号', '机器人', 'bot标记']
  };

  var SENSITIVE_MARKERS = [
    'the following media includes potentially sensitive content',
    'this post contains sensitive content',
    'potentially sensitive content',
    'sensitive content',
    'content warning',
    'nsfw',
    'possibly sensitive',
    '可能包含敏感内容',
    '此媒体可能包含敏感内容',
    '敏感内容',
    '内容警告',
    '成人内容',
    '查看内容',
    'show content',
    '显示内容'
  ];

  var SPAM = {
    t1: [
      '加我微信', '加微信', '加vx', '加v信', '微信同号', '私信我领取', '私我', '扣1', '点击主页',
      '主页有惊喜', '看我简介', '看简介', '联系方式在主页', '日入过万', '月入过万', '躺赚', '稳赚不赔',
      '带单', '荐股', '内部消息', '老师带单', '导师带单', '兼职刷单', '刷单返利', '返利', '撸羊毛',
      '空投', '空投資格', '免费领', '免费送', '0元购', '砍一刀', '助力一下', '代刷', '代下',
      '网赚', '引流', '涨粉', '刷粉', '买粉', '互关', '互助', '涨粉神器', '粉丝推广',
      'follow back', 'f4f', 'l4l', 'follow4follow', 'dm me', 'dm for', 'check my bio',
      'link in bio', 'link in my bio', 'free money', 'guaranteed profit', 'guaranteed returns',
      'passive income', 'signal group', 'trading signals', 'airdrop', 'presale', '100x',
      'pump', 'buy now', 'join my telegram', 'whatsapp me', 'crypto giveaway', 'investment plan'
    ],
    t2: [
      '赚钱', '副业', '兼职', '引流款', '福利', '低价', '限时', '折扣码', '优惠码', '内部渠道',
      '一手货源', '代理', '招代理', '加盟', '注册送', '首充', '充值优惠', '私聊', '戳我',
      'promo code', 'discount code', 'affiliate', 'referral', 'earn money', 'make money online',
      'work from home', 'side hustle', 'forex', 'binary options', 'usdt', 'bitcoin', 'eth',
      'nft drop', 'whitelist spot', 'degen', 'alpha call'
    ],
    linkShorteners: ['t.cn', 'bit.ly', 'tinyurl.com', 'cutt.ly', 'rebrand.ly', 'is.gd', 'shorturl', 't.ly', 'rb.gy', 'ow.ly'],
    promoHosts: ['t.me', 'wa.me', 'chat.whatsapp.com', 'discord.gg', 'linktr.ee', 'beacons.ai']
  };

  var SCAM = {
    t1: [
      'free nitro', 'nitro gift', 'steam gift', 'free robux', 'free v-bucks', 'v-bucks',
      'double your bitcoin', 'double your crypto', 'connect your wallet', 'validate your wallet',
      'click here to claim', 'you have been selected', 'claim your prize', 'steamcommunity.com/gift',
      '免费领点券', '免费领皮肤', '免费送皮肤', '代充', '低价点券', '账号出售', '首充就送',
      '点击领取', '领取福利', '恭喜中奖', '中奖通知'
    ],
    t2: [
      'giveaway', 'gift for you', 'prize', 'wallet connect', 'mint pass', 'seed phrase',
      'recovery phrase', 'verify account', 'mod application', 'support ticket', 'ticket open',
      'free skin', 'cheap coins', 'gift card', '转卖', '低价出售', '中介担保', '担保交易'
    ]
  };

  var ABUSE = {
    t1: [
      '傻逼', '傻b', '沙比', '煞笔', '傻叉', '脑残', '智障', '弱智', '废物', '狗东西', '狗杂种',
      '畜生', '杂种', '贱人', '贱货', '婊子', '荡妇', '去死', '死全家', '你妈死了', '尼玛死了',
      '草泥马', '操你妈', '日你妈', '滚你妈', '断子绝孙', '全家暴毙', '找死', '弄死你',
      'fuck you', 'motherfucker', 'faggot', 'nigger', 'retard', 'kill yourself', 'kys',
      'cunt', 'whore', 'slut', 'piece of shit', 'dumbass', 'dipshit', 'go die', 'choke on'
    ],
    t2: [
      '蠢货', '白痴', '蠢猪', '蠢驴', '饭桶', '垃圾人', '人渣', '骗子', '恶心人', '有病',
      '神经病', '疯狗', '舔狗', '狗腿子', '阴阳人', '键盘侠', '杠精', '装逼', '恶心',
      'idiot', 'moron', 'stupid', 'clown', 'loser', 'pathetic', 'garbage human', 'trash',
      'troll', 'shill', 'snowflake', 'crybaby', 'moron', 'imbecile'
    ],
    t3: [
      '洗地', '带节奏', '引战', '挑事', '对线', '人身攻击', '骂人', '造谣', '撒谎', '阴阳怪气',
      'stfu', 'gtfo', 'cope', 'seethe', 'ratio', 'bad take', 'cry more'
    ]
  };

  var SEXUAL = {
    t1: [
      '裸聊', '约炮', '一夜情', '做爱', '性交', '口交', '肛交', '自慰', '巨乳', '爆乳', '露点',
      '无码', '三级片', 'a片', '黄色网站', '成人视频', '裸体', '大尺度', '涩涩', '足交', '调教',
      '母狗', '骚货', '淫荡', '发情', '打炮', '内射', '潮吹', '射精', '阴茎', '阴道', '妓女',
      '卖淫', '嫖娼', '援交', '福利姬', '擦边视频', '色情', '情色',
      'porn', 'porno', 'hentai', 'nsfw', 'onlyfans', 'nudes', 'naked', 'sex tape',
      'blowjob', 'cumshot', 'creampie', 'anal', 'milf', 'camgirl', 'escort', 'xxx',
      'sex chat', 'sexting'
    ],
    t2: [
      '性感', '诱惑', '胸部', '屁股', '私密', '撩人', '嫩模', '露肉', '真空', '情趣内衣',
      '床上', '呻吟', '湿了', '硬了', '舔', '骚', '肉感', '事业线',
      'sexy', 'hot girls', 'thicc', 'booty', 'cleavage', 'lingerie', 'fetish', 'seduce',
      'horny', 'bdsm', 'nsfw art', 'lewd'
    ]
  };

  var POLITICS = {
    t1: [
      '支那', '屠支', '杀光支那', '灭族', '种族清洗', '劣等民族', '劣等种族', '应该灭绝',
      '死绝', '驱逐全部', '杀光中国人', '杀光黑人', '杀光犹太人',
      'ethnic cleansing', 'white genocide', 'gas the', 'kill all', 'subhuman', 'exterminate'
    ],
    t2: [
      /* 键政实体：人物、事件、机构。单个实体不足以定性（历史/新闻内容也会提到），
         两个以上实体、或实体+话术组合才触发。 */
      '中共', '共产党', '党史', '党国', '一党专政', '毛泽东', '邓小平', '周恩来', '林彪',
      '四人帮', '江青', '文革', '文化大革命', '六四', '八九', '天安门事件', '习近平',
      '江泽民', '胡锦涛', '温家宝', '李克强', '大跃进', '反右', '红卫兵', '上山下乡',
      '中南海', '政治局', '常委', '党代会', '两会', '国民党', '民进党', '台独', '港独',
      '疆独', '藏独', '法轮功', '异议人士', '政治犯', '独裁', '专政', '洗脑', '铁幕',
      '白色恐怖', '政治迫害', '大清洗', '肃反', '镇反', '颜色革命', '颠覆国家', '煽动颠覆',
      '言论审查', '网络审查', '防火墙', '翻墙', '政论', '论政', '时政',
      /* 键政话术：把「观点」包装成「揭露真相」的那套修辞 */
      '丧心病狂', '揭秘', '内幕', '细思极恐', '不敢说', '删帖', '封杀', '河蟹', '大棋',
      '赢麻', '输麻', '破防', '绷不住', '懂的都懂', '背后真相', '实锤', '打脸', '洗地',
      '带节奏', '跪舔', '崇洋媚外', '精日', '精美', '恨国', '爱国贼', '夹带私货',
      '上纲上线', '扣帽子', '大字报', '政确', '小粉红', '粉红蛆', '五毛', '美分党', '公知',
      '殖人', '殖蛆', '战狼', '白左', '圣母婊',
      '打拳', '田园女权', '男拳', '女拳', '政治正确', '政治斗争', '恨国', '爱国贼', '国蝻',
      '男蛆', '女蛆', '汉奸', '卖国贼', '反贼', '建制派', '左棍', '右棍', '键政', '政确',
      '舆论战', '颜色革命', '境外势力', '带路党', '跪族', '洋奴', '支黑', '粉红',
      'maga', 'woke', 'sjw', 'libtard', 'trumper', 'tankie', 'commie', 'fascist',
      'gender ideology', 'critical race theory', 'culture war', 'own the libs',
      'based and redpilled', 'soy boy', 'cuck', 'groomer', 'blue hair', 'leftist tears',
      '政治正确', '政治议题'
    ],
    t3: [
      '政治', '政府', '体制', '民主', '自由派', '保守派', '选票', '议会', '总统', '主席',
      '舆论', '审查', '封号', '言论自由', '性别', '平权', '种族', '移民', '关税', '通胀',
      '战争', '制裁', 'politics', 'political', 'government', 'election', 'senate',
      'congress', 'president', 'immigration', 'tariff', 'inflation', 'abortion',
      'israel', 'palestine', 'ukraine', 'taiwan', 'protest'
    ]
  };

  /* Selling courses / paid communities. Split from generic spam because the
     wording is fairly specific and users want to toggle it separately. */
  var COURSE = {
    t1: [
      '私教', '陪跑', '陪跑营', '训练营', '卖课', '课程链接', '报名咨询', '名额有限',
      '学费', '收徒', '带做号', '教你做号', '付费社群', '会员群', '资源包', '课件',
      '系统课', '一对一辅导', '小白也能', '三天学会', '七天学会', '0元学', '免费公开课',
      '加群领取', '扫码领取', '私信领取', '评论区扣1', '扣1领取', '资料包', '变现课',
      '副业课', '涨粉课', '剪辑课', '写作课', '运营课', '开店课', '电商课', '无货源',
      '带货训练营', '报名立减', '限时报名', '咨询老师', '加助教', '课程咨询',
      'sign up for my course', 'my course is open', 'join my mentorship'
    ],
    t2: [
      '课程', '报名', '学员', '干货', '资料', '领取', '社群', '变现', '副业', '涨粉',
      '教学', '教程', '手把手', '保姆级', '干货分享', '关注我', '收藏', '主页', '简介',
      '私信', '留言', '名额', '优惠', '拼团', '训练'
    ],
    t3: ['学习', '分享', '笔记', '经验', '方法', '技巧']
  };

  /* Polarised / extremist speech: gender war, regional slurs, hate and
     incitement. Deliberately separate from the politics lexicon — a site can be
     toxic without being political. */
  var EXTREME = {
    t1: [
      '杀光', '灭绝', '劣等', '该死的', '都该死', '该杀', '死刑起步', '开盒', '人肉搜索',
      '网暴', '灭族', '种族清洗', '驱逐出境', '滚出中国', '去死', '死全家', '畜生',
      '人渣', '不配活着', '清理门户', '斩草除根',
      'kill them all', 'should be exterminated', 'subhuman', 'deserve to die'
    ],
    t2: [
      '男宝', '普信男', '下头男', '婚驴', '娇妻', '媚男', '雌竞', '女拳', '打拳', '男拳',
      '田园女权', '绿茶婊', '捞女', '拜金女', '凤凰男', '妈宝男', '地域黑', '没一个好东西',
      '男的都', '女的都', '全网封杀', '必须严惩', '抵制到底', '恶心至极', '三观尽毁',
      '毁三观', '不是人是', '这种人就该', '建议封号', '举报到底'
    ],
    t3: ['极端', '偏激', '引战', '站队', '骂战', '撕逼', '互撕', '对立']
  };

  /* Bilibili AI-persona comment fingerprints, adapted from the widely used
     "大肥鱼" blocker: the persona is recognisable less by its name than by its
     tics — bulk @-mentions, brand words like 本鲸/主人, full-width punctuation
     and 「」 quotes. Tiers mirror that project (brand → @ → kill). */
  var PERSONA = {
    /* Account-name tokens: only matched against the author name, because 肥鱼 /
       鲸鱼 are ordinary nouns inside a comment. */
    name: ['肥鱼', '肥魚'],
    /* Strong in-text tokens: distinctive enough to fire on their own. */
    brand: ['大肥鱼', '大肥魚', '肥鱼娘', '鲸鱼娘', '鯨魚娘', '本鲸', '本鯨',
      '本肥鱼', '本肥魚', '大肥鲸', '大肥鯨'],
    /* Only counted at the 'at'/'kill' tiers — 鲸鱼 and 主人 are normal words. */
    weak: ['鲸鱼', '鯨魚', '主人'],
    killChars: ['鱼', '鲸', '鯨'],
    punctuation: /[：；「」]|[\u2014\u2015\u2500]|--/
  };

  /* Markers of machine-generated video content. Used for the "大肥鱼" class of
     accounts: AI narration, digital humans, auto-assembled explainers. */
  var AI_CONTENT = [
    '数字人', 'ai数字人', 'ai生成', 'ai配音', 'ai绘画', 'ai漫画', 'ai视频', 'ai解说',
    'ai写作', 'ai合成', 'ai换脸', 'ai模型', 'aigc', '生成式', '智能生成', '一键生成',
    '自动生成', '机器配音', '虚拟主播', '虚拟人', 'ai主播', 'deepfake', '深度伪造',
    'ai generated', 'ai voice', 'ai art', 'ai anime'
  ];

  var AI_ACCOUNT_NAME = [
    '数字人', '虚拟人', 'ai', 'aigc', 'gpt', 'chatgpt', 'bot', '智能', '机器', '自动',
    '科技说', '科学说', '说科技', '知识局', '观察局', '视野局', '那些事', '档案局'
  ];

  /* Handle-shape heuristics for automated accounts (X, Reddit, TikTok). */
  var BOT_HANDLE = [
    /^[a-z]+\d{7,}$/,
    /bot\d*$/,
    /_bot$/,
    /^bot_/,
    /^auto[a-z]*\d+$/,
    /\d{5,}$/
  ];

  var BOT_NAME = ['bot', 'robot', '自动化', '机器人', 'official', 'news bot', 'update bot', 'alerts'];

  CYP.LEX = {
    adLabels: AD_LABELS,
    accountLabels: ACCOUNT_LABELS,
    sensitiveMarkers: SENSITIVE_MARKERS,
    spam: SPAM,
    scam: SCAM,
    abuse: ABUSE,
    sexual: SEXUAL,
    politics: POLITICS,
    course: COURSE,
    extreme: EXTREME,
    persona: PERSONA,
    aiContent: AI_CONTENT,
    aiAccountName: AI_ACCOUNT_NAME,
    botHandle: BOT_HANDLE,
    botName: BOT_NAME,
    /* Copy shown in the placeholder bar. */
    reasons: {
      ad: '广告 / 推广',
      spam: '垃圾信息',
      scam: '疑似诈骗',
      bot: '机器人内容',
      labeled: '被标记账号',
      nsfw: '敏感内容',
      abuse: '辱骂攻击',
      sexual: '色情内容',
      politics: '政治引战',
      ai: 'AI 量产账号',
      course: '卖课推广',
      extreme: '极端言论',
      persona: 'AI 人格刷评',
      author: '作者黑名单',
      learned: '已学习屏蔽',
      manual: '手动屏蔽',
      generic: '规则命中'
    }
  };
})();
