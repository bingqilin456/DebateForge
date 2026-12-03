<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { Activity, Bot, GitBranch, Play, RotateCcw, Sparkles, Swords } from 'lucide-vue-next'

type AnnotationType = 'strength' | 'fallacy' | 'evidence' | 'ai_weakness' | 'ai_threat'

interface DemoAnnotation {
  id: string
  speechId: string
  type: AnnotationType
  quote: string
  roundLabel: string
  diagnosis: string
  suggestion: string
  codepointRange: string
}

interface DemoSpeech {
  id: string
  roundIndex: number
  speaker: 'pro' | 'con'
  roleLabel: string
  time: string
  text: string
}

interface DemoRound {
  index: number
  code: string
  name: string
  proMomentum: number
  proSpeech: DemoSpeech
  conSpeech: DemoSpeech
}

interface DemoMotion {
  id: string
  tag: string
  title: string
  proStance: string
  conStance: string
  aiStyle: string
  rounds: DemoRound[]
  annotations: DemoAnnotation[]
  clashNodes: { axis: string; proPoint: string; conPoint: string }[]
}

const annotationMeta: Record<AnnotationType, { label: string; short: string; cls: string }> = {
  strength: { label: '我方亮点', short: '亮点', cls: 'tag--strength' },
  fallacy: { label: '我方漏洞', short: '漏洞', cls: 'tag--fallacy' },
  evidence: { label: '论据补强', short: '论据', cls: 'tag--evidence' },
  ai_weakness: { label: '敌方破绽', short: '破绽', cls: 'tag--ai_weakness' },
  ai_threat: { label: '敌方杀招', short: '杀招', cls: 'tag--ai_threat' },
}

const motions: DemoMotion[] = [
  {
    id: 'general-vs-specialist',
    tag: '辩题 1 · AI 教育',
    title: 'AI 时代，通用通识教育是否比垂直专业教育更具不可替代性？',
    proStance: '正方 · 人类辩手',
    conStance: '反方 · AI 学院逻辑派',
    aiStyle: '学院逻辑派 · ELO 1680',
    rounds: [
      {
        index: 0,
        code: 'R1',
        name: '立论',
        proMomentum: 52,
        proSpeech: {
          id: 'm1-r1-pro',
          roundIndex: 0,
          speaker: 'pro',
          roleLabel: '正方（你）· 一辩立论',
          time: '00:42',
          text: '大模型正以季度为单位压缩单一技能的半衰期。当代码编写与常规检索皆可秒级完成，真正不可替代的不是背诵工具手册，而是跨学科提问与价值判断的元能力。甚至可以断言，五年内绝大多数垂直专业岗位都将彻底失去独立存在价值，因此高等教育必须全面转向通识培养。',
        },
        conSpeech: {
          id: 'm1-r1-con',
          roundIndex: 0,
          speaker: 'con',
          roleLabel: '反方（AI）· 一辩立论',
          time: '01:08',
          text: '对方把“流程自动化”等同于“专业消亡”，这是一次隐蔽的概念偷换。AI 能力越强，越需要深耕临床医学、芯片架构与司法实务的专家来兜底“最后一公里的责任与验真”。缺乏专业纵深的批判性思维只是无源之水；正因如此，所有通识教育最终都只是浅尝辄止的泛泛而谈。',
        },
      },
      {
        index: 1,
        code: 'R2',
        name: '攻辩',
        proMomentum: 55,
        proSpeech: {
          id: 'm1-r2-pro',
          roundIndex: 1,
          speaker: 'pro',
          roleLabel: '正方（你）· 二辩攻辩',
          time: '01:49',
          text: '请问对方辩友：把形式逻辑、科学方法论与伦理学训练贬低为“泛泛而谈”，这是否是在用稻草人定义替自己开脱？在多学科 AI 医疗伦理审查中，仅懂单一算法的工程师根本无法权衡生命权与公平性，恰恰需要通识视野来定义“什么问题值得被解决”。',
        },
        conSpeech: {
          id: 'm1-r2-con',
          roundIndex: 1,
          speaker: 'con',
          roleLabel: '反方（AI）· 二辩攻辩',
          time: '02:16',
          text: '我方尊重方法论价值，但请正方正面回答：如果审查者连模型梯度偏差与临床病理指标都看不懂，他连“问题是否真实存在”都无法发现，又何谈定义问题？没有垂直专业作为地基，伦理判断只能沦为脱离现实的口号。',
        },
      },
      {
        index: 2,
        code: 'R3',
        name: '自由交锋',
        proMomentum: 51,
        proSpeech: {
          id: 'm1-r3-pro',
          roundIndex: 2,
          speaker: 'pro',
          roleLabel: '正方（你）· 自由交锋',
          time: '02:54',
          text: '对方忽略了 AI 本身正在成为“专业知识拉平器”。今天一名具备扎实通识与提问框架的复合研究者，可以在 AI 辅助下快速跨过陌生领域的术语壁垒；相反，只会单一细分操作、却缺乏系统迁移能力的专才，才是最先被模型吞噬的群体。',
        },
        conSpeech: {
          id: 'm1-r3-con',
          roundIndex: 2,
          speaker: 'con',
          roleLabel: '反方（AI）· 自由交锋',
          time: '03:20',
          text: '恰恰相反！模型在非分布样本（OOD）和边界故障上频频产生高置信度幻觉。此时拉平的只是“及格线以下的表层信息”，真正决定系统生死的恰恰是那 1% 的高阶专业直觉——这正是专业壁垒反而被放大的铁证。',
        },
      },
      {
        index: 3,
        code: 'R4',
        name: '结辩',
        proMomentum: 54,
        proSpeech: {
          id: 'm1-r4-pro',
          roundIndex: 3,
          speaker: 'pro',
          roleLabel: '正方（你）· 四辩结辩',
          time: '03:58',
          text: '纵观全场，我们并非否定专业深度，而是追问“面对剧烈演化的 AI 时代，哪种底层能力更能穿越周期”。工具与细分规范每三年就会洗牌，唯有通识教育所塑造的批判框架、跨界连接力与价值罗盘，能让人始终驾驭技术而非沦为技术的附庸。',
        },
        conSpeech: {
          id: 'm1-r4-con',
          roundIndex: 3,
          speaker: 'con',
          roleLabel: '反方（AI）· 四辩结辩',
          time: '04:24',
          text: '当技术日益精密，社会最稀缺的从来不是宏大叙事，而是能为高风险决策签字兜底的专业判断。通识赋予人视野，而垂直专业赋予人辨伪与担责的硬核底气——在 AI 幻觉尚未根除的时代，垂直专业教育才是不可替代的压舱石。',
        },
      },
    ],
    annotations: [
      {
        id: 'a1',
        speechId: 'm1-r1-pro',
        type: 'strength',
        quote: '跨学科提问与价值判断的元能力',
        roundLabel: 'R1 立论 · 正方',
        diagnosis: '精准锚定大模型的能力边界——模型擅长求解已定义问题，而定义问题与价值排序属于高阶人类元能力，立论站位极高。',
        suggestion: '后续可顺势补入“问题定义权 = 价值判断权”的因果链，锁死正方核心判准。',
        codepointRange: '[55, 69)',
      },
      {
        id: 'a2',
        speechId: 'm1-r1-pro',
        type: 'fallacy',
        quote: '五年内绝大多数垂直专业岗位都将彻底失去独立存在价值',
        roundLabel: 'R1 立论 · 正方',
        diagnosis: '存在“绝对化断言”漏洞，给了反方用临床医学、司法实务等高责任岗位反杀的现成靶子。',
        suggestion: '改为“标准化执行层面的专业壁垒正在被大幅稀释”，保留锋芒同时不留口实。',
        codepointRange: '[78, 102)',
      },
      {
        id: 'a3',
        speechId: 'm1-r1-con',
        type: 'ai_threat',
        quote: '兜底“最后一公里的责任与验真”',
        roundLabel: 'R1 立论 · AI 反方',
        diagnosis: '反方一辩的核心杀招！直接把战场拉向“AI 幻觉验真与责任主体”，精准戳中正方落地软肋。',
        suggestion: '二辩必须正面拆解：区分“技术验真”与“价值校准”，指出单一学科专家同样存在系统盲区。',
        codepointRange: '[52, 67)',
      },
      {
        id: 'a4',
        speechId: 'm1-r1-con',
        type: 'ai_weakness',
        quote: '所有通识教育最终都只是浅尝辄止的泛泛而谈',
        roundLabel: 'R1 立论 · AI 反方',
        diagnosis: 'AI 在收尾处触发了典型的“稻草人谬误”，把通识教育矮化为浅层科普，忽视了逻辑学与方法论深度。',
        suggestion: '立刻抓此句反攻：追问逻辑推理与伦理框架是否属于“泛泛而谈”。',
        codepointRange: '[95, 115)',
      },
      {
        id: 'a5',
        speechId: 'm1-r2-pro',
        type: 'evidence',
        quote: '多学科 AI 医疗伦理审查',
        roundLabel: 'R2 攻辩 · 正方',
        diagnosis: '切入场景极佳，但停留在抽象指称；补入真实医疗分诊算法偏见案例会让说服力成倍放大。',
        suggestion: '补充“算法因历史样本偏差低估特定人群风险，需统计学、医学与伦理学协同纠偏”的实证。',
        codepointRange: '[47, 59)',
      },
      {
        id: 'a6',
        speechId: 'm1-r3-con',
        type: 'ai_threat',
        quote: '非分布样本（OOD）和边界故障上频频产生高置信度幻觉',
        roundLabel: 'R3 自由交锋 · AI 反方',
        diagnosis: '反方引入工程级概念（OOD 泛化与高置信度幻觉），有效拆解了正方“AI 拉平专业门槛”的论点。',
        suggestion: '结辩可回击：正因边界故障频发，才更需要懂多领域交互影响的通识型架构师统筹防线。',
        codepointRange: '[10, 36)',
      },
      {
        id: 'a7',
        speechId: 'm1-r4-pro',
        type: 'strength',
        quote: '工具与细分规范每三年就会洗牌，唯有通识教育所塑造的批判框架、跨界连接力与价值罗盘',
        roundLabel: 'R4 结辩 · 正方',
        diagnosis: '收束极为稳健：承认专业价值的同时，用“时间周期”作为更高维判准，成功完成价值升华。',
        suggestion: '若在结尾回应一次反方的“签字兜底”论点，可形成完全无懈可击的闭环。',
        codepointRange: '[52, 91)',
      },
    ],
    clashNodes: [
      {
        axis: '判准之争：何为“不可替代性”？',
        proPoint: '穿越技术周期的提问力与价值排序能力',
        conPoint: '高风险场景下的模型验真与签字兜底权',
      },
      {
        axis: 'AI 是否拉平了专业壁垒？',
        proPoint: 'AI 充当术语拉平器，放大复合通才的跨界杠杆',
        conPoint: '仅拉平及格线以下信息，OOD 边界反而放大专家壁垒',
      },
      {
        axis: '通识教育的定义争夺',
        proPoint: '形式逻辑、科学方法论与伦理框架的深度训练',
        conPoint: '若脱离垂直领域地基，容易沦为脱离现实的口号',
      },
    ],
  },
  {
    id: 'algo-public-sphere',
    tag: '辩题 2 · 公共传播',
    title: '算法推荐是在拓宽还是在窄化公共讨论空间？',
    proStance: '正方 · 人类辩手',
    conStance: '反方 · AI 犀利攻辩派',
    aiStyle: '犀利攻辩派 · ELO 1720',
    rounds: [
      {
        index: 0,
        code: 'R1',
        name: '立论',
        proMomentum: 53,
        proSpeech: {
          id: 'm2-r1-pro',
          roundIndex: 0,
          speaker: 'pro',
          roleLabel: '正方（你）· 一辩立论',
          time: '00:39',
          text: '在传统守门人时代，普通人的声音很难跨过编辑部门槛。算法推荐通过低成本长尾分发，让冷门议题与基层声音获得了前所未有的可见度，这是公共讨论入口结构性的拓宽。',
        },
        conSpeech: {
          id: 'm2-r1-con',
          roundIndex: 0,
          speaker: 'con',
          roleLabel: '反方（AI）· 一辩立论',
          time: '01:05',
          text: '流量可见度绝不等于公共讨论！算法的目标函数是停留时长与情绪唤醒，而不是达成共识。当系统持续将极端对立推上首页、把温和理性折叠到底部，我们得到的不是公共广场，而是彼此咆哮的回音壁。',
        },
      },
      {
        index: 1,
        code: 'R2',
        name: '攻辩',
        proMomentum: 50,
        proSpeech: {
          id: 'm2-r2-pro',
          roundIndex: 1,
          speaker: 'pro',
          roleLabel: '正方（你）· 二辩攻辩',
          time: '01:44',
          text: '回音壁并非算法发明，纸媒时代人们同样只订阅迎合立场的报纸。实证研究表明用户在算法流中偶然接触异质观点的概率反而更高，对方是否把商业 KPI 的恶果强行算在了推荐算法本身头上？',
        },
        conSpeech: {
          id: 'm2-r2-con',
          roundIndex: 1,
          speaker: 'con',
          roleLabel: '反方（AI）· 二辩攻辩',
          time: '02:11',
          text: '请正方注意：在现实平台中，推荐系统就是为了商业留存而训练的，脱离商业目标空谈“理想态纯净算法”毫无现实意义。哪怕偶然刷到异质观点，在 15 秒短视频节奏下也只会激发本能抵触，而非理性思辨。',
        },
      },
      {
        index: 2,
        code: 'R3',
        name: '自由交锋',
        proMomentum: 54,
        proSpeech: {
          id: 'm2-r3-pro',
          roundIndex: 2,
          speaker: 'pro',
          roleLabel: '正方（你）· 自由交锋',
          time: '02:51',
          text: '您只盯住了娱乐短视频，却选择性忽略了知识社区、播客与学术聚合平台。正是协同过滤与语义召回，让深度长文与小众政策讨论精准找到了真正关心它的讨论者，否则这些议题早已被大众媒体的头版淹没。',
        },
        conSpeech: {
          id: 'm2-r3-con',
          roundIndex: 2,
          speaker: 'con',
          roleLabel: '反方（AI）· 自由交锋',
          time: '03:17',
          text: '把关心同一小众议题的人聚在一起，叫“垂直兴趣圈层”，不叫“公共讨论空间”！公共空间的核心特征是不同阶层、不同立场的陌生人被迫共享同一套议程，而千人千面恰恰瓦解了社会共同议程。',
        },
      },
      {
        index: 3,
        code: 'R4',
        name: '结辩',
        proMomentum: 52,
        proSpeech: {
          id: 'm2-r4-pro',
          roundIndex: 3,
          speaker: 'pro',
          roleLabel: '正方（你）· 四辩结辩',
          time: '03:55',
          text: '公共空间从来不是靠少数媒体“强迫所有人看同一版头条”制造出来的虚假共识。算法让表达权真正下沉、让多元议题免于失声——只要通过算法透明与多样性权重持续治理，它正在史无前例地拓宽公共讨论的疆界。',
        },
        conSpeech: {
          id: 'm2-r4-con',
          roundIndex: 3,
          speaker: 'con',
          roleLabel: '反方（AI）· 四辩结辩',
          time: '04:22',
          text: '拓宽的是情绪宣泄的流量入口，窄化的却是跨立场对话的公共耐心。当每个人都活在为自己量身定制的信息流里，公共讨论失去了共同的事实锚点，这正是算法推荐对公共空间最隐蔽的窄化。',
        },
      },
    ],
    annotations: [
      {
        id: 'b1',
        speechId: 'm2-r1-pro',
        type: 'strength',
        quote: '低成本长尾分发，让冷门议题与基层声音获得了前所未有的可见度',
        roundLabel: 'R1 立论 · 正方',
        diagnosis: '从“媒介门槛史”切入，用历史纵深对比传统守门人与算法长尾，立论根基扎实。',
        suggestion: '可追问反方：没有算法分发前，弱势群体的地方议题靠什么进入全国视野？',
        codepointRange: '[38, 67)',
      },
      {
        id: 'b2',
        speechId: 'm2-r1-con',
        type: 'ai_threat',
        quote: '算法的目标函数是停留时长与情绪唤醒，而不是达成共识',
        roundLabel: 'R1 立论 · AI 反方',
        diagnosis: '直击商业底层优化目标，从工程逻辑拆解推荐系统天然奖赏极化内容，极具穿透力。',
        suggestion: '需区分“协同过滤机制”与“平台短期留存指标”，并引入探索-利用多样性机制回应。',
        codepointRange: '[13, 37)',
      },
      {
        id: 'b3',
        speechId: 'm2-r2-pro',
        type: 'evidence',
        quote: '实证研究表明用户在算法流中偶然接触异质观点的概率反而更高',
        roundLabel: 'R2 攻辩 · 正方',
        diagnosis: '引入实证视角很有辩论意识，但缺少具体研究来源，容易被质疑“口说无凭”。',
        suggestion: '可补入《Science》或牛津路透研究院关于算法跨圈曝光的实证口径。',
        codepointRange: '[31, 59)',
      },
      {
        id: 'b4',
        speechId: 'm2-r3-con',
        type: 'ai_threat',
        quote: '千人千面恰恰瓦解了社会共同议程',
        roundLabel: 'R3 自由交锋 · AI 反方',
        diagnosis: '非常漂亮的辩题定义升维：区分“垂直兴趣圈层”与“共享共同议程的公共空间”。',
        suggestion: '结辩正面质疑“单一头版强迫同步”的合法性，重新定义现代多元公共广场。',
        codepointRange: '[67, 82)',
      },
      {
        id: 'b5',
        speechId: 'm2-r2-con',
        type: 'ai_weakness',
        quote: '在 15 秒短视频节奏下也只会激发本能抵触',
        roundLabel: 'R2 攻辩 · AI 反方',
        diagnosis: '反方悄悄把“所有算法推荐”偷换成了“15 秒短视频”，存在典型的以偏概全破绽。',
        suggestion: '立即举知识社区、播客与长文聚合平台的反例，扩大战场范围。',
        codepointRange: '[58, 77)',
      },
    ],
    clashNodes: [
      {
        axis: '准入门槛 vs 共同议程',
        proPoint: '打破守门人垄断，基层与小众议题得以发声',
        conPoint: '千人千面瓦解社会共同议程，只剩兴趣孤岛',
      },
      {
        axis: '机制本身 vs 商业 KPI',
        proPoint: '语义召回与多样性权重可服务深度知识讨论',
        conPoint: '现实平台普遍围绕停留时长优化，情绪极化难以避免',
      },
    ],
  },
]

const motionIdx = ref(0)
const currentRoundIdx = ref(0) // Start at Round 1 so BOTH Pro & Con立论 are visible immediately!
const rightTab = ref<'coach' | 'clash' | 'stream'>('coach')
const selectedAnnoId = ref<string>('a3')
const streamingText = ref('')
const isStreaming = ref(false)
const feedEl = ref<HTMLElement | null>(null)
const commentaryEl = ref<HTMLElement | null>(null)
let streamTimer: number | null = null

const currentMotion = computed(() => motions[motionIdx.value])
const visibleRounds = computed(() =>
  currentMotion.value.rounds.slice(0, currentRoundIdx.value + 1),
)

const latestConSpeech = computed(() => {
  const rounds = visibleRounds.value
  return rounds[rounds.length - 1]?.conSpeech || null
})

const availableAnnotations = computed(() => {
  const visibleSpeechIds = new Set<string>()
  for (const r of visibleRounds.value) {
    visibleSpeechIds.add(r.proSpeech.id)
    visibleSpeechIds.add(r.conSpeech.id)
  }
  return currentMotion.value.annotations.filter((a) => visibleSpeechIds.has(a.speechId))
})

const selectedAnnotation = computed(() => {
  return (
    availableAnnotations.value.find((a) => a.id === selectedAnnoId.value) ||
    availableAnnotations.value[0] ||
    null
  )
})

const proMomentum = computed(() => {
  const roundBase = currentMotion.value.rounds[currentRoundIdx.value]?.proMomentum ?? 50
  if (!selectedAnnotation.value) return roundBase
  if (
    selectedAnnotation.value.type === 'strength' ||
    selectedAnnotation.value.type === 'ai_weakness'
  ) {
    return Math.min(62, roundBase + 3)
  }
  if (
    selectedAnnotation.value.type === 'fallacy' ||
    selectedAnnotation.value.type === 'ai_threat'
  ) {
    return Math.max(38, roundBase - 3)
  }
  return roundBase
})

const telemetryLogs = computed(() => [
  {
    ts: '00.03s',
    tag: 'CHECK',
    msg: `第 ${currentRoundIdx.value + 1} 轮请求校验通过 · 版本 v${currentRoundIdx.value + 1}`,
  },
  {
    ts: '00.11s',
    tag: 'EINO',
    msg: `加载 AI 对手：${currentMotion.value.aiStyle}`,
  },
  {
    ts: '00.27s',
    tag: 'SSE',
    msg: isStreaming.value
      ? 'AI 正在流式生成回应...'
      : 'AI 回应接收完成 · 内容完整',
  },
  {
    ts: '00.58s',
    tag: 'COACH',
    msg: `AI 教练已生成 ${availableAnnotations.value.length} 条行内批注`,
  },
  {
    ts: '00.69s',
    tag: 'SAVE',
    msg: '数据库写入完成 → 通知前端结束本轮推送',
  },
])

interface TextSegment {
  text: string
  anno?: DemoAnnotation
}

function segmentSpeech(speech: DemoSpeech, rawText: string): TextSegment[] {
  const annos = currentMotion.value.annotations.filter((a) => a.speechId === speech.id)
  if (!annos.length) return [{ text: rawText }]

  const matches: { start: number; end: number; anno: DemoAnnotation }[] = []
  for (const anno of annos) {
    const idx = rawText.indexOf(anno.quote)
    if (idx !== -1) {
      matches.push({ start: idx, end: idx + anno.quote.length, anno })
    }
  }
  matches.sort((a, b) => a.start - b.start)

  const result: TextSegment[] = []
  let cursor = 0
  for (const m of matches) {
    if (m.start < cursor) continue
    if (m.start > cursor) {
      result.push({ text: rawText.slice(cursor, m.start) })
    }
    result.push({ text: rawText.slice(m.start, m.end), anno: m.anno })
    cursor = m.end
  }
  if (cursor < rawText.length) {
    result.push({ text: rawText.slice(cursor) })
  }
  return result
}

function stopStreaming() {
  if (streamTimer !== null) {
    window.clearInterval(streamTimer)
    streamTimer = null
  }
  isStreaming.value = false
}

function playStreamForLatestCon() {
  stopStreaming()
  const target = latestConSpeech.value
  if (!target) return

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (prefersReduced) {
    streamingText.value = target.text
    isStreaming.value = false
    return
  }

  const chars = Array.from(target.text)
  let pos = 0
  streamingText.value = ''
  isStreaming.value = true

  streamTimer = window.setInterval(() => {
    pos = Math.min(chars.length, pos + 4)
    streamingText.value = chars.slice(0, pos).join('')
    if (pos >= chars.length) {
      stopStreaming()
    }
  }, 22)
}

function getSpeechDisplayText(speech: DemoSpeech): string {
  if (latestConSpeech.value && speech.id === latestConSpeech.value.id && isStreaming.value) {
    return streamingText.value
  }
  return speech.text
}

function selectRound(idx: number) {
  currentRoundIdx.value = idx
  playStreamForLatestCon()
  const round = currentMotion.value.rounds[idx]
  if (round) {
    // Consistently prefer Con's key annotation (same as initial R1 default) so desktop/mobile state stays identical
    const conAnno = availableAnnotations.value.find((a) => a.speechId === round.conSpeech.id)
    const proAnno = availableAnnotations.value.find((a) => a.speechId === round.proSpeech.id)
    const picked = conAnno || proAnno
    if (picked) selectedAnnoId.value = picked.id
  }
  nextTick(() => {
    if (feedEl.value && window.innerWidth >= 960) {
      feedEl.value.scrollTo({ top: feedEl.value.scrollHeight, behavior: 'smooth' })
    }
  })
}

function advanceRound() {
  if (currentRoundIdx.value < 3) {
    selectRound(currentRoundIdx.value + 1)
  } else {
    selectRound(0)
  }
}

function getAnnoOrder(id: string): number {
  const idx = availableAnnotations.value.findIndex((a) => a.id === id)
  return idx >= 0 ? idx + 1 : 1
}

function selectAnnotation(id: string, scrollOnMobile = false) {
  selectedAnnoId.value = id
  rightTab.value = 'coach'
  if (scrollOnMobile && window.innerWidth < 960 && commentaryEl.value) {
    nextTick(() => {
      commentaryEl.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
  }
}

watch(motionIdx, () => {
  currentRoundIdx.value = 0
  selectedAnnoId.value =
    currentMotion.value.annotations[1]?.id || currentMotion.value.annotations[0]?.id || ''
  playStreamForLatestCon()
})

onMounted(() => {
  playStreamForLatestCon()
})

onUnmounted(() => {
  stopStreaming()
})
</script>

<template>
  <div class="ledger-frame" data-reveal="delay-1">
    <!-- Compressed 2-Layer Newspaper Masthead: Layer 1 (Motions + Single-Row R1-R4 + Action) -->
    <div class="ledger-bar">
      <div class="ledger-motions" role="tablist" aria-label="切换演示议题">
        <button
          v-for="(m, idx) in motions"
          :key="m.id"
          type="button"
          role="tab"
          :aria-selected="motionIdx === idx"
          class="motion-tab"
          :class="{ 'is-active': motionIdx === idx }"
          @click="motionIdx = idx"
        >
          {{ m.tag }}
        </button>
      </div>

      <div class="stepper" role="group" aria-label="四轮标准赛制">
        <button
          v-for="r in currentMotion.rounds"
          :key="r.code"
          type="button"
          class="step-btn"
          :class="{
            'is-done': r.index < currentRoundIdx,
            'is-current': r.index === currentRoundIdx,
          }"
          @click="selectRound(r.index)"
        >
          <span class="step-code">{{ r.index < currentRoundIdx ? '✓' : r.code }}</span>
          <span class="step-name">{{ r.name }}</span>
        </button>
      </div>

      <div class="ledger-actions">
        <button
          type="button"
          class="replay-icon-btn"
          title="重播 AI 流式回应"
          aria-label="重播 AI 流式回应"
          @click="playStreamForLatestCon"
        >
          <RotateCcw :size="14" />
        </button>
        <button type="button" class="ledger-btn ledger-btn--pro" @click="advanceRound">
          <Play :size="12" />
          <span>
            {{ currentRoundIdx < 3 ? `下一轮 (R${currentRoundIdx + 2})` : '回到第 1 轮' }}
          </span>
        </button>
      </div>
    </div>

    <!-- Layer 2: Motion Title + Razor-Thin 3px Clash Hairline -->
    <div class="ledger-masthead">
      <h3 class="motion-title">{{ currentMotion.title }}</h3>

      <div class="clash-meter">
        <span class="meter-pro">正方 {{ proMomentum }}%</span>
        <div class="clash-meter__track" aria-label="正反双方气势拔河条">
          <div class="clash-meter__pro" :style="{ width: `${proMomentum}%` }" />
        </div>
        <span class="meter-con">反方 {{ 100 - proMomentum }}%</span>
      </div>
    </div>

    <!-- Main Transcript (Left) + Margin Commentary /朱批 (Right) -->
    <div class="ledger-body">
      <div class="transcript-pane">
        <div ref="feedEl" class="rounds-stream">
          <section v-for="round in visibleRounds" :key="round.code" class="round-block">
            <div class="round-divider">
              <span class="round-divider__tag">第 {{ round.index + 1 }} 轮 · {{ round.name }}</span>
              <span class="round-divider__line" />
              <span class="round-divider__pair">点击文中划线批注 [1]–[{{ availableAnnotations.length }}] 联动右侧解析</span>
            </div>

            <!-- Both Pro (LEFT-red) AND Con (RIGHT-blue) matching the top tug-of-war axis! -->
            <div class="round-pair">
              <article class="speech speech--pro">
                <header class="speech__head">
                  <span class="speech__who">{{ round.proSpeech.roleLabel }}</span>
                  <span class="speech__time">{{ round.proSpeech.time }}</span>
                </header>
                <p class="speech__text">
                  <template
                    v-for="(seg, idx) in segmentSpeech(round.proSpeech, getSpeechDisplayText(round.proSpeech))"
                    :key="idx"
                  >
                    <span
                      v-if="seg.anno"
                      role="button"
                      tabindex="0"
                      class="anno-mark"
                      :class="[
                        `anno-mark--${seg.anno.type}`,
                        { 'is-active': selectedAnnotation?.id === seg.anno.id },
                      ]"
                      @click="selectAnnotation(seg.anno.id, true)"
                      @keydown.enter.prevent="selectAnnotation(seg.anno.id, true)"
                      @keydown.space.prevent="selectAnnotation(seg.anno.id, true)"
                    >{{ seg.text }}&#8288;<sup class="anno-sup">[{{ getAnnoOrder(seg.anno.id) }}]</sup></span>
                    <template v-else>{{ seg.text }}</template>
                  </template>
                </p>
              </article>

              <article class="speech speech--con">
                <header class="speech__head">
                  <span class="speech__who">{{ round.conSpeech.roleLabel }}</span>
                  <span class="speech__time">{{ round.conSpeech.time }}</span>
                </header>
                <p class="speech__text">
                  <template
                    v-for="(seg, idx) in segmentSpeech(round.conSpeech, getSpeechDisplayText(round.conSpeech))"
                    :key="idx"
                  >
                    <span
                      v-if="seg.anno"
                      role="button"
                      tabindex="0"
                      class="anno-mark"
                      :class="[
                        `anno-mark--${seg.anno.type}`,
                        { 'is-active': selectedAnnotation?.id === seg.anno.id },
                      ]"
                      @click="selectAnnotation(seg.anno.id, true)"
                      @keydown.enter.prevent="selectAnnotation(seg.anno.id, true)"
                      @keydown.space.prevent="selectAnnotation(seg.anno.id, true)"
                    >{{ seg.text }}&#8288;<sup class="anno-sup">[{{ getAnnoOrder(seg.anno.id) }}]</sup></span>
                    <template v-else>{{ seg.text }}</template>
                  </template>
                  <span
                    v-if="latestConSpeech && round.conSpeech.id === latestConSpeech.id && isStreaming"
                    class="stream-cursor"
                    aria-hidden="true"
                    >▍</span
                  >
                </p>
              </article>
            </div>
          </section>

          <!-- Editorial Continuation Strip (eliminates R1 empty void & invites progression) -->
          <button
            v-if="currentRoundIdx < 3"
            type="button"
            class="next-round-strip"
            @click="advanceRound"
          >
            <span class="nrs-code">NEXT · R{{ currentRoundIdx + 2 }}</span>
            <span class="nrs-label">
              查看下一轮：{{ currentMotion.rounds[currentRoundIdx + 1]?.name }}（正反双方）
            </span>
            <span class="nrs-arrow">下一轮 →</span>
          </button>
          <div v-else class="next-round-strip next-round-strip--done">
            <span class="nrs-code">FINISHED</span>
            <span class="nrs-label">四轮标准赛制演示完毕（共 8 段发言）</span>
            <button type="button" class="nrs-reset" @click="selectRound(0)">回到第 1 轮 ↺</button>
          </div>
        </div>
      </div>

      <!-- Right Margin Commentary Ledger -->
      <aside ref="commentaryEl" class="commentary-pane">
        <div class="pane-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            :aria-selected="rightTab === 'coach'"
            class="pane-tab"
            :class="{ 'is-active': rightTab === 'coach' }"
            @click="rightTab = 'coach'"
          >
            <Bot :size="14" />
            <span>AI 教练批注</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="rightTab === 'clash'"
            class="pane-tab"
            :class="{ 'is-active': rightTab === 'clash' }"
            @click="rightTab = 'clash'"
          >
            <GitBranch :size="14" />
            <span>交锋图谱</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="rightTab === 'stream'"
            class="pane-tab"
            :class="{ 'is-active': rightTab === 'stream' }"
            @click="rightTab = 'stream'"
          >
            <Activity :size="14" />
            <span>流式日志</span>
          </button>
        </div>

        <!-- Tab 1: Coach Commentary -->
        <div v-if="rightTab === 'coach'" class="pane-body">
          <div class="anno-legend">
            <span v-for="(meta, key) in annotationMeta" :key="key" class="anno-legend__item">
              <i class="anno-dot" :class="`dot--${key}`" />
              <span>{{ meta.short }}</span>
            </span>
          </div>

          <div v-if="selectedAnnotation" class="coach-detail">
            <div class="coach-detail__top">
              <span class="anno-chip" :class="annotationMeta[selectedAnnotation.type].cls">
                {{ annotationMeta[selectedAnnotation.type].label }}
              </span>
              <span class="coach-cp">
                {{ selectedAnnotation.roundLabel }} · cp {{ selectedAnnotation.codepointRange }}
              </span>
            </div>

            <blockquote class="coach-quote">“{{ selectedAnnotation.quote }}”</blockquote>

            <div class="coach-section">
              <div class="coach-k">逻辑诊断</div>
              <p class="coach-v">{{ selectedAnnotation.diagnosis }}</p>
            </div>

            <div class="coach-tip">
              <div class="coach-k coach-k--gold">
                <Sparkles :size="12" />
                <span>改进建议</span>
              </div>
              <p class="coach-v">{{ selectedAnnotation.suggestion }}</p>
            </div>
          </div>

          <div class="anno-ledger">
            <div class="anno-ledger__head">
              当前批注列表（{{ availableAnnotations.length }} 条 · 点击切换）
            </div>
            <div class="anno-ledger__list">
              <button
                v-for="(anno, aIdx) in availableAnnotations"
                :key="anno.id"
                type="button"
                class="anno-row"
                :class="{ 'is-active': selectedAnnotation?.id === anno.id }"
                @click="selectAnnotation(anno.id)"
              >
                <span class="anno-num-badge">[{{ aIdx + 1 }}]</span>
                <span class="anno-chip anno-chip--sm" :class="annotationMeta[anno.type].cls">
                  {{ annotationMeta[anno.type].short }}
                </span>
                <span class="anno-row__quote">{{ anno.quote }}</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Tab 2: Clash Map -->
        <div v-else-if="rightTab === 'clash'" class="pane-body">
          <div class="clash-ledger">
            <div v-for="(node, idx) in currentMotion.clashNodes" :key="idx" class="clash-item">
              <div class="clash-item__axis">
                <Swords :size="13" />
                <span>{{ node.axis }}</span>
              </div>
              <div class="clash-item__pair">
                <div class="clash-line clash-line--pro">
                  <b>正</b>
                  <span>{{ node.proPoint }}</span>
                </div>
                <div class="clash-line clash-line--con">
                  <b>反</b>
                  <span>{{ node.conPoint }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Tab 3: SSE Telemetry -->
        <div v-else class="pane-body">
          <div class="sse-console">
            <div class="sse-console__head">
              <span>POST /api/debates/:id/turns/stream</span>
              <span class="sse-ok">200 SSE</span>
            </div>
            <div class="sse-console__rows">
              <div v-for="(log, idx) in telemetryLogs" :key="idx" class="sse-row">
                <span class="sse-ts">{{ log.ts }}</span>
                <span class="sse-tag">{{ log.tag }}</span>
                <span class="sse-msg">{{ log.msg }}</span>
              </div>
            </div>
          </div>
          <p class="sse-note">
            流式接口与普通接口共用同一套防重逻辑，确认数据写入数据库后再发结束信号，断网重连也不会丢轮次或重复扣费。
          </p>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.ledger-frame {
  background: var(--df-pure);
  border: 1px solid var(--df-ink);
  border-radius: 4px;
  overflow: hidden;
  box-shadow: 0 24px 60px -36px rgba(21, 20, 19, 0.28);
}

/* Top Bar: Compressed single unified control bar */
.ledger-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
  padding: 9px 18px;
  background: var(--df-paper-tint);
  border-bottom: 1px solid var(--df-rule);
}

.ledger-motions {
  display: flex;
  align-items: center;
  gap: 14px;
}

.motion-tab {
  position: relative;
  padding: 4px 0;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--df-muted);
  transition: color 150ms ease, border-color 150ms ease;
}

.motion-tab:hover {
  color: var(--df-ink);
}

.motion-tab.is-active {
  color: var(--df-ink);
  border-bottom-color: var(--df-pro);
}

.stepper {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--df-rule);
  border-radius: 3px;
  background: var(--df-pure);
  overflow-x: auto;
  max-width: 100%;
}

.step-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 9px;
  border: none;
  border-right: 1px solid var(--df-rule-subtle);
  background: transparent;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--df-muted);
  white-space: nowrap;
  transition: background-color 150ms ease, color 150ms ease;
}

.step-btn:last-child {
  border-right: none;
}

.step-code {
  font-family: var(--df-font-mono);
  font-size: 10px;
  font-weight: 700;
}

.step-name {
  display: none;
}

@media (min-width: 480px) {
  .step-name {
    display: inline;
  }
}

.step-btn.is-done {
  background: var(--df-jade-light);
  color: var(--df-jade);
}

.step-btn.is-current {
  background: var(--df-ink);
  color: #ffffff;
  font-weight: 600;
}

.ledger-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.replay-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 3px;
  border: 1px solid var(--df-rule);
  background: var(--df-pure);
  color: var(--df-ink);
  transition: border-color 150ms ease;
}

.replay-icon-btn:hover {
  border-color: var(--df-ink);
}

.ledger-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: 3px;
  border: 1px solid var(--df-rule);
  background: var(--df-pure);
  font-size: 12px;
  font-weight: 600;
  color: var(--df-ink);
  white-space: nowrap;
  transition: all 150ms ease;
}

.ledger-btn--pro {
  background: var(--df-pro);
  border-color: var(--df-pro);
  color: #ffffff;
}

.ledger-btn--pro:hover {
  background: var(--df-pro-dark);
  border-color: var(--df-pro-dark);
}

/* Layer 2: Compact Motion + 3px Clash Axis */
.ledger-masthead {
  padding: 13px 20px 12px;
  border-bottom: 1px solid var(--df-rule);
  background: var(--df-surface);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.motion-title {
  margin: 0;
  font-family: var(--df-font-serif);
  font-size: clamp(16.5px, 1.9vw, 20.5px);
  font-weight: 700;
  color: var(--df-ink);
  line-height: 1.35;
}

.clash-meter {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
}

.meter-pro {
  font-family: var(--df-font-mono);
  font-size: 11px;
  font-weight: 700;
  color: var(--df-pro);
  white-space: nowrap;
}

.meter-con {
  font-family: var(--df-font-mono);
  font-size: 11px;
  font-weight: 700;
  color: var(--df-con);
  white-space: nowrap;
}

.clash-meter__track {
  height: 4px;
  background: linear-gradient(90deg, rgba(29, 78, 216, 0.25), var(--df-con));
  overflow: hidden;
  border-radius: 1px;
}

.clash-meter__pro {
  height: 100%;
  background: linear-gradient(90deg, var(--df-pro), #e25f51);
  border-right: 2px solid #ffffff;
  transition: width 550ms var(--df-ease);
}

/* Body Split */
.ledger-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

@media (min-width: 960px) {
  .ledger-body {
    grid-template-columns: minmax(0, 1.55fr) minmax(320px, 0.95fr);
  }
}

.transcript-pane {
  padding: 16px 22px 22px;
  background: var(--df-pure);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

@media (min-width: 960px) {
  .transcript-pane {
    border-right: 1px solid var(--df-rule);
  }
}

.anno-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  font-size: 11.5px;
  color: var(--df-muted);
  padding-bottom: 10px;
  border-bottom: 1px solid var(--df-rule-subtle);
}

.anno-legend__label {
  font-weight: 600;
  color: var(--df-ink);
}

.anno-legend__item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.anno-dot {
  width: 11px;
  height: 5px;
  border-radius: 1px;
  display: inline-block;
}

.dot--strength {
  background: var(--df-jade);
}
.dot--fallacy {
  background: var(--df-pro);
}
.dot--evidence {
  background: var(--df-gold);
}
.dot--ai_weakness {
  background: var(--df-violet);
}
.dot--ai_threat {
  background: var(--df-con);
}

/* Mobile flows naturally with ZERO mid-line clipping; desktop uses bounded scroll container */
.rounds-stream {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

@media (min-width: 960px) {
  .rounds-stream {
    max-height: 460px;
    overflow-y: auto;
    padding-right: 6px;
  }
}

.round-block {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.round-divider {
  display: flex;
  align-items: center;
  gap: 10px;
}

.round-divider__tag {
  font-family: var(--df-font-mono);
  font-size: 10.5px;
  font-weight: 700;
  color: var(--df-ink);
  letter-spacing: 0.06em;
  white-space: nowrap;
}

.round-divider__line {
  flex: 1;
  height: 1px;
  background: var(--df-rule);
}

.round-divider__pair {
  font-size: 11px;
  color: var(--df-muted);
  white-space: nowrap;
  display: none;
}

@media (min-width: 640px) {
  .round-divider__pair {
    display: inline;
  }
}

.round-pair {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.speech {
  padding: 13px 16px;
  border-radius: 3px;
  border: 1px solid var(--df-rule-subtle);
}

/* Full width on narrow mobile; left-red / right-blue confrontation stagger on >= 640px */
.speech--pro {
  background: rgba(252, 237, 233, 0.56);
  border-left: 3px solid var(--df-pro);
}

.speech--con {
  background: rgba(237, 244, 255, 0.62);
  border-right: 3px solid var(--df-con);
}

@media (min-width: 640px) {
  .speech--pro {
    margin-right: 28px;
  }
  .speech--con {
    margin-left: 28px;
  }
}

.next-round-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  width: 100%;
  padding: 11px 14px;
  border: 1px dashed var(--df-rule);
  border-radius: 3px;
  background: var(--df-surface);
  text-align: left;
  color: var(--df-ink);
  transition: border-color 150ms ease, background-color 150ms ease;
}

.next-round-strip:hover {
  border-color: var(--df-pro);
  background: var(--df-pro-light);
}

.next-round-strip--done:hover {
  border-color: var(--df-rule);
  background: var(--df-surface);
}

.nrs-code {
  font-family: var(--df-font-mono);
  font-size: 10px;
  font-weight: 700;
  color: var(--df-pro);
  letter-spacing: 0.08em;
}

.nrs-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--df-ink-soft);
  flex: 1;
}

.nrs-arrow {
  font-size: 12px;
  font-weight: 700;
  color: var(--df-pro);
  white-space: nowrap;
}

.nrs-reset {
  border: 1px solid var(--df-rule);
  background: var(--df-pure);
  padding: 3px 8px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--df-ink);
}

.anno-num-badge {
  font-family: var(--df-font-mono);
  font-size: 10px;
  font-weight: 700;
  color: var(--df-muted);
  flex-shrink: 0;
}

.speech__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 6px;
}

.speech__who {
  font-size: 11.5px;
  font-weight: 700;
}

.speech--pro .speech__who {
  color: var(--df-pro);
}

.speech--con .speech__who {
  color: var(--df-con);
}

.speech__time {
  font-family: var(--df-font-mono);
  font-size: 11px;
  color: var(--df-muted);
}

.speech__text {
  margin: 0;
  font-size: 13.8px;
  line-height: 1.76;
  color: var(--df-ink-soft);
}

/* Right Margin Commentary Pane */
.commentary-pane {
  padding: 16px 20px 22px;
  background: var(--df-surface);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pane-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-bottom: 1px solid var(--df-rule);
}

.pane-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 9px 6px 10px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  font-size: 12px;
  font-weight: 600;
  color: var(--df-muted);
  margin-bottom: -1px;
  transition: color 150ms ease, border-color 150ms ease;
}

.pane-tab:hover {
  color: var(--df-ink);
}

.pane-tab.is-active {
  color: var(--df-ink);
  border-bottom-color: var(--df-pro);
}

.pane-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.coach-detail {
  padding: 14px 15px;
  background: var(--df-pure);
  border: 1px solid var(--df-rule);
  border-radius: 3px;
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.coach-detail__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.coach-cp {
  font-family: var(--df-font-mono);
  font-size: 10.5px;
  color: var(--df-muted);
}

.anno-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 2px;
  font-size: 11px;
  font-weight: 700;
  border: 1px solid transparent;
}

.anno-chip--sm {
  padding: 1px 6px;
  font-size: 10.5px;
  flex-shrink: 0;
}

.tag--strength {
  background: var(--df-jade-light);
  color: var(--df-jade);
  border-color: var(--df-jade-border);
}
.tag--fallacy {
  background: var(--df-pro-light);
  color: var(--df-pro);
  border-color: var(--df-pro-border);
}
.tag--evidence {
  background: var(--df-gold-light);
  color: #8c621d;
  border-color: var(--df-gold-border);
}
.tag--ai_weakness {
  background: var(--df-violet-light);
  color: var(--df-violet);
  border-color: var(--df-violet-border);
}
.tag--ai_threat {
  background: var(--df-con-light);
  color: var(--df-con);
  border-color: var(--df-con-border);
}

.coach-quote {
  margin: 0;
  padding: 8px 11px;
  border-left: 2.5px solid var(--df-gold);
  background: var(--df-paper);
  font-family: var(--df-font-serif);
  font-size: 13px;
  line-height: 1.55;
  color: var(--df-ink);
}

.coach-section {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.coach-tip {
  padding: 9px 11px;
  background: var(--df-gold-light);
  border: 1px solid var(--df-gold-border);
  border-radius: 2px;
}

.coach-k {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 700;
  color: var(--df-muted);
}

.coach-k--gold {
  color: #8c621d;
}

.coach-v {
  margin: 3px 0 0;
  font-size: 12.6px;
  line-height: 1.6;
  color: var(--df-body);
}

.anno-ledger__head {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--df-muted);
  margin-bottom: 8px;
}

.anno-ledger__list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  max-height: 150px;
  overflow-y: auto;
}

@media (min-width: 1120px) {
  .anno-ledger__list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.anno-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border-radius: 2px;
  border: 1px solid var(--df-rule-subtle);
  background: var(--df-pure);
  text-align: left;
  font-size: 12px;
  color: var(--df-body);
  transition: border-color 140ms ease;
}

.anno-row:hover {
  border-color: var(--df-rule);
}

.anno-row.is-active {
  border-color: var(--df-ink);
  background: var(--df-paper);
  color: var(--df-ink);
  font-weight: 600;
}

.anno-row__quote {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Clash Ledger */
.clash-ledger {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.clash-item {
  padding: 12px;
  border: 1px solid var(--df-rule);
  border-radius: 3px;
  background: var(--df-pure);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.clash-item__axis {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--df-ink);
}

.clash-item__pair {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.clash-line {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 2px;
  font-size: 12px;
  line-height: 1.5;
}

.clash-line b {
  font-family: var(--df-font-serif);
  font-size: 11px;
  flex-shrink: 0;
}

.clash-line--pro {
  background: var(--df-pro-light);
  color: #7f1d1d;
}

.clash-line--con {
  background: var(--df-con-light);
  color: #1e3a8a;
}

/* SSE Console */
.sse-console {
  border: 1px solid var(--df-ink);
  border-radius: 3px;
  background: var(--df-noir);
  color: var(--df-noir-text);
  font-family: var(--df-font-mono);
  overflow: hidden;
}

.sse-console__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 11px;
  background: #22211e;
  font-size: 10.5px;
  color: var(--df-noir-muted);
}

.sse-ok {
  color: #5eead4;
  font-weight: 700;
}

.sse-console__rows {
  padding: 10px 11px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 11px;
  line-height: 1.5;
}

.sse-row {
  display: grid;
  grid-template-columns: 42px 50px minmax(0, 1fr);
  gap: 6px;
}

.sse-ts {
  color: #78726a;
}

.sse-tag {
  color: #f4c15d;
  font-weight: 700;
}

.sse-note {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--df-muted);
}
</style>
