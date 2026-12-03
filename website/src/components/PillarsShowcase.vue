<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowRight, ArrowUpRight, CheckCircle2, Scale, Sparkles, Trophy, XCircle } from 'lucide-vue-next'
import { siteConfig } from '../config/siteConfig'

type PillarId = 'arena' | 'lobby' | 'report' | 'dojo' | 'profile'

const pillars: {
  id: PillarId
  index: string
  name: string
  en: string
  summary: string
  highlights: string[]
}[] = [
  {
    id: 'arena',
    index: '01',
    name: '辩论竞技场',
    en: 'ARENA',
    summary:
      '对齐四轮标准赛制（立论→攻辩→自由交锋→结辩），提供 SSE 流式双边对抗、三段论立论框架、AI 队友代打与右栏实时批注。',
    highlights: ['SSE 流式输出与断流恢复', '三段论框架与分轮预设辩词', '实时气势拔河与交锋图谱'],
  },
  {
    id: 'lobby',
    index: '02',
    name: '辩题与思弈杯',
    en: 'LOBBY & CUP',
    summary:
      '内置思弈杯四阶晋级路径（初赛→决赛），按 ELO 智能匹配 AI 强度，支持官方与自定义 AI 辩手流派及公开复盘广场。',
    highlights: ['思弈杯四阶锦标赛路径', '官方 + 自定义 AI 辩手流派', '自定义公开/私密辩题管理'],
  },
  {
    id: 'report',
    index: '03',
    name: '深度复盘与裁判团',
    en: 'REPORT & JURY',
    summary:
      '多模型 AI 裁判团独立分票并支持单席重试，生成五维能力雷达、全文五类批注双向定位，以及不影响原局 ELO 的「修订并重评」。',
    highlights: ['多模型裁判团分票与单席重试', '动态五维能力雷达对比', '逐句诊断改写 + Markdown 导出'],
  },
  {
    id: 'dojo',
    index: '04',
    name: '思辨道场',
    en: 'DOJO',
    summary:
      '自动将本人历史实战高频漏洞转化为 30 秒逻辑排雷题，首次答对奖励 +5 ELO，沉淀专属薄弱技法清单。',
    highlights: ['30 秒限时逻辑谬误排雷', '按本人历史薄弱点动态出题', '首次答对 +5 ELO 防刷分结算'],
  },
  {
    id: 'profile',
    index: '05',
    name: '个人中心与天梯',
    en: 'PROFILE & ELO',
    summary:
      '记录段位演进、动态 ELO 成长曲线、全站排行榜与公开主页观摩；所有公开内容支持随时撤回并立即返回 404。',
    highlights: ['动态 ELO 成长趋势追踪', '全站天梯榜与公开主页观摩', 'D1–D7 严谨计分与隐私控制'],
  },
]

const activePillar = ref<PillarId>('report')

/* Arena helper */
const arenaTool = ref<'syllogism' | 'teammate' | 'voice'>('syllogism')

/* Lobby & Cup */
const cupStageIdx = ref(2)
const cupStages = [
  { name: '初赛', ai: '稳健立论派', status: '已晋级 · 88:81' },
  { name: '复赛', ai: '学院逻辑派', status: '已晋级 · 91:86' },
  { name: '半决赛', ai: '犀利攻辩派', status: '当前待战' },
  { name: '决赛', ai: '国辩巅峰 AI', status: '晋级解锁' },
]
const selectedStyleIdx = ref(1)
const aiStyles = [
  { name: '学院逻辑派', desc: '偏好界定概念边界与三段论推进，擅长抓前提隐含假设。', aggression: 72, rigor: 95 },
  { name: '犀利攻辩派', desc: '高频反问与归谬打击，专盯绝对化措辞与证据缺口。', aggression: 94, rigor: 86 },
  { name: '价值升华派', desc: '跳出细枝末节重构判准，从伦理与长期主义收束战场。', aggression: 78, rigor: 88 },
]

/* Report SVG Radar */
const radarMode = ref<'vs-ai' | 'repractice'>('vs-ai')
const radarAxes = ['逻辑严密', '论证深度', '临场反驳', '价值立意', '表达节奏']

const radarPrimary = computed(() =>
  radarMode.value === 'vs-ai' ? [92, 79, 95, 89, 76] : [96, 91, 95, 92, 88],
)
const radarSecondary = computed(() =>
  radarMode.value === 'vs-ai' ? [82, 93, 74, 78, 91] : [92, 79, 95, 89, 76],
)

// Truncated 55-100 scale with generous horizontal viewBox padding so labels never touch vertices
function buildRadarPolygon(scores: number[], radius = 74): string {
  const cx = 152
  const cy = 126
  return scores
    .map((score, i) => {
      const angle = (Math.PI * 2 * i) / scores.length - Math.PI / 2
      const norm = Math.max(0.08, Math.min(1, (score - 55) / 45))
      const r = norm * radius
      return `${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`
    })
    .join(' ')
}

function getScoreCoord(score: number, index: number, radius = 74) {
  const cx = 152
  const cy = 126
  const angle = (Math.PI * 2 * index) / radarAxes.length - Math.PI / 2
  const norm = Math.max(0.08, Math.min(1, (score - 55) / 45))
  const r = norm * radius
  return {
    x: cx + r * Math.cos(angle),
    y: cy + r * Math.sin(angle),
  }
}

function getRadarPoint(index: number, ratio: number, radius = 74) {
  const cx = 152
  const cy = 126
  const angle = (Math.PI * 2 * index) / radarAxes.length - Math.PI / 2
  return {
    x: cx + radius * ratio * Math.cos(angle),
    y: cy + radius * ratio * Math.sin(angle),
  }
}

const juryVotes = [
  { model: 'DeepSeek-Chat', role: '逻辑主审', vote: '正方胜', score: '88 : 85', reason: '自由交锋阶段精准拆穿反方稻草人定义。' },
  { model: 'GPT-4o', role: '价值主审', vote: '正方胜', score: '87 : 84', reason: '对“问题定义权”的升华更具说服力。' },
  { model: '豆包 Pro', role: '实务主审', vote: '反方胜', score: '84 : 86', reason: '反方对高风险场景验真责任的切入更犀利。' },
]

/* Playable Dojo Quiz */
const dojoQuestions = [
  {
    quote: '“如果你反对全面放开人脸识别门禁，那你就是不在乎社区居民的生命财产安全！”',
    options: [
      { id: 'strawman', label: '稻草人谬误（曲解并极端化对方立场）', correct: true },
      { id: 'slippery', label: '滑坡谬误（夸大连锁灾难后果）', correct: false },
      { id: 'authority', label: '诉诸权威（仅靠专家头衔代替论证）', correct: false },
    ],
    explanation:
      '精准排雷！对方把“反对特定隐私侵入技术”偷换为“不在乎安全”，攻击自己捏造的靶子。反制要点：区分“目标共识”与“手段分歧”。',
  },
  {
    quote: '“只要今天允许学生用 AI 润色一篇作业，明年大家就都不会写字了，十年后人类独立思考就会彻底灭绝！”',
    options: [
      { id: 'circular', label: '循环论证（把结论当成前提）', correct: false },
      { id: 'slippery', label: '滑坡谬误（缺乏中间因果链的极端推演）', correct: true },
      { id: 'adhominem', label: '人身攻击（否定发言者动机而非论点）', correct: false },
    ],
    explanation:
      '精准排雷！从“AI 润色”跳到“独立思考灭绝”缺少必然因果链，忽略了教育规范与分级考核的缓冲机制。',
  },
]

const dojoIdx = ref(0)
const dojoSelected = ref<string | null>(null)
const currentDojo = computed(() => dojoQuestions[dojoIdx.value])
const dojoResult = computed(() => {
  if (!dojoSelected.value) return null
  return currentDojo.value.options.find((o) => o.id === dojoSelected.value) || null
})

function nextDojo() {
  dojoIdx.value = (dojoIdx.value + 1) % dojoQuestions.length
  dojoSelected.value = null
}

/* Profile ELO Trend */
const eloPoints = [
  { label: '第1局', elo: 1200, note: '初始定级' },
  { label: '第3局', elo: 1245, note: '立论胜 +24' },
  { label: '第5局', elo: 1290, note: '道场排雷 +15' },
  { label: '第8局', elo: 1365, note: '初赛晋级 +38' },
  { label: '第11局', elo: 1480, note: '复赛险胜 +42' },
  { label: '第14局', elo: 1595, note: '高分局连胜' },
  { label: '当前', elo: 1680, note: '思辨宗师 · 全站 #12' },
]
const hoveredEloIdx = ref(6)

const eloCoords = computed(() => {
  const w = 360
  const h = 132
  const padX = 24
  const padY = 18
  const minE = 1150
  const maxE = 1740
  return eloPoints.map((pt, i) => ({
    ...pt,
    x: padX + ((w - padX * 2) * i) / (eloPoints.length - 1),
    y: h - padY - ((pt.elo - minE) / (maxE - minE)) * (h - padY * 2),
  }))
})

const eloPolyline = computed(() => eloCoords.value.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '))
const eloArea = computed(() => {
  const pts = eloCoords.value
  return `${eloPolyline.value} ${pts[pts.length - 1].x.toFixed(1)},126 ${pts[0].x.toFixed(1)},126`
})
</script>

<template>
  <section id="pillars" class="ed-band">
    <div class="ed-container">
      <div class="ed-head" data-reveal>
        <div>
          <div class="ed-index">
            <span class="ed-index__num">02</span>
            <span class="ed-index__bar" />
            <span>CORE FEATURES · 核心功能</span>
          </div>
          <h2 class="ed-heading">从单场交锋到长期成长，<br />完整的辩论训练闭环</h2>
        </div>
        <p class="ed-deck">
          左侧切换五大功能模块，右侧可直接交互体验五维雷达图、多模型裁判团、思弈杯晋级与 30 秒逻辑排雷。
        </p>
      </div>

      <!-- Asymmetric Architectural Split: Left Ruled Index / Right Live Specimen -->
      <div class="pillars-split" data-reveal="delay-1">
        <div class="index-rail" role="tablist" aria-label="五大功能目录">
          <button
            v-for="p in pillars"
            :key="p.id"
            type="button"
            role="tab"
            :aria-selected="activePillar === p.id"
            class="index-row"
            :class="{ 'is-active': activePillar === p.id }"
            @click="activePillar = p.id"
          >
            <div class="index-row__top">
              <span class="index-row__num">{{ p.index }}</span>
              <strong class="index-row__name">{{ p.name }}</strong>
              <span class="index-row__en">{{ p.en }}</span>
              <ArrowRight :size="13" class="index-row__arrow" aria-hidden="true" />
            </div>
            <p v-if="activePillar === p.id" class="index-row__summary">{{ p.summary }}</p>
            <ul v-if="activePillar === p.id" class="index-row__points">
              <li v-for="h in p.highlights" :key="h">
                <span class="ed-dash" aria-hidden="true">—</span>
                <span>{{ h }}</span>
              </li>
            </ul>
          </button>
        </div>

        <!-- Right Live Specimen Frame -->
        <div class="specimen-stage">
          <!-- 1. ARENA -->
          <div v-if="activePillar === 'arena'" class="specimen-body">
            <div class="specimen-head">
              <span class="specimen-code">演示 01 · 发言辅助工具</span>
              <div class="seg-bar">
                <button type="button" :class="{ 'is-on': arenaTool === 'syllogism' }" @click="arenaTool = 'syllogism'">
                  三段论框架
                </button>
                <button type="button" :class="{ 'is-on': arenaTool === 'teammate' }" @click="arenaTool = 'teammate'">
                  AI 队友代打
                </button>
                <button type="button" :class="{ 'is-on': arenaTool === 'voice' }" @click="arenaTool = 'voice'">
                  语音转辩词
                </button>
              </div>
            </div>

            <div v-if="arenaTool === 'syllogism'" class="syl-stack">
              <div class="syl-row">
                <span class="syl-k">大前提</span>
                <p>任何无法对最终结果承担伦理与法律责任的工具，都只能作为决策辅助。</p>
              </div>
              <div class="syl-row">
                <span class="syl-k">小前提</span>
                <p>大模型擅长统计拟合，但在价值排序与问题定义上天然缺少主体意识。</p>
              </div>
              <div class="syl-row syl-row--pro">
                <span class="syl-k">核心结论</span>
                <p>因此，培养提问与价值判断力的通识教育在 AI 时代反而更具不可替代性。</p>
              </div>
            </div>

            <div v-else-if="arenaTool === 'teammate'" class="teammate-note">
              <div class="teammate-note__top">
                <Sparkles :size="14" />
                <span>AI 队友已根据当前攻辩局势生成反制草稿</span>
              </div>
              <p>
                “对方辩友刚才把‘高风险领域的验真责任’等同于‘垂直专业教育本身’，却忽略了一个关键事实：当 AI 已经能完成 80% 的标准检索与常规诊断，真正决定专家能否发现异常的，恰恰是跨学科的批判性怀疑精神……”
              </p>
              <div class="specimen-foot">148 / 2000 Unicode 码点 · 支持一键填入或微调后提交</div>
            </div>

            <div v-else class="teammate-note">
              <div class="teammate-note__top">
                <span>Web Speech 实时语音录入（自动清洗口语停顿）</span>
              </div>
              <div class="wave-bars" aria-hidden="true">
                <span v-for="n in 18" :key="n" :style="{ height: `${12 + ((n * 19) % 30)}px` }" />
              </div>
              <div class="specimen-foot">支持 Ctrl / ⌘ + Enter 快捷提交，自动跳过中文 IME 组字态误触</div>
            </div>
          </div>

          <!-- 2. LOBBY & CUP -->
          <div v-else-if="activePillar === 'lobby'" class="specimen-body">
            <div class="specimen-head">
              <span class="specimen-code">演示 02 · 思弈杯四阶晋级</span>
              <span class="gold-tag"><Trophy :size="12" /> 当前 ELO 1680</span>
            </div>

            <div class="cup-strip">
              <button
                v-for="(stage, idx) in cupStages"
                :key="stage.name"
                type="button"
                class="cup-cell"
                :class="{ 'is-passed': idx < 2, 'is-active': cupStageIdx === idx }"
                @click="cupStageIdx = idx"
              >
                <span class="cup-cell__code">0{{ idx + 1 }}</span>
                <strong>{{ stage.name }}</strong>
                <span class="cup-cell__ai">{{ stage.ai }}</span>
                <span class="cup-cell__st">{{ stage.status }}</span>
              </button>
            </div>

            <div class="style-drawer">
              <div class="style-drawer__head">
                <span>切换 AI 辩手流派（支持自定义流派）</span>
                <div class="seg-bar">
                  <button
                    v-for="(st, idx) in aiStyles"
                    :key="st.name"
                    type="button"
                    :class="{ 'is-on': selectedStyleIdx === idx }"
                    @click="selectedStyleIdx = idx"
                  >
                    {{ st.name }}
                  </button>
                </div>
              </div>
              <p class="style-desc">{{ aiStyles[selectedStyleIdx].desc }}</p>
              <div class="style-meters">
                <div>
                  <span>进攻强度 {{ aiStyles[selectedStyleIdx].aggression }}</span>
                  <div class="s-track"><i :style="{ width: `${aiStyles[selectedStyleIdx].aggression}%` }" /></div>
                </div>
                <div>
                  <span>逻辑严密 {{ aiStyles[selectedStyleIdx].rigor }}</span>
                  <div class="s-track s-track--con"><i :style="{ width: `${aiStyles[selectedStyleIdx].rigor}%` }" /></div>
                </div>
              </div>
            </div>
          </div>

          <!-- 3. REPORT & JURY -->
          <div v-else-if="activePillar === 'report'" class="specimen-body">
            <div class="specimen-head">
              <span class="specimen-code">演示 03 · 五维雷达与多模型裁判团</span>
              <div class="seg-bar">
                <button type="button" :class="{ 'is-on': radarMode === 'vs-ai' }" @click="radarMode = 'vs-ai'">
                  我方 vs AI
                </button>
                <button type="button" :class="{ 'is-on': radarMode === 'repractice' }" @click="radarMode = 'repractice'">
                  修订重评对比
                </button>
              </div>
            </div>

            <div class="report-grid">
              <div class="radar-panel">
                <svg viewBox="0 0 304 246" class="radar-svg" role="img" aria-label="五维辩论能力雷达图">
                  <polygon
                    v-for="ratio in [0.25, 0.5, 0.75, 1]"
                    :key="ratio"
                    :points="radarAxes.map((_, i) => {
                      const pt = getRadarPoint(i, ratio)
                      return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`
                    }).join(' ')"
                    fill="none"
                    stroke="#dcd6ca"
                    stroke-width="1"
                  />
                  <line
                    v-for="(_, i) in radarAxes"
                    :key="`s-${i}`"
                    x1="152"
                    y1="126"
                    :x2="getRadarPoint(i, 1).x"
                    :y2="getRadarPoint(i, 1).y"
                    stroke="#dcd6ca"
                    stroke-width="1"
                  />
                  <polygon
                    :points="buildRadarPolygon(radarSecondary)"
                    fill="rgba(29, 78, 216, 0.12)"
                    stroke="#1d4ed8"
                    stroke-width="1.8"
                    class="radar-poly"
                  />
                  <polygon
                    :points="buildRadarPolygon(radarPrimary)"
                    fill="rgba(201, 59, 43, 0.16)"
                    stroke="#c93b2b"
                    stroke-width="2.2"
                    class="radar-poly"
                  />
                  <circle
                    v-for="(sc, i) in radarPrimary"
                    :key="`vp-${i}`"
                    :cx="getScoreCoord(sc, i).x"
                    :cy="getScoreCoord(sc, i).y"
                    r="3.2"
                    fill="#c93b2b"
                    stroke="#ffffff"
                    stroke-width="1.2"
                  />
                  <circle
                    v-for="(sc, i) in radarSecondary"
                    :key="`vs-${i}`"
                    :cx="getScoreCoord(sc, i).x"
                    :cy="getScoreCoord(sc, i).y"
                    r="2.8"
                    fill="#1d4ed8"
                    stroke="#ffffff"
                    stroke-width="1.2"
                  />
                  <text
                    v-for="(label, i) in radarAxes"
                    :key="label"
                    :x="getRadarPoint(i, 1.32).x"
                    :y="getRadarPoint(i, 1.32).y + 3"
                    text-anchor="middle"
                    class="radar-lbl"
                  >
                    <tspan>{{ label }}</tspan>
                    <tspan class="radar-val" dx="3">{{ radarPrimary[i] }}</tspan>
                  </text>
                </svg>

                <div class="radar-key">
                  <span class="rk rk--pro"><i />{{ radarMode === 'vs-ai' ? '正方（我方）86.2' : '修订重评后 92.4' }}</span>
                  <span class="rk rk--con"><i />{{ radarMode === 'vs-ai' ? '反方（AI）83.6' : '原局表现 86.2' }}</span>
                </div>
              </div>

              <div class="jury-stack">
                <div class="jury-verdict">
                  <Scale :size="14" />
                  <span>裁判团裁决：<strong class="verdict-score">2 : 1</strong> 正方胜出</span>
                </div>
                <div v-for="j in juryVotes" :key="j.model" class="jury-row">
                  <div class="jury-row__top">
                    <strong>{{ j.model }}</strong>
                    <span class="jury-row__role">{{ j.role }}</span>
                    <span class="jury-row__score" :class="j.vote === '正方胜' ? 'is-pro' : 'is-con'">
                      {{ j.vote }} {{ j.score }}
                    </span>
                  </div>
                  <p>{{ j.reason }}</p>
                </div>
              </div>
            </div>
          </div>

          <!-- 4. DOJO PLAYABLE QUIZ -->
          <div v-else-if="activePillar === 'dojo'" class="specimen-body">
            <div class="specimen-head">
              <span class="specimen-code">演示 04 · 30 秒逻辑排雷（可直接作答）</span>
              <button type="button" class="next-q-btn" @click="nextDojo">换一题 →</button>
            </div>

            <blockquote class="dojo-stem">{{ currentDojo.quote }}</blockquote>

            <div class="dojo-list">
              <button
                v-for="opt in currentDojo.options"
                :key="opt.id"
                type="button"
                class="dojo-choice"
                :class="{
                  'is-correct': dojoSelected && opt.correct,
                  'is-wrong': dojoSelected === opt.id && !opt.correct,
                }"
                :disabled="Boolean(dojoSelected)"
                @click="dojoSelected = opt.id"
              >
                <span>{{ opt.label }}</span>
                <CheckCircle2 v-if="dojoSelected && opt.correct" :size="15" />
                <XCircle v-else-if="dojoSelected === opt.id && !opt.correct" :size="15" />
              </button>
            </div>

            <div v-if="dojoResult" class="dojo-ans" :class="dojoResult.correct ? 'is-ok' : 'is-err'">
              <strong>{{ dojoResult.correct ? '排雷成功 · 首次答对奖励 +5 ELO' : '逻辑提示 · 查看谬误拆解' }}</strong>
              <p>{{ currentDojo.explanation }}</p>
            </div>
          </div>

          <!-- 5. PROFILE ELO -->
          <div v-else class="specimen-body">
            <div class="specimen-head">
              <span class="specimen-code">演示 05 · 动态 ELO 成长曲线</span>
              <span class="elo-readout">{{ eloPoints[hoveredEloIdx].label }} · ELO {{ eloPoints[hoveredEloIdx].elo }}</span>
            </div>

            <div class="elo-stage">
              <svg viewBox="0 0 360 136" class="elo-svg" role="img" aria-label="ELO 成长趋势图">
                <line v-for="y in [24, 58, 92, 126]" :key="y" x1="16" :y1="y" x2="344" :y2="y" stroke="#e7e2d8" stroke-width="1" />
                <polygon :points="eloArea" fill="rgba(201, 59, 43, 0.1)" />
                <polyline :points="eloPolyline" fill="none" stroke="#c93b2b" stroke-width="2.4" stroke-linejoin="round" />
                <circle
                  v-for="(pt, idx) in eloCoords"
                  :key="pt.label"
                  :cx="pt.x"
                  :cy="pt.y"
                  :r="hoveredEloIdx === idx ? 6 : 4"
                  :fill="hoveredEloIdx === idx ? '#151413' : '#c93b2b'"
                  stroke="#ffffff"
                  stroke-width="2"
                  class="elo-pt"
                  @mouseenter="hoveredEloIdx = idx"
                  @click="hoveredEloIdx = idx"
                />
              </svg>
              <div class="elo-note">
                <span>节点记录：<strong>{{ eloPoints[hoveredEloIdx].note }}</strong></span>
                <span class="elo-rank">全站 #12 · 胜率 71.4%</span>
              </div>
            </div>

            <div class="profile-trio">
              <div><span>当前段位</span><strong>思辨宗师</strong></div>
              <div><span>道场排雷</span><strong>28 / 32 题</strong></div>
              <div><span>薄弱点分析</span><strong>举证密度待提升</strong></div>
            </div>
          </div>

          <!-- Contextual Bottom Action Bar (eliminates dead vertical space & drives live demo) -->
          <div class="specimen-bar">
            <span class="specimen-bar__hint">以上为前端交互演示，完整数据与真实模型推理请进入线上环境</span>
            <a
              :href="siteConfig.links.liveDemo"
              target="_blank"
              rel="noopener noreferrer"
              class="specimen-bar__link"
            >
              <span>前往线上环境体验</span>
              <ArrowUpRight :size="13" />
            </a>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.pillars-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 24px;
  align-items: start;
}

@media (min-width: 960px) {
  .pillars-split {
    grid-template-columns: minmax(300px, 0.85fr) minmax(0, 1.45fr);
    gap: 36px;
    align-items: stretch;
  }
}

/* Left Architectural Index Rail */
.index-rail {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--df-ink);
}

.index-row {
  position: relative;
  width: 100%;
  padding: 15px 14px 15px 16px;
  border: none;
  border-bottom: 1px solid var(--df-rule);
  border-left: 3px solid transparent;
  background: transparent;
  text-align: left;
  transition: background-color 180ms ease, border-left-color 180ms ease;
}

.index-row:hover {
  background: rgba(255, 255, 255, 0.55);
}

.index-row.is-active {
  background: var(--df-pure);
  border-left-color: var(--df-pro);
  padding-block: 18px;
}

.index-row__top {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.index-row__num {
  font-family: var(--df-font-mono);
  font-size: 11px;
  font-weight: 700;
  color: var(--df-muted);
}

.index-row.is-active .index-row__num {
  color: var(--df-pro);
}

.index-row__name {
  font-family: var(--df-font-serif);
  font-size: 17px;
  color: var(--df-ink);
}

.index-row__en {
  margin-left: auto;
  font-family: var(--df-font-mono);
  font-size: 10px;
  letter-spacing: 0.08em;
  color: var(--df-faint);
}

.index-row__arrow {
  color: var(--df-faint);
  flex-shrink: 0;
  transition: transform 160ms ease, color 160ms ease;
}

.index-row:hover .index-row__arrow,
.index-row.is-active .index-row__arrow {
  color: var(--df-pro);
  transform: translateX(2px);
}

.index-row__summary {
  margin: 10px 0 12px;
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--df-body);
}

.index-row__points {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.index-row__points li {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--df-ink-soft);
}

.ed-dash {
  color: var(--df-pro);
  font-family: var(--df-font-mono);
  font-weight: 700;
  flex-shrink: 0;
}

/* Right Specimen Frame — snug editorial layout with contextual action footer */
.specimen-stage {
  background: var(--df-pure);
  border: 1px solid var(--df-ink);
  border-radius: 4px;
  padding: clamp(18px, 2.4vw, 24px);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 18px;
}

.specimen-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--df-rule);
}

.specimen-bar__hint {
  font-size: 12px;
  color: var(--df-muted);
}

.specimen-bar__link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  font-weight: 700;
  color: var(--df-pro);
  white-space: nowrap;
}

.specimen-bar__link:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.specimen-body {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.specimen-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--df-rule);
}

.specimen-code {
  font-family: var(--df-font-mono);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--df-muted);
}

.seg-bar {
  display: inline-flex;
  border: 1px solid var(--df-rule);
  border-radius: 3px;
  overflow: hidden;
}

.seg-bar button {
  padding: 5px 10px;
  border: none;
  border-right: 1px solid var(--df-rule);
  background: var(--df-surface);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--df-muted);
}

.seg-bar button:last-child {
  border-right: none;
}

.seg-bar button.is-on {
  background: var(--df-ink);
  color: #ffffff;
}

/* Arena */
.syl-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.syl-row {
  padding: 12px 14px;
  border: 1px solid var(--df-rule-subtle);
  border-left: 3px solid var(--df-ink);
  background: var(--df-surface);
}

.syl-row--pro {
  background: var(--df-pro-light);
  border-left-color: var(--df-pro);
}

.syl-k {
  display: inline-block;
  font-size: 11px;
  font-weight: 700;
  color: var(--df-pro);
  margin-bottom: 4px;
}

.syl-row p {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.65;
  color: var(--df-ink-soft);
}

.teammate-note {
  padding: 16px;
  background: var(--df-gold-light);
  border: 1px solid var(--df-gold-border);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.teammate-note__top {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  font-weight: 700;
  color: #8c621d;
}

.teammate-note p {
  margin: 0;
  font-family: var(--df-font-serif);
  font-size: 14px;
  line-height: 1.75;
  color: var(--df-ink);
}

.specimen-foot {
  font-family: var(--df-font-mono);
  font-size: 11px;
  color: var(--df-muted);
}

.wave-bars {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 44px;
}

.wave-bars span {
  width: 4px;
  background: var(--df-pro);
}

/* Lobby */
.gold-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--df-font-mono);
  font-size: 11.5px;
  font-weight: 700;
  color: #8c621d;
}

.cup-strip {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

@media (min-width: 640px) {
  .cup-strip {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.cup-cell {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 12px;
  border: 1px solid var(--df-rule);
  background: var(--df-surface);
  text-align: left;
}

.cup-cell.is-passed {
  background: var(--df-jade-light);
  border-color: var(--df-jade-border);
}

.cup-cell.is-active {
  border-color: var(--df-pro);
  box-shadow: inset 0 0 0 1px var(--df-pro);
  background: var(--df-pure);
}

.cup-cell__code {
  font-family: var(--df-font-mono);
  font-size: 10px;
  color: var(--df-muted);
}

.cup-cell strong {
  font-family: var(--df-font-serif);
  font-size: 15px;
  color: var(--df-ink);
}

.cup-cell__ai {
  font-size: 11.5px;
  color: var(--df-body);
}

.cup-cell__st {
  font-size: 10.5px;
  font-weight: 700;
  color: var(--df-jade);
}

.style-drawer {
  padding: 14px;
  border: 1px solid var(--df-rule-subtle);
  background: var(--df-surface);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.style-drawer__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 700;
}

.style-desc {
  margin: 0;
  font-size: 13px;
  color: var(--df-body);
}

.style-meters {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--df-muted);
}

.s-track {
  height: 5px;
  margin-top: 5px;
  background: var(--df-rule-subtle);
}

.s-track i {
  display: block;
  height: 100%;
  background: var(--df-pro);
  transition: width 320ms ease;
}

.s-track--con i {
  background: var(--df-con);
}

/* Report Radar + Jury */
.report-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 20px;
  align-items: center;
}

@media (min-width: 720px) {
  .report-grid {
    grid-template-columns: minmax(215px, 0.92fr) minmax(0, 1.15fr);
  }
}

.radar-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.radar-svg {
  width: 100%;
  max-width: 280px;
  height: auto;
}

.radar-poly {
  transition: all 400ms var(--df-ease);
}

.radar-lbl {
  font-size: 10.5px;
  font-weight: 600;
  fill: #262321;
}

.radar-val {
  font-family: var(--df-font-mono);
  font-size: 10px;
  font-weight: 700;
  fill: #c93b2b;
}

.radar-key {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
  font-size: 11.5px;
  font-weight: 600;
}

.rk {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.rk i {
  width: 10px;
  height: 10px;
  display: inline-block;
}

.rk--pro i {
  background: var(--df-pro);
}
.rk--con i {
  background: var(--df-con);
}

.jury-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.jury-verdict {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 9px 12px;
  background: var(--df-ink);
  color: #fdfcf9;
  font-size: 12.5px;
}

.verdict-score {
  font-family: var(--df-font-mono);
  margin-right: 4px;
}

.jury-row {
  padding: 10px 12px;
  border: 1px solid var(--df-rule-subtle);
  background: var(--df-surface);
}

.jury-row__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  margin-bottom: 4px;
}

.jury-row__role {
  font-size: 11px;
  color: var(--df-muted);
}

.jury-row__score {
  margin-left: auto;
  font-family: var(--df-font-mono);
  font-size: 11px;
  font-weight: 700;
  padding: 1px 6px;
}

.jury-row__score.is-pro {
  background: var(--df-pro-light);
  color: var(--df-pro);
}

.jury-row__score.is-con {
  background: var(--df-con-light);
  color: var(--df-con);
}

.jury-row p {
  margin: 0;
  font-size: 12.2px;
  color: var(--df-body);
}

/* Dojo */
.next-q-btn {
  padding: 5px 10px;
  border: 1px solid var(--df-ink);
  background: transparent;
  font-size: 12px;
  font-weight: 600;
  color: var(--df-ink);
}

.next-q-btn:hover {
  background: var(--df-ink);
  color: #ffffff;
}

.dojo-stem {
  margin: 0;
  padding: 13px 15px;
  border-left: 3px solid var(--df-pro);
  background: var(--df-paper);
  font-family: var(--df-font-serif);
  font-size: 15px;
  line-height: 1.65;
  color: var(--df-ink);
}

.dojo-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dojo-choice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  padding: 11px 13px;
  border: 1px solid var(--df-rule);
  background: var(--df-pure);
  text-align: left;
  font-size: 13px;
  font-weight: 500;
  color: var(--df-ink);
}

.dojo-choice:not(:disabled):hover {
  border-color: var(--df-ink);
  background: var(--df-surface);
}

.dojo-choice.is-correct {
  background: var(--df-jade-light);
  border-color: var(--df-jade);
  color: var(--df-jade);
  font-weight: 700;
}

.dojo-choice.is-wrong {
  background: var(--df-pro-light);
  border-color: var(--df-pro);
  color: var(--df-pro);
  font-weight: 700;
}

.dojo-ans {
  padding: 12px 14px;
  font-size: 12.6px;
  line-height: 1.6;
}

.dojo-ans.is-ok {
  background: var(--df-jade-light);
  border: 1px solid var(--df-jade-border);
  color: #115e59;
}

.dojo-ans.is-err {
  background: var(--df-pro-light);
  border: 1px solid var(--df-pro-border);
  color: #991b1b;
}

.dojo-ans p {
  margin: 4px 0 0;
}

/* Profile */
.elo-readout {
  font-family: var(--df-font-mono);
  font-size: 12px;
  font-weight: 700;
  color: var(--df-pro);
}

.elo-stage {
  padding: 12px;
  border: 1px solid var(--df-rule-subtle);
  background: var(--df-surface);
}

.elo-svg {
  width: 100%;
  height: auto;
  display: block;
}

.elo-pt {
  cursor: pointer;
}

.elo-note {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--df-body);
}

.elo-rank {
  font-family: var(--df-font-mono);
  font-weight: 700;
  color: var(--df-jade);
}

.profile-trio {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-top: 1px solid var(--df-rule);
}

.profile-trio > div {
  padding: 10px 8px 2px;
  border-right: 1px solid var(--df-rule-subtle);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.profile-trio > div:last-child {
  border-right: none;
}

.profile-trio span {
  font-size: 11px;
  color: var(--df-muted);
}

.profile-trio strong {
  font-size: 13.5px;
  color: var(--df-ink);
}
</style>
