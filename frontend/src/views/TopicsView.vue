<script setup lang="ts">
import { computed, onUnmounted, ref, useId, watch } from 'vue'
import { Alert, Button, Modal } from '@arco-design/web-vue'
import { IconBook, IconTrophy, IconUserGroup } from '@arco-design/web-vue/es/icon'
import { authState, type AuthState } from '../auth/state'
import { createDebate, listTopics } from '../api/debate'
import { cupStageIds, type CupStageId, type CupStatus } from '../api/cup'
import { ApiError } from '../api/client'
import { createNeonCatalogApi, neonCategoryLabels, neonTopicKey } from '../api/neonCatalog'
import NeonCatalogEditor from '../components/debate/NeonCatalogEditor.vue'
import TopicPublicReports from '../components/debate/TopicPublicReports.vue'
import { AI_STYLE_LABELS, DEFAULT_AI_STYLE } from '../debate/styles'
import type { AIStyle, Debate, DebateDifficulty, NeonOpponent, NeonTopic, NeonTopicCategory, Stance, Topic } from '../types/api'

export interface TopicsViewProps {
  auth?: AuthState
  disabled?: boolean
  cup?: CupStatus
}
const props = withDefaults(defineProps<TopicsViewProps>(), { disabled: false })
const emit = defineEmits<{
  /** 创建辩论会话成功后触发，交由顶层视图切换至辩论主视图并加载该会话 */
  created: [debate: Debate]
  creating: [value: boolean]
  uncertain: [value: boolean]
  /** 切换至本人历史会话视图（T11） */
  'open-history': []
  /** 返回当前辩论主视图 */
  'back-to-debate': []
}>()

const currentAuth = computed(() => props.auth ?? authState)
const authenticated = computed(() => currentAuth.value.state.status === 'authenticated' && !!currentAuth.value.state.user)
const blocked = computed(() => props.disabled || currentAuth.value.state.pending || !authenticated.value)
const topics = ref<Topic[]>([])
const selectedTopicId = ref('')
const catalogTopics = ref<NeonTopic[] | null>(null)
const opponents = ref<NeonOpponent[]>([])
const catalogLoading = ref(false)
const topicFilter = ref<NeonTopicCategory | 'all' | 'hot'>('all')
const opponentId = ref('')
const selectedOpponent = computed(() => opponents.value.find(item => !item.official && item.id === opponentId.value))
const visibleTopics = computed<(Topic & { item?: NeonTopic })[]>(() => {
  const items = catalogTopics.value
  if (!items) return topics.value
  const filtered = topicFilter.value === 'hot' ? items.filter(item => item.public).sort((a, b) => b.heat - a.heat)
    : items.filter(item => topicFilter.value === 'all' || item.category === topicFilter.value)
  return filtered.map(item => ({ id: neonTopicKey(item), title: item.title, description: item.background, item }))
})
const selectedCatalogTopic = computed(() => catalogTopics.value?.find(item => neonTopicKey(item) === selectedTopicId.value))
const availableOpponents = computed(() => opponents.value.filter(item => !item.official).sort((a, b) => b.heat - a.heat))
interface OpponentCard { value: string; name: string; item?: NeonOpponent }
const opponentCards = computed<OpponentCard[]>(() => {
  const official = Object.entries(AI_STYLE_LABELS).map(([value, label]) => {
    const item = opponents.value.find(candidate => candidate.official && candidate.style === value)
    return { value, name: item?.name ?? label, item }
  })
  return [...official, ...availableOpponents.value.map(item => ({ value: `custom-${item.id}`, name: item.name, item }))]
    .sort((a, b) => (b.item?.heat ?? 0) - (a.item?.heat ?? 0))
})
const OPPONENT_PAGE_SIZE = 8
const TOPIC_PAGE_SIZE = 6
const opponentPage = ref(1)
const topicPage = ref(1)
const opponentPageCount = computed(() => Math.max(1, Math.ceil(opponentCards.value.length / OPPONENT_PAGE_SIZE)))
const topicPageCount = computed(() => Math.max(1, Math.ceil(visibleTopics.value.length / TOPIC_PAGE_SIZE)))
const pagedOpponentCards = computed(() => opponentCards.value.slice(
  (opponentPage.value - 1) * OPPONENT_PAGE_SIZE, opponentPage.value * OPPONENT_PAGE_SIZE))
const pagedTopics = computed(() => visibleTopics.value.slice(
  (topicPage.value - 1) * TOPIC_PAGE_SIZE, topicPage.value * TOPIC_PAGE_SIZE))
const textDialog = ref<{ kind: 'persona' | 'topic'; title: string; body: string } | null>(null)
const opponentChoice = computed({
  get: () => opponentId.value ? `custom-${opponentId.value}` : aiStyle.value,
  set(value: string) {
    if (value.startsWith('custom-')) {
      opponentId.value = value.slice(7)
      aiStyle.value = DEFAULT_AI_STYLE
      if (!selectedCupStage.value && selectedOpponent.value) difficulty.value = selectedOpponent.value.difficulty
      return
    }
    opponentId.value = ''
    aiStyle.value = value as AIStyle
    const official = opponents.value.find(item => item.official && item.style === value)
    if (!selectedCupStage.value && official) difficulty.value = official.difficulty
  },
})
const editorKind = ref<'topics' | 'opponents'>()
const stance = ref<Stance>('pro')
const proSpeaksFirst = ref(true)
const aiStyle = ref<AIStyle>(DEFAULT_AI_STYLE)
const styleDescriptions: Record<AIStyle, string> = {
  logical: '梳理前提与推理，逐层拆解论证。',
  aggressive: '追问论证漏洞，快速推进交锋。',
  empathic: '关注处境与价值冲突，从具体体验切入。',
  data: '重视事实、来源与证据的适用范围。',
}
const difficulty = ref<DebateDifficulty>('beginner')
const practice = ref(false)
const cupStage = ref<CupStageId>()
const difficultyLabels: Record<DebateDifficulty, string> = {
  beginner: '入门 · 600–800 字',
  varsity: '校队 · 800–1100 字',
  national: '国赛级 · 1000–1400 字',
}
const difficultyWordRanges: Record<DebateDifficulty, string> = {
  beginner: '600–800 字',
  varsity: '800–1100 字',
  national: '1000–1400 字',
}
const cupIntensityFallback: Record<CupStageId, string> = {
  prelim: '入门启蒙',
  quarter: '校队攻防',
  semi: '国赛强攻',
  final: '巅峰决赛',
}
const cupDifficulty: Record<DebateDifficulty, string> = { beginner: '入门', varsity: '校队', national: '国赛级' }
const selectedCupStage = computed(() => props.cup?.stages.find(stage => stage.id === cupStage.value))
const selectedOpponentLabel = computed(() => selectedOpponent.value?.name ?? AI_STYLE_LABELS[aiStyle.value])
function cupStageLocked(stage: CupStageId) {
  return !!props.cup && cupStageIds.indexOf(stage) > cupStageIds.indexOf(props.cup.unlocked_stage)
}
function cupStageIntensity(stage: { id: CupStageId; intensity_label?: string }) {
  return stage.intensity_label?.trim() || cupIntensityFallback[stage.id]
}
function cupStageLabel(stage: { id: CupStageId; name: string; intensity_label?: string }) {
  return `${stage.name} · ${cupStageIntensity(stage)}`
}
function cupStageWordRange(stage: { difficulty: DebateDifficulty; word_range?: string }) {
  return stage.word_range?.trim() || difficultyWordRanges[stage.difficulty]
}
function selectCupStage(id?: CupStageId) {
  const stage = props.cup?.stages.find(item => item.id === id)
  cupStage.value = stage?.id
  if (stage) {
    difficulty.value = stage.difficulty
    aiStyle.value = stage.ai_style
  }
}
const loading = ref(false)
const loaded = ref(false)
const creating = ref(false)
const loadError = ref('')
const createError = ref('')
const createdDebate = ref<Debate | null>(null)
const creationUncertain = ref(false)
const id = useId()
const formDisabled = computed(() => blocked.value || loading.value || creating.value || !!createdDebate.value || creationUncertain.value)
const canSubmit = computed(() => !formDisabled.value && !!selectedTopicId.value && (catalogTopics.value
  ? !!selectedCatalogTopic.value : topics.value.some(topic => topic.id === selectedTopicId.value)))
watch(topicFilter, () => { topicPage.value = 1 })
watch(() => visibleTopics.value.length, () => {
  if (topicPage.value > topicPageCount.value) topicPage.value = topicPageCount.value
})
watch(() => opponentCards.value.length, () => {
  if (opponentPage.value > opponentPageCount.value) opponentPage.value = opponentPageCount.value
})
watch(creating, value => emit('creating', value), { flush: 'sync' })
watch(creationUncertain, value => emit('uncertain', value), { flush: 'sync' })
let version = 0
let catalogVersion = 0
let catalogAccount = 0
let disposed = false
function current(request: number) { return !disposed && request === version }

async function loadCatalog() {
  const latest = ++catalogVersion
  const account = catalogAccount
  catalogLoading.value = true
  const catalog = createNeonCatalogApi(currentAuth.value.client)
  try {
    const [newTopics, newOpponents] = await Promise.all([catalog.topics(), catalog.opponents()])
    if (disposed || latest !== catalogVersion || account !== catalogAccount) return
    catalogTopics.value = newTopics.items
    opponents.value = newOpponents.items
    if (selectedTopicId.value && !selectedCatalogTopic.value) selectedTopicId.value = ''
    if (opponentId.value && !selectedOpponent.value) opponentId.value = ''
  } catch {
    // 保留已读取的目录，用户可以手动刷新。
  } finally {
    if (!disposed && latest === catalogVersion && account === catalogAccount) catalogLoading.value = false
  }
}

async function loadTopics() {
  if (formDisabled.value) return
  const request = ++version
  loading.value = true
  loadError.value = ''
  createError.value = ''
  try {
    const items = await listTopics(currentAuth.value.client)
    if (!current(request)) return
    topics.value = items
    if (!catalogTopics.value && !items.some(topic => topic.id === selectedTopicId.value)) selectedTopicId.value = ''
  } catch (error) {
    if (!current(request)) return
    topics.value = []
    selectedTopicId.value = ''
    loadError.value = error instanceof ApiError ? error.message : '辩题加载失败，请手动重试。'
  } finally {
    if (current(request)) { loading.value = false; loaded.value = true; void loadCatalog() }
  }
}

function useCreatedTopic(topic: NeonTopic, topicDifficulty: DebateDifficulty) {
  catalogTopics.value = [...(catalogTopics.value ?? []).filter(item => neonTopicKey(item) !== neonTopicKey(topic)), topic]
  if (!selectedCupStage.value && !selectedOpponent.value) difficulty.value = topicDifficulty
  startTopic(neonTopicKey(topic))
}

function useCreatedOpponent(opponent: NeonOpponent) {
  opponents.value = [...opponents.value.filter(item => item.id !== opponent.id || item.official), opponent]
  opponentChoice.value = `custom-${opponent.id}`
  void loadCatalog()
}

function handleTopicRemoved(removedId: string) {
  if (catalogTopics.value) {
    catalogTopics.value = catalogTopics.value.filter(item => item.official || item.id !== removedId)
  }
  if (selectedTopicId.value === `custom-${removedId}`) {
    selectedTopicId.value = ''
  }
}

function handleOpponentRemoved(removedId: string) {
  opponents.value = opponents.value.filter(item => item.official || item.id !== removedId)
  if (opponentId.value === removedId) {
    opponentChoice.value = DEFAULT_AI_STYLE
  }
}

function personaText(opponent: OpponentCard) {
  return opponent.item?.persona || styleDescriptions[opponent.value as AIStyle] || ''
}

function chooseOpponent(value: string) {
  if (formDisabled.value) return
  opponentChoice.value = value
}

function isLongText(value: string, limit: number) {
  return [...value].length > limit
}

function openPersonaDialog(opponent: OpponentCard) {
  textDialog.value = { kind: 'persona', title: `${opponent.name} · 人设全文`, body: personaText(opponent) }
}

function openTopicDialog(topic: Topic & { item?: NeonTopic }) {
  textDialog.value = { kind: 'topic', title: topic.title, body: topic.description }
}

function topicRank(topicId: string) {
  return visibleTopics.value.findIndex(topic => topic.id === topicId) + 1
}

function previousOpponentPage() {
  if (opponentPage.value > 1) opponentPage.value--
}

function nextOpponentPage() {
  if (opponentPage.value < opponentPageCount.value) opponentPage.value++
}

function previousTopicPage() {
  if (topicPage.value > 1) topicPage.value--
}

function nextTopicPage() {
  if (topicPage.value < topicPageCount.value) topicPage.value++
}

function startTopic(topicId: string) {
  if (formDisabled.value) return
  selectedTopicId.value = topicId
  void create()
}

async function create() {
  if (!canSubmit.value) return
  // 同步置位：DOM 更新 disabled 前连续提交也不能创建两个不同会话。
  creating.value = true
  createError.value = ''
  const request = ++version
  try {
    const topic = selectedCatalogTopic.value && !selectedCatalogTopic.value.official
      ? { neon_topic_id: selectedCatalogTopic.value.id }
      : { topic_id: selectedTopicId.value }
    const debate = await createDebate({ ...topic, user_stance: stance.value, ai_style: aiStyle.value,
        pro_speaks_first: proSpeaksFirst.value,
        ...(difficulty.value === 'beginner' ? {} : { difficulty: difficulty.value }),
        ...(practice.value ? { practice: true } : {}),
        ...(cupStage.value ? { cup_stage: cupStage.value } : {}),
        ...(selectedOpponent.value ? { neon_opponent_id: selectedOpponent.value.id } : {}) }, currentAuth.value.client)
    if (!current(request)) return
    createdDebate.value = debate
    emit('created', debate)
  } catch (error) {
    if (!current(request)) return
    // 草稿保留在表单内：超长、服务端错误与结果不明都不清空用户输入。
    createError.value = error instanceof ApiError ? error.message : '创建会话未获确认。'
    // 创建不是幂等操作；仅明确在创建前拒绝的状态允许修正/手动重提，其余先查历史。
    creationUncertain.value = !(error instanceof ApiError) || error.kind !== 'http'
      || ![400, 401, 403, 404, 429].includes(error.status ?? 0)
    if (creationUncertain.value) createError.value = '未能确认创建结果，请先查看历史会话，避免重复创建。'
  } finally { if (current(request)) creating.value = false }
}
watch([() => currentAuth.value, () => currentAuth.value.state.status, () => currentAuth.value.state.user?.id], () => {
  // 账号变化立即作废在途响应，旧用户的结果不能回填到新视图；草稿随账号清理。
  version++
  catalogAccount++
  catalogTopics.value = null; opponents.value = []; opponentId.value = ''; catalogLoading.value = false; topicFilter.value = 'all'
  opponentPage.value = 1; topicPage.value = 1; textDialog.value = null
  topics.value = []; selectedTopicId.value = ''; stance.value = 'pro'; proSpeaksFirst.value = true; aiStyle.value = DEFAULT_AI_STYLE
  difficulty.value = 'beginner'
  practice.value = false
  cupStage.value = undefined
  editorKind.value = undefined
  loading.value = false; loaded.value = false; creating.value = false
  loadError.value = ''; createError.value = ''; createdDebate.value = null; creationUncertain.value = false
  void loadTopics()
}, { immediate: true, flush: 'sync' })
watch(blocked, value => { if (!value && !loaded.value && !loading.value) void loadTopics() })
onUnmounted(() => { disposed = true; version++ })
</script>

<template>
  <section class="topics-view" aria-label="辩题列表视图" data-view="topics" :aria-busy="loading || creating">
    <div class="view-header">
      <div>
        <h2>辩题大厅</h2>
        <p class="muted">选择 AI 辩手、持方与辩题，进入竞技场。</p>
      </div>
      <div class="heading-actions">
        <Button :disabled="formDisabled" @click="loadTopics">{{ loading ? '加载中…' : loadError ? '重试加载辩题' : '刷新辩题' }}</Button>
      </div>
    </div>
    <section v-if="cup" class="lobby-panel cup-preview" aria-label="思弈杯">
      <div class="cup-heading">
        <div>
          <h3><IconTrophy aria-hidden="true" />思弈杯 · 四阶晋级赛制</h3>
          <p class="muted">当前 ELO {{ cup.elo }}<template v-if="cup.rank"> · 第 {{ cup.rank }} 名</template></p>
        </div>
        <Button :disabled="formDisabled" @click="selectCupStage(cup.recommended_stage)">按我的 ELO 智能匹配难度</Button>
      </div>
      <div class="cup-stages">
        <button v-for="stage in cup.stages" :key="stage.id" type="button" :aria-pressed="cupStage === stage.id"
          :disabled="formDisabled" :data-cup-stage="stage.id"
          :data-cup-intensity="stage.id === 'semi' || stage.id === 'final' ? 'peak' : 'base'"
          @click="selectCupStage(stage.id)">
          <strong>{{ cupStageLabel(stage) }}</strong>
          <small>{{ cupDifficulty[stage.difficulty] }} · {{ cupStageWordRange(stage) }} · {{ cupStageLocked(stage.id) ? '可练手' : '已解锁' }}</small>
          <span class="stage-description">{{ stage.explanation }}</span>
        </button>
      </div>
      <div v-if="selectedCupStage" class="cup-heading">
        <p>{{ cupStageLabel(selectedCupStage) }} · {{ cupStageWordRange(selectedCupStage) }} · AI 风格 {{ AI_STYLE_LABELS[selectedCupStage.ai_style] }}。已选 AI 辩手：{{ selectedOpponentLabel }}。{{ selectedCupStage.explanation }}
          <strong v-if="cupStageLocked(selectedCupStage.id)">该赛段当前只用于练手。</strong></p>
        <Button type="text" :disabled="formDisabled" @click="selectCupStage()">切回普通练习</Button>
      </div>
    </section>
    <section v-else-if="authenticated" class="lobby-panel cup-preview" aria-label="思弈杯">
      <div class="cup-heading">
        <div><h3><IconTrophy aria-hidden="true" />思弈杯 · 四阶晋级赛制</h3><p class="muted">杯赛数据暂不可用</p></div>
        <Button disabled>按我的 ELO 智能匹配难度</Button>
      </div>
    </section>
    <p v-if="!authenticated" role="status">请先登录，再选择辩题。</p>
    <p v-else-if="loading" role="status">正在加载辩题…</p>
    <Alert v-if="loadError" type="error" :title="loadError" role="alert" />
    <p v-if="authenticated && loaded && !loading && !loadError && !(catalogTopics?.length ?? topics.length)" role="status">暂无可用辩题，请稍后刷新。</p>
    <form v-if="authenticated" @submit.prevent="create">
      <section class="lobby-panel" :aria-labelledby="`${id}-opponents-title`">
        <div class="section-heading">
          <h3 :id="`${id}-opponents-title`"><IconUserGroup aria-hidden="true" />第一步：选择 AI 辩手与持方</h3>
          <div class="persona-actions">
            <Button class="catalog-entry" :disabled="formDisabled || catalogLoading" @click="editorKind = 'opponents'">自定义 AI 辩手</Button>
            <div class="stance-switch" role="group" aria-label="选择你的立场">
              <button type="button" :aria-pressed="stance === 'pro'" :disabled="formDisabled" @click="stance = 'pro'">我持正方</button>
              <button type="button" :aria-pressed="stance === 'con'" :disabled="formDisabled" @click="stance = 'con'">我持反方</button>
            </div>
            <label class="opening-toggle" :for="`${id}-pro-first`">
              <input :id="`${id}-pro-first`" v-model="proSpeaksFirst" type="checkbox" :disabled="formDisabled" />
              <span class="opening-track" aria-hidden="true"><span class="opening-thumb"></span></span>
              <span>默认正方先发言</span>
            </label>
          </div>
        </div>
        <p v-if="stance === 'con' && proSpeaksFirst" class="opening-hint" role="note">
          <span class="opening-hint-dot" aria-hidden="true"></span>
          开场后由 AI 正方一辩先行立论，你再接续反击。
        </p>
        <div class="persona-grid" aria-label="AI 辩手卡片">
          <article
            v-for="opponent in pagedOpponentCards" :key="opponent.value" class="persona-card"
            :data-opponent-id="opponent.value"
            :aria-pressed="opponentChoice === opponent.value"
            :aria-disabled="formDisabled"
            @click="chooseOpponent(opponent.value)"
          >
            <button
              type="button"
              class="persona-select"
              :disabled="formDisabled"
              @click.stop="chooseOpponent(opponent.value)"
            >
              <span class="persona-heading">
                <strong>{{ opponent.name }}</strong>
                <span class="pill">{{ opponent.item ? cupDifficulty[opponent.item.difficulty] : '系统预设' }}</span>
              </span>
              <span v-if="opponent.item" class="persona-meta">
                <span>{{ opponent.item.tag }}</span>
                <span v-if="!opponent.item.official" class="heat">{{ opponent.item.public ? `热度 ${opponent.item.heat}` : '仅本人可见' }}</span>
              </span>
              <span class="muted persona-description" :class="{ clamped: isLongText(personaText(opponent), 64) }">{{ personaText(opponent) }}</span>
            </button>
            <button v-if="isLongText(personaText(opponent), 64)" type="button" class="text-expand" @click.stop="openPersonaDialog(opponent)">查看全文</button>
          </article>
        </div>
        <nav v-if="opponentPageCount > 1" class="pager" aria-label="AI 辩手翻页">
          <button type="button" :disabled="formDisabled || opponentPage <= 1" @click="previousOpponentPage">上一页</button>
          <span>第 {{ opponentPage }} / {{ opponentPageCount }} 页 · 共 {{ opponentCards.length }} 位</span>
          <button type="button" :disabled="formDisabled || opponentPage >= opponentPageCount" @click="nextOpponentPage">下一页</button>
        </nav>
        <p class="auto-hint">
          <template v-if="selectedCupStage">
            <strong>当前赛段：{{ cupStageLabel(selectedCupStage) }}</strong>
            <span>{{ cupDifficulty[selectedCupStage.difficulty] }} · {{ cupStageWordRange(selectedCupStage) }}</span>
            <span>AI 辩手：{{ selectedOpponentLabel }}</span>
          </template>
          <template v-else>
            <span>点选卡片即选定 AI 辩手，交锋难度自动跟随流派带出。</span>
            <strong>{{ difficultyLabels[difficulty] }}</strong>
            <span>AI 辩手：{{ selectedOpponentLabel }}</span>
          </template>
          <span v-if="selectedOpponent" class="persona-note">{{ selectedOpponent.persona }}</span>
        </p>
        <label class="practice-line" :for="`${id}-practice`">
          <input :id="`${id}-practice`" v-model="practice" type="checkbox" :disabled="formDisabled" />
          <span>本地演示练习局（不计正式积分）</span>
        </label>
      </section>
      <section class="lobby-panel step-panel">
        <div class="section-heading topic-heading">
          <h3><IconBook aria-hidden="true" />第二步：选择辩题并进入竞技场</h3>
          <Button class="custom-entry" :disabled="formDisabled || catalogLoading" @click="editorKind = 'topics'">自定义新辩题</Button>
        </div>
        <div v-if="catalogTopics" class="topic-filters" aria-label="辩题主题">
          <button type="button" :aria-pressed="topicFilter === 'hot'" @click="topicFilter = 'hot'">热门榜</button>
          <button type="button" :aria-pressed="topicFilter === 'all'" @click="topicFilter = 'all'">全部</button>
          <button v-for="(label, category) in neonCategoryLabels" :key="category" type="button"
            :aria-pressed="topicFilter === category" @click="topicFilter = category">{{ label }}</button>
        </div>
        <p v-if="catalogTopics && !visibleTopics.length">这个主题暂无辩题。</p>
        <div class="topic-grid">
          <article v-for="topic in pagedTopics" :key="topic.id" class="topic-option" :class="{ selected: selectedTopicId === topic.id }" :data-topic-id="topic.id">
            <label>
              <input v-model="selectedTopicId" type="radio" :name="`${id}-topic`" :value="topic.id">
              <span class="topic-content">
                <span v-if="!topic.item" class="pill topic-label">辩题</span>
                <span v-if="topic.item" class="topic-meta">
                  <span v-if="topicFilter === 'hot'" class="pill topic-rank">TOP {{ topicRank(topic.id) }}</span>
                  <span class="pill">{{ neonCategoryLabels[topic.item.category] }}</span>
                  <span class="heat">{{ topic.item.public ? `${topic.item.heat} 人交锋` : '仅本人可见' }}</span>
                </span>
                <strong>{{ topic.title }}</strong>
                <span class="description" :class="{ clamped: isLongText(topic.description, 78) }">{{ topic.description }}</span>
              </span>
            </label>
            <button v-if="isLongText(topic.description, 78)" type="button" class="text-expand topic-expand" @click="openTopicDialog(topic)">查看全文</button>
            <div class="topic-actions">
              <button type="button" class="start-debate" :disabled="formDisabled" @click="startTopic(topic.id)">立即开辩</button>
              <TopicPublicReports v-if="topic.item?.public" :topic-id="topic.id" :topic-title="topic.title" />
            </div>
          </article>
        </div>
        <nav v-if="topicPageCount > 1" class="pager" aria-label="辩题翻页">
          <button type="button" :disabled="formDisabled || topicPage <= 1" @click="previousTopicPage">上一页</button>
          <span>第 {{ topicPage }} / {{ topicPageCount }} 页 · 共 {{ visibleTopics.length }} 题</span>
          <button type="button" :disabled="formDisabled || topicPage >= topicPageCount" @click="nextTopicPage">下一页</button>
        </nav>
        <Alert v-if="createError" type="error" :title="createError" role="alert" />
        <p v-if="creationUncertain" class="lobby-status" role="status">创建结果尚未确认。请先查看历史会话，核实是否已创建，避免重复创建。</p>
        <p v-if="createdDebate" class="lobby-status" role="status">会话已创建。</p>
      </section>
    </form>
    <Modal
      v-if="textDialog"
      :visible="!!textDialog"
      :title="textDialog?.title"
      :footer="false"
      :esc-to-close="true"
      modal-class="neon-text-modal"
      width="min(560px, calc(100vw - 32px))"
      @cancel="textDialog = null"
    >
      <div class="text-dialog">
        <span class="text-dialog-kind">{{ textDialog?.kind === 'persona' ? 'AI 辩手人设' : '辩题背景' }}</span>
        <p>{{ textDialog?.body }}</p>
      </div>
    </Modal>
    <NeonCatalogEditor v-if="authenticated && (catalogTopics || editorKind)" :key="currentAuth.state.user?.id"
      v-model:editor-kind="editorKind" :client="currentAuth.client" :topics="catalogTopics ?? []" :opponents="opponents"
      :show-management="!!catalogTopics" :disabled="formDisabled || catalogLoading" @changed="loadCatalog"
      @topic-created="useCreatedTopic" @opponent-created="useCreatedOpponent"
      @topic-removed="handleTopicRemoved" @opponent-removed="handleOpponentRemoved" />
  </section>
</template>

<style scoped>
.topics-view { display: grid; gap: 24px; min-width: 0; }
.topics-view form { display: grid; gap: 24px; }
.view-header, .section-heading, .cup-heading { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
.view-header { align-items: flex-end; }
.view-header h2 { margin: 0; color: var(--app-text); font: 700 24px/1.3 var(--app-serif); }
.view-header p, .cup-heading p { margin: 4px 0 0; }
.section-heading h3, .cup-heading h3 { margin: 0; font-size: 14px; font-weight: 700; }
.lobby-panel, .topic-option {
  border: 1px solid var(--app-border);
  border-radius: var(--df-card-radius);
  background: var(--app-surface);
  box-shadow: var(--df-card-shadow);
}
.lobby-panel { display: grid; gap: 16px; padding: 20px; min-width: 0; }
.cup-heading > .arco-btn { color: var(--df-amber-900); border: 1px solid var(--df-amber-200); border-radius: 12px; background: var(--df-gold-light); }
.cup-stages { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
.cup-stages button { position: relative; display: grid; gap: 4px; padding: 12px 14px; border: 1px solid var(--app-border); border-radius: 12px; color: var(--app-text); background: var(--df-inset-bg); text-align: left; transition: border-color .15s, background-color .15s, box-shadow .15s; }
/* 四阶晋级阶梯：桌面并排时用细箭头串联“初赛 → 决赛”。 */
.cup-stages button::after { content: "→"; position: absolute; top: 50%; right: -13px; transform: translateY(-50%); color: var(--df-gold); font: 700 13px/1 var(--df-font-body); pointer-events: none; }
.cup-stages button:last-child::after { content: none; }
.cup-stages button:hover { border-color: var(--df-amber-500); }
.cup-stages button[aria-pressed='true'] { border-color: var(--df-amber-500); background: var(--df-gold-light); box-shadow: 0 0 0 2px color-mix(in srgb, var(--df-amber-200) 70%, transparent); }
.cup-stages button[data-cup-stage='semi'] { border-color: var(--df-amber-300); background: linear-gradient(155deg, color-mix(in srgb, var(--df-gold-light) 65%, var(--df-surface)), var(--df-surface)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--df-amber-300) 45%, transparent); }
.cup-stages button[data-cup-stage='final'] { border-color: var(--df-red-200); background: linear-gradient(155deg, color-mix(in srgb, var(--df-pro-light) 75%, var(--df-surface)), var(--df-surface)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--df-red-200) 55%, transparent); }
.cup-stages button[data-cup-stage='semi'] strong { color: var(--df-amber-800); }
.cup-stages button[data-cup-stage='final'] strong { color: var(--df-pro); }
.cup-stages button[data-cup-stage='semi'][aria-pressed='true'] { border-color: var(--df-amber-500); background: var(--df-gold-light); box-shadow: 0 0 0 2px color-mix(in srgb, var(--df-amber-300) 60%, transparent); }
.cup-stages button[data-cup-stage='final'][aria-pressed='true'] { border-color: var(--df-pro); background: var(--df-pro-light); box-shadow: 0 0 0 2px color-mix(in srgb, var(--df-red-200) 70%, transparent); }
.cup-stages small { color: var(--app-text-muted); font-size: 12px; line-height: 1.5; }
.persona-grid, .topic-grid { display: grid; gap: 12px; }
.persona-card { display: flex; flex-direction: column; gap: 6px; min-width: 0; height: 100%; padding: 14px; border: 1px solid var(--app-border); border-radius: 12px; color: var(--app-text); background: var(--app-surface); text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.persona-card:hover { border-color: var(--df-stone-300); background: var(--df-stone-50); }
.persona-card:has(.persona-select:focus-visible) { outline: 2px solid var(--app-accent); outline-offset: 2px; }
.persona-card[aria-pressed='true'], .topic-option.selected { border-color: var(--app-pro); box-shadow: 0 0 0 2px var(--app-pro-pale); }
.persona-card[aria-pressed='true'] { background: var(--app-pro-pale); }
.persona-card[aria-disabled='true'] { opacity: .7; cursor: not-allowed; }
.persona-select { display: grid; flex: 1; align-content: start; gap: 8px; width: 100%; padding: 0; border: 0; color: inherit; background: transparent; text-align: left; font: inherit; overflow-wrap: anywhere; }
.persona-description { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 4; }
.persona-description:not(.clamped) { -webkit-line-clamp: unset; }
.text-expand { align-self: flex-start; padding: 0; border: 0; color: var(--app-pro); background: transparent; font-size: 11px; font-weight: 600; line-height: 1.5; }
.text-expand:hover { color: var(--df-red-700); text-decoration: underline; }
.persona-heading, .persona-meta, .topic-meta { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 5px; }
.persona-meta { color: var(--app-con); font-size: 11px; }
.pill, .heat { font-size: 11px; }
.pill { padding: 2px 8px; border-radius: 999px; background: var(--app-background); color: var(--app-text-muted); }
.topic-rank { background: var(--app-pro-pale); color: var(--app-pro); }
.heat { color: var(--df-amber-800); }
.muted, .description { color: var(--app-text-muted); font-size: 12px; line-height: 1.7; }
.topic-filters, .topic-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.topic-filters button { padding: 5px 12px; border: 1px solid var(--app-border); border-radius: 999px; color: var(--app-text); background: var(--app-surface); font-size: 12px; }
.topic-filters button[aria-pressed='true'] { border-color: var(--df-ink); color: var(--df-surface); background: var(--df-ink); }
.topic-option { display: flex; flex-direction: column; justify-content: space-between; gap: 16px; padding: 16px; overflow-wrap: anywhere; border-radius: var(--df-radius-xl); }
.topic-option label { display: flex; align-items: flex-start; gap: 8px; cursor: pointer; }
.topic-content { display: grid; gap: 8px; flex: 1; min-width: 0; }
.topic-label { width: fit-content; }
.topic-content strong { font: 700 16px/1.4 var(--app-serif); }
.start-debate { flex: 1; min-height: 38px; padding: 8px 14px; border: 0; border-radius: 10px; color: #fff; background: var(--app-pro); box-shadow: 0 1px 2px rgba(28, 25, 23, .12); font: 650 12px/16px var(--df-font-body); }
.start-debate:hover:not(:disabled) { background: var(--df-red-700); }
.start-debate:disabled { color: #fff; background: var(--df-stone-300); opacity: 1; }
.topic-actions :deep(.past-reports) { flex: 1; min-height: 38px; margin: 0; padding: 8px 12px; border: 1px solid var(--app-border); border-radius: 10px; color: var(--app-text-muted); background: var(--app-background); font: 600 12px/16px var(--df-font-body); }
.topic-actions :deep(.past-reports:hover) { border-color: var(--app-pro); color: var(--app-pro); background: var(--app-pro-pale); }
.description { display: block; white-space: pre-wrap; }
.description.clamped { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 4; white-space: normal; }
.topic-expand { margin-top: -8px; }
.lobby-status { margin: 0; color: var(--app-text-muted); font-size: 12px; line-height: 1.6; }
.stance-switch { display: inline-flex; gap: 2px; padding: 3px; border: 1px solid var(--app-border); border-radius: 999px; background: var(--app-background); }
.stance-switch button { padding: 6px 14px; border: 0; border-radius: 999px; color: var(--app-text-muted); background: transparent; font: 600 12px/16px var(--df-font-body); }
.stance-switch button[aria-pressed='true'] { color: var(--app-text); background: var(--df-surface); box-shadow: 0 1px 3px rgba(28, 25, 23, .14); }
.stance-switch button:disabled { opacity: .55; }
.opening-toggle { display: inline-flex; align-items: center; gap: 7px; min-height: 32px; padding: 4px 10px 4px 8px; border: 1px solid var(--app-border); border-radius: 999px; color: var(--app-text); background: var(--app-surface); font: 600 11px/16px var(--df-font-body); cursor: pointer; transition: border-color .15s, background-color .15s; }
.opening-toggle:hover { border-color: var(--df-amber-300); background: var(--df-gold-light); }
.opening-toggle input { position: absolute; width: 1px; height: 1px; margin: 0; opacity: 0; pointer-events: none; }
.opening-track { position: relative; flex: none; width: 30px; height: 17px; border-radius: 999px; background: var(--df-stone-300); transition: background-color .18s ease; }
.opening-thumb { position: absolute; top: 2px; left: 2px; width: 13px; height: 13px; border-radius: 50%; background: var(--df-surface); box-shadow: 0 1px 2px rgba(28, 25, 23, .28); transition: transform .18s ease; }
.opening-toggle input:checked + .opening-track { background: var(--app-pro); }
.opening-toggle input:checked + .opening-track .opening-thumb { transform: translateX(13px); }
.opening-toggle input:focus-visible + .opening-track { outline: 2px solid var(--app-accent); outline-offset: 2px; }
.opening-toggle:has(input:disabled) { cursor: not-allowed; opacity: .6; }
.opening-hint { display: flex; align-items: center; gap: 8px; margin: 0; padding: 9px 12px; border: 1px solid var(--df-blue-200); border-radius: 10px; color: var(--df-con); background: color-mix(in srgb, var(--df-con-light) 72%, transparent); font-size: 12px; line-height: 1.6; }
.opening-hint-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--df-con); box-shadow: 0 0 0 3px rgb(29 78 216 / .12); }
.auto-hint { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin: 0; padding: 10px 12px; border: 1px solid var(--app-border); border-radius: 10px; color: var(--app-text-muted); background: var(--df-inset-bg); font-size: 12px; line-height: 1.6; }
.auto-hint strong { color: var(--app-text); font-weight: 650; }
.persona-note { display: -webkit-box; flex-basis: 100%; overflow: hidden; color: var(--app-text-muted); -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.practice-line { justify-self: start; display: inline-flex; align-items: center; gap: 6px; color: var(--app-text-muted); font-size: 12px; line-height: 1.55; cursor: pointer; }
.practice-line input { accent-color: var(--app-pro); }
.pager { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 8px; color: var(--app-text-muted); font-size: 11px; }
.pager button { min-height: 32px; padding: 5px 12px; border: 1px solid var(--app-border); border-radius: 999px; color: var(--app-text); background: var(--app-surface); font-size: 11px; font-weight: 600; }
.pager button:hover:not(:disabled) { border-color: var(--df-amber-200); color: var(--df-amber-800); background: var(--df-gold-light); }
.pager button:disabled { opacity: .4; cursor: not-allowed; }
.text-dialog { display: grid; gap: 8px; }
.text-dialog-kind { justify-self: start; padding: 2px 9px; border: 1px solid var(--df-amber-200); border-radius: 999px; color: var(--df-amber-800); background: var(--df-gold-light); font-size: 11px; font-weight: 700; }
.text-dialog p { margin: 0; color: var(--df-stone-700); font-size: 13px; line-height: 1.8; white-space: pre-wrap; overflow-wrap: anywhere; }
:global(.neon-text-modal) { max-height: calc(100vh - 32px); overflow: hidden auto; border: 1px solid var(--df-card-border); border-radius: var(--df-card-radius); }
:global(.neon-text-modal .arco-modal-header) { border-bottom: 1px solid var(--df-stone-100); }
@media (max-width: 767px) {
  .cup-stages button::after { content: "↓"; top: auto; right: 50%; bottom: -13px; transform: translateX(50%); }
}
@media (min-width: 768px) {
  .persona-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .topic-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .cup-stages { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .cup-stages button:nth-child(2n):not(:last-child)::after { content: none; }
}
@media (min-width: 1024px) {
  .cup-stages { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .cup-stages button:nth-child(2n):not(:last-child)::after { content: "→"; }
  .topic-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
.heading-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.heading-actions .arco-btn { min-height: 36px; border-radius: 12px; font-weight: 600; }
.custom-entry:not([disabled]), .catalog-entry:not([disabled]) { min-height: 34px; border: 1px solid var(--df-stone-300); border-radius: 10px; color: var(--df-stone-700); background: var(--df-surface); box-shadow: none; font-weight: 600; }
.custom-entry:not([disabled]):hover, .catalog-entry:not([disabled]):hover { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-pro-light); }
.cup-heading h3, .section-heading h3 { display: flex; align-items: center; gap: 8px; }
.cup-heading h3 svg { color: var(--df-gold); }
.section-heading svg { color: var(--app-con); }
.topic-heading svg { color: var(--app-pro); }
.persona-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.stage-description { color: var(--app-text-muted); font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
.topic-option label { position: relative; }
.topic-option input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.topic-option label:has(:focus-visible) { outline: 2px solid var(--app-accent); outline-offset: 3px; border-radius: 4px; }
.topic-option:hover { border-color: var(--df-stone-300); box-shadow: var(--df-shadow-md); }
.topics-view :deep(.arco-btn-primary:not([disabled])) { border-color: var(--app-pro); background-color: var(--app-pro); }
.topics-view :deep(.arco-btn-primary:not([disabled]):hover) { border-color: #b33125; background-color: #b33125; }
@media (min-width: 1024px) {
  .persona-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
</style>
