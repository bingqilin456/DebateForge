export const siteConfig = {
  brand: {
    nameZh: '思弈阁',
    nameEn: 'DebateForge',
    seal: '弈',
    tagline: '让思想在交锋中不断进化',
    subtitle:
      '告别顺着你说的 AI 问答机。与有立场、敢反驳的多智能体辩手进行四轮流式实战，实时获得逐句逻辑批注、多模型裁判团五维复盘与针对性弱点排雷。',
    versionLabel: 'EDITION 2.0 · GO + EINO + VUE 3',
  },
  links: {
    liveDemo: 'https://47.107.181.100/',
    github: 'https://github.com/bingqilin456/DebateForge',
    githubIssues: 'https://github.com/bingqilin456/DebateForge/issues',
  },
  author: {
    nickname: '冰淇淋',
    handle: 'bingqilin456',
    role: '软件工程专业 · 全栈与 AI 工程方向',
    email: '3566165112@qq.com',
    githubAccounts: [
      {
        role: '创作者 · GitHub',
        handle: 'bingqilin456',
        url: 'https://github.com/bingqilin456',
      },
      {
        role: '协作者 · GitHub',
        handle: 'Ixiuuu',
        url: 'https://github.com/Ixiuuu',
      },
    ],
    storyTitle: '为什么打造「思弈阁」？',
    storyParagraphs: [
      '平时练辩论或准备技术答辩，很难随时找到一位逻辑严密、又愿意逐句挑刺的陪练；而常见大模型对话往往过于迎合提问者，缺少真正的对抗张力。',
      '因此我用 Go + CloudWeGo Eino 做了「思弈阁」：把 AI 拆成有立场的辩手、会挑逻辑漏洞的教练和独立打分的多模型裁判团——既让每一场交锋都像真实辩论赛场一样紧凑有张力，也把幂等流式传输、数据库迁移、BYOK 加密与全栈自动化测试完整落到真实工程里。',
    ],
    skills: [
      'Go 1.27',
      'CloudWeGo Eino',
      'Gin / GORM',
      'MySQL 8',
      'Vue 3 / TypeScript',
      'Vite',
      'SSE Streaming',
      'Multi-Agent',
      'Playwright E2E',
    ],
  },
  metrics: [
    {
      value: 33,
      suffix: '份',
      label: '数据库迁移脚本',
      en: 'MYSQL MIGRATIONS',
      detail: '33 份 MySQL 版本迁移脚本，表结构变更清晰可追溯',
    },
    {
      value: 188,
      suffix: '个',
      label: '自动化测试文件',
      en: 'AUTOMATED TESTS',
      detail: '121 个 Go 测试 + 50 个前端单测 + 17 个端到端测试',
    },
    {
      value: 90,
      suffix: 's',
      label: '防重超时保护',
      en: 'REQUEST LOCK',
      detail: '防重复提交 + 90 秒超时锁，写入数据库后才结束推送',
    },
    {
      value: 5,
      suffix: '类',
      label: '智能行内批注',
      en: 'INLINE ANNOTATIONS',
      detail: '按 Unicode 字符精准定位原文，中英文高亮不错位',
    },
  ],
} as const
