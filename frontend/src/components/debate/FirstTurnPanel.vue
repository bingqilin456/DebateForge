<script setup lang="ts">
import { ApiError } from '../../api/client'
import { USER_CONTENT_MAX_CHARS } from '../../shared/limits'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { Button, Modal } from '@arco-design/web-vue'
import { AI_STYLE_LABELS } from '../../debate/styles'
import type { AuthState } from '../../auth/state'
import { createDebate, createDebateApi, hasNonWhitespace, isEntityId } from '../../api/debate'
import { createFirstTurnState } from '../../debate/firstTurn'
import { localFrameworks, sampleArguments, useArena } from '../../debate/arena'
import { useArenaVoice } from '../../debate/arenaVoice'
import { playArenaSound } from '../../debate/arenaSound'
import { scrollMarkIntoCenter } from '../../utils/scrollToMark'
import ArenaIcon from './ArenaIcon.vue'
import ArenaProgress from './ArenaProgress.vue'
import AnnotatedText from './AnnotatedText.vue'
import SafeMarkdown from '../SafeMarkdown.vue'
import AnnotationPanel from './AnnotationPanel.vue'
import { createAnnotationApi } from '../../api/annotations'
import type { AnnotationItem, MessageRole, Debate, PersonalModelStatus } from '../../types/api'
import { ANNOTATION_STYLES, annotationEntryKey, projectAnnotations } from '../../debate/annotations'

const props = defineProps<{ auth: AuthState; route: string; modelStatus?: PersonalModelStatus }>()
const emit = defineEmits<{
  'new-practice': []
  'open-history': []
  restarted: [debate: Debate]
  'restart-pending': [pending: boolean]
}>()
const api = createDebateApi(props.auth.client)
const annotationApi = createAnnotationApi(props.auth.client)
const panel = createFirstTurnState(api)
const {
  detail, busy, uncertain, draft, notice, id, streamText, streaming, streamRound,
  nextRound, canSend, canRetryTurn,
} = panel
const input = ref('')
const feedRef = ref<HTMLElement | null>(null)
const followFeed = ref(true)
type ArenaToolboxTab = 'coach' | 'clash' | 'stream'
const railTab = ref<ArenaToolboxTab>('coach')
const annotationPanelRef = ref<InstanceType<typeof AnnotationPanel> | null>(null)
const annotationItems = ref<Map<string, AnnotationItem[]>>(new Map())
const selectedAnnotation = ref<string | null>(null)
const showAnnotations = ref(true)
const drawerOpen = ref(false)
const toolboxToggle = ref<HTMLButtonElement | null>(null)
const draftNotice = ref('')
const frameworkDialog = ref(false)
const timing = ref<{ round: number; start: number; first: number; elapsed: number }>()
const streamLog = ref<string[]>([])
const optimistic = ref<{ round: number; content: string; createdAt: string } | null>(null)
const openingRequesting = ref(false)
const openingError = ref('')
let openingRequestedFor = ''
let loadedSessionId = ''
let lastAnnotationCount = 0
const ARENA_DRAFT_PREFIX = 'siyige.arena.draft.'
const DRAWER_STORAGE_KEY = 'siyige.arena.drawer'
let suppressDraftSave = false
let lastDraftKey = ''
const annotationCount = computed(() => {
  let total = 0
  for (const items of annotationItems.value.values()) total += items.length
  return total
})
const annotationCountLabel = computed(() => annotationCount.value > 99 ? '99+' : String(annotationCount.value))
const outputRate = computed(() => {
  const sample = timing.value
  if (!sample?.first || sample.elapsed <= sample.first) return null
  const turn = detail.value?.turns.find(item => item.round_no === sample.round && item.status === 'completed')
  return turn?.output_tokens == null ? null : turn.output_tokens * 1000 / (sample.elapsed - sample.first)
})
const alignment = computed(() => {
  let total = 0
  let matched = 0
  for (const message of detail.value?.turns.flatMap(turn => turn.messages) ?? []) {
    const items = annotationItems.value.get(message.id) ?? []
    total += items.length
    matched += projectAnnotations(message.content, items).resolved.length
  }
  return total ? Math.round(matched * 100 / total) : null
})
const secondsLeft = ref(120)
const timerRunning = ref(false)
const timerNotice = ref('')
let timer: ReturnType<typeof setInterval> | undefined

const completedRounds = computed(() => detail.value?.debate.completed_rounds ?? 0)
const { arena, current: momentum, hint, pending: arenaPending, arenaLoading, error: arenaError, assist } =
  useArena(props.auth.client, id, completedRounds, nextRound)
const engineLabel = computed(() => {
  const status = props.modelStatus
  if (status?.enabled && status.configured) {
    const provider = { deepseek: 'DeepSeek', openai: 'OpenAI', doubao: '豆包', custom: '自定义模型' }[status.provider ?? 'custom']
    const model = status.alias || status.model
    return model ? `${provider} · ${model}` : provider
  }
  if (arena.value.rounds.some(round => round.source === 'ai' || round.graph_source === 'ai')) return '服务端 AI 引擎'
  return '本地演示引擎'
})
const speech = useArenaVoice(text => {
  if (canAdjustDraft.value) setDraft(input.value ? `${input.value}\n${text}` : text)
})
const { listening, voiceNotice, toggleVoice, stopVoice } = speech

const routineNotice = computed(() => /^已完成 \d+ \/ \d+ 轮，请继续发送第 \d+ 轮发言。$/.test(notice.value))
const roundIndex = computed(() => Math.min(Math.max((nextRound.value ?? 1) - 1, 0), localFrameworks.length - 1))
const strongDraft = computed(() => sampleArguments.strong[roundIndex.value] ?? sampleArguments.strong[0]!)
const flawedDraft = computed(() => sampleArguments.flawed[roundIndex.value] ?? sampleArguments.flawed[0]!)
const frameworkDraft = computed(() => localFrameworks[roundIndex.value] ?? localFrameworks[0])
const restarting = ref(false)
const restartError = ref('')
const restartUncertain = ref(false)
const locked = computed(() => busy.value || restarting.value || props.auth.state.pending)
async function restart() {
  const debate = detail.value?.debate
  if (!debate || locked.value || restartUncertain.value) return
  const topic: { neon_topic_id: string } | { topic_id: string } | { custom_topic: { title: string; background: string } } = debate.neon_topic_id
    ? { neon_topic_id: debate.neon_topic_id }
    : debate.topic.id ? { topic_id: debate.topic.id } : { custom_topic: { title: debate.topic.title, background: debate.topic.description } }
  restarting.value = true
  emit('restart-pending', true)
  restartError.value = ''
  try {
    const created = await createDebate({ ...topic, user_stance: debate.user_stance, ai_style: debate.ai_style,
      difficulty: debate.difficulty, practice: debate.practice, cup_stage: debate.cup_stage,
      neon_opponent_id: debate.neon_opponent_id }, props.auth.client)
    if (active) emit('restarted', created)
  } catch (error) {
    if (!active) return
    restartUncertain.value = !(error instanceof ApiError && error.kind === 'http' && [400, 401, 403, 404, 429].includes(error.status ?? 0))
    restartError.value = restartUncertain.value ? '未能确认新局是否创建，请先查看历史。' : error instanceof ApiError ? error.message : '新局创建失败。'
  } finally {
    restarting.value = false
    emit('restart-pending', false)
  }
}
const count = computed(() => [...input.value].length)
const activeDraftKey = computed(() => {
  const debateId = detail.value?.debate.id
  const round = nextRound.value
  return debateId && round !== null ? `${ARENA_DRAFT_PREFIX}${debateId}.${round}` : ''
})
const openingPending = computed(() => {
  const debate = detail.value?.debate
  return Boolean(debate?.user_stance === 'con' && debate.pro_speaks_first
    && (debate.opening_status === 'pending' || debate.opening_status === 'generating' || openingRequesting.value))
})
const openingBlocksSend = computed(() => openingPending.value && nextRound.value === 1 && !openingError.value)
const openingContent = computed(() => {
  const debate = detail.value?.debate
  if (!debate?.pro_speaks_first || debate.opening_status !== 'completed') return ''
  return debate.opening_content?.trim() ?? ''
})
const openingFailed = computed(() => {
  const debate = detail.value?.debate
  return Boolean(debate?.user_stance === 'con' && debate.pro_speaks_first
    && (debate.opening_status === 'failed' || openingError.value))
})
const openingLoading = computed(() => openingPending.value && !openingFailed.value)
const canAdjustDraft = computed(() => !locked.value && !uncertain.value && !draft.value && nextRound.value !== null
  && !openingBlocksSend.value)
const sendable = computed(() => canSend.value && !locked.value && !openingBlocksSend.value && hasNonWhitespace(input.value) && count.value <= USER_CONTENT_MAX_CHARS)
const timerText = computed(() => `${String(Math.floor(secondsLeft.value / 60)).padStart(2, '0')}:${String(secondsLeft.value % 60).padStart(2, '0')}`)
const streamStatus = computed(() => {
  if (streaming.value) return '正在接收 AI 回复'
  if (busy.value) return '正在处理请求'
  if (uncertain.value) return '等待确认会话状态'
  if (detail.value?.debate.status === 'completed') return '本场已结束'
  if (detail.value?.turns.at(-1)?.status === 'failed') return '等待重试'
  return nextRound.value === null ? '等待会话状态' : `第 ${nextRound.value} 轮 · 等待发言`
})
const emptyStages = [
  { step: '01', title: '一辩立论', desc: '确立核心定义、价值判准与主论点' },
  { step: '02', title: '二辩攻辩', desc: '拆解对方前提，提出反例并巩固逻辑链' },
  { step: '03', title: '自由交锋', desc: '围绕核心争议短兵相接，举证并反制谬误' },
  { step: '04', title: '四辩结辩', desc: '盘点全场战场胜负，完成价值升华' },
] as const
const emptyPillars = [
  {
    tone: 'jade',
    icon: 'highlighter' as const,
    title: '五色行内批注',
    desc: '逐句标注我方亮点、漏洞、论据补强与对手破绽、杀招，支持原文一键回跳。',
  },
  {
    tone: 'con',
    icon: 'branch' as const,
    title: '实时交锋图谱',
    desc: '每轮自动提炼双方核心争点与气势主导权变化，快速把握战场推进节奏。',
  },
  {
    tone: 'gold',
    icon: 'scale' as const,
    title: '三席盲审复盘',
    desc: '完赛生成五维能力雷达、三席中文盲审评语与修订重评，沉淀可复盘记录。',
  },
] as const
const modelReady = computed(() => Boolean(props.modelStatus?.enabled && props.modelStatus?.configured))
const initialId = /^#debate=([1-9]\d{0,19})$/.exec(props.route)?.[1]
const invalidRoute = Boolean(props.route && (!initialId || !isEntityId(initialId)))
const stageItems = computed(() => {
  const debate = detail.value?.debate
  if (!debate) return []
  return Array.from({ length: debate.total_rounds }, (_, index) => ({
    round: index + 1,
    label: index === 0 ? '一辩立论' : index === debate.total_rounds - 1 ? (debate.total_rounds === 3 ? '三辩结辩' : '四辩结辩') : index === 1 ? '二辩攻辩' : '自由交锋',
    short: index === 0 ? '立论' : index === debate.total_rounds - 1 ? '结辩' : index === 1 ? '攻辩' : '交锋',
    objective: index === 0 ? '确立核心定义、价值判准与 2 个主论点' : index === debate.total_rounds - 1 ? '总结全场战场胜负，完成价值升华' : index === 1 ? '拆解对方前提，提出反例并巩固我方逻辑链' : '围绕核心争议点短兵相接，举证并反制谬误',
  }))
})
const currentStageIndex = computed(() => {
  const total = detail.value?.debate.total_rounds ?? 0
  if (!total) return -1
  return detail.value?.debate.status === 'completed'
    ? total - 1
    : Math.max(0, (nextRound.value ?? total) - 1)
})
const currentStage = computed(() => stageItems.value[currentStageIndex.value])
const stageCompleted = (index: number) => detail.value?.debate.status === 'completed' || index < currentStageIndex.value
const stageCurrent = (index: number) => detail.value?.debate.status !== 'completed' && index === currentStageIndex.value
let active = true
let lastFeedScrollTop = 0

watch(id, value => {
  if (value && active) {
    history.replaceState(null, '', `${location.pathname}${location.search}#debate=${value}`)
    addLog(`打开会话 #${value}`)
  }
})
watch(draft, value => {
  // 发送中的 draft 是服务端请求快照，不应把刚清空的输入框重新填回；
  // 只有查询恢复出的待重发草稿才回填，避免用户误以为点击发送没有生效。
  if (value && !busy.value && !streaming.value) input.value = value
})
watch(input, value => {
  if (suppressDraftSave || !activeDraftKey.value) return
  writeDraft(activeDraftKey.value, value)
})
watch(activeDraftKey, key => {
  const previous = lastDraftKey
  lastDraftKey = key
  if (!key || key === previous || suppressDraftSave) return
  if (previous && input.value) writeDraft(previous, input.value)
  if (draft.value) {
    input.value = draft.value
    return
  }
  const saved = readDraft(key)
  input.value = saved
}, { immediate: true, flush: 'post' })
watch(nextRound, () => {
  resetTimer()
  frameworkDialog.value = false
  draftNotice.value = ''
  stopVoice()
})
watch(streamText, value => {
  if (!timing.value || !value) return
  const elapsed = performance.now() - timing.value.start
  if (!timing.value.first) {
    timing.value.first = elapsed
    addLog(`AI 流式响应开始：${Math.round(elapsed)} ms 收到首段`)
  }
  timing.value.elapsed = elapsed
}, { flush: 'sync' })

watch(detail, value => {
  if (!value) return
  const debate = value.debate
  if (debate.id !== loadedSessionId) openingError.value = ''
  if (debate.id !== loadedSessionId) {
    loadedSessionId = value.debate.id
    for (const turn of value.turns) {
      clearDraft(`${ARENA_DRAFT_PREFIX}${value.debate.id}.${turn.round_no}`)
    }
    addLog(`会话已就绪：《${value.debate.topic.title}》 · 共 ${value.debate.total_rounds} 轮`)
  }
  // 先让“会话已就绪”落日志，再记录正方自动开篇。
  if (debate.user_stance === 'con' && debate.pro_speaks_first && debate.opening_status === 'pending'
    && openingRequestedFor !== debate.id) {
    void requestOpening()
  }
}, { immediate: true })

async function requestOpening() {
  const debate = detail.value?.debate
  if (!active || openingRequesting.value || !debate) return
  if (openingRequestedFor === debate.id && debate.opening_status !== 'failed') return
  openingRequestedFor = debate.id
  openingRequesting.value = true
  openingError.value = ''
  addLog('正方一辩（AI）开始开篇立论')
  try {
    await api.requestOpening(debate.id)
    if (!active) return
    await panel.refresh()
  } catch (error) {
    if (!active) return
    openingError.value = error instanceof ApiError ? error.message : '正方开篇立论生成失败，请稍后重试。'
  } finally {
    if (active) openingRequesting.value = false
  }
}

function retryOpening() {
  if (openingRequesting.value) return
  openingRequestedFor = ''
  openingError.value = ''
  void requestOpening()
}

watch(annotationItems, items => {
  let total = 0
  for (const list of items.values()) total += list.length
  if (total > lastAnnotationCount) addLog(`教练扫描：累计命中 ${total} 条批注`)
  lastAnnotationCount = total
})

function stamp() {
  return new Date().toLocaleTimeString('zh-CN', { hour12: false })
}

function addLog(text: string) {
  streamLog.value.push(`[${stamp()}] ${text}`)
}

function readDraft(key: string) {
  try {
    return sessionStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function writeDraft(key: string, value: string) {
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch {
    return
  }
}

function clearDraft(key: string) {
  if (!key) return
  try {
    sessionStorage.removeItem(key)
  } catch {
    return
  }
}

async function submit() {
  if (!sendable.value) return
  stopVoice()
  playArenaSound()
  const round = nextRound.value
  if (round === null) return
  const draftKey = activeDraftKey.value
  const content = draft.value || input.value
  if (!hasNonWhitespace(content)) return
  optimistic.value = { round, content, createdAt: new Date().toISOString() }
  suppressDraftSave = true
  input.value = ''
  followFeed.value = true
  timing.value = { round, start: performance.now(), first: 0, elapsed: 0 }
  addLog(`第 ${round} 轮提交发言（${[...content].length} 字）`)
  await nextTick()
  await scrollFeedToBottom()
  try {
    await panel.submit(content)
  } finally {
    suppressDraftSave = false
  }
  if (!active) return
  const turn = detail.value?.turns.find(item => item.round_no === round)
  if (!turn) {
    // 服务端明确拒绝或尚未落库：撤回乐观气泡并把原文还给输入框，绝不丢字。
    optimistic.value = null
    input.value = content
    writeDraft(draftKey, content)
    addLog('本轮未确认落库，已恢复发言草稿')
  } else {
    clearDraft(draftKey)
    optimistic.value = null
    const completed = turn.status === 'completed'
    addLog(completed ? `第 ${round} 轮已保存，AI 流式响应结束` : `第 ${round} 轮状态待确认，可查询会话`)
    addLog('教练扫描：开始生成本轮批注与攻防建议')
  }
}

function submitShortcut(event: KeyboardEvent) {
  if (event.isComposing || !event.ctrlKey) return
  event.preventDefault()
  void submit()
}

function newPractice() {
  emit('new-practice')
}

function setDraft(value: string) {
  draftNotice.value = ''
  if ([...value].length > USER_CONTENT_MAX_CHARS) {
    draftNotice.value = '辅助内容已超出发言字数上限。原草稿仍保留。'
    return
  }
  input.value = value
}

async function requestDraft(action: 'teammate' | 'framework') {
  frameworkDialog.value = false
  if (!canAdjustDraft.value) return
  const initial = input.value
  const response = await assist(action)
  if (response && canAdjustDraft.value && input.value === initial) {
    setDraft(response.text)
    if (!draftNotice.value) draftNotice.value = response.source === 'ai' ? 'AI 草稿已填入，可修改后发送。' : '本地草稿已填入，可修改后发送。'
  }
}

function updateAnnotationItems(items: Map<string, AnnotationItem[]>) {
  annotationItems.value = items
}

function readDrawerPreference() {
  try {
    return window.localStorage.getItem(DRAWER_STORAGE_KEY) === 'open'
  } catch {
    return false
  }
}

function setDrawerOpen(open: boolean) {
  drawerOpen.value = open
  try {
    window.localStorage.setItem(DRAWER_STORAGE_KEY, open ? 'open' : 'closed')
  } catch {
    return
  }
}

function openDrawer(tab: ArenaToolboxTab = railTab.value) {
  railTab.value = tab
  setDrawerOpen(true)
}

async function closeDrawer() {
  setDrawerOpen(false)
  await nextTick()
  toolboxToggle.value?.focus()
}

function toggleDrawer() {
  if (drawerOpen.value) void closeDrawer()
  else openDrawer()
}

async function focusAnnotation(keys: string[]) {
  selectedAnnotation.value = keys.includes(selectedAnnotation.value ?? '') ? selectedAnnotation.value : keys[0] ?? null
  railTab.value = 'coach'
  if (!drawerOpen.value) setDrawerOpen(true)
  await nextTick()
  await annotationPanelRef.value?.focusFromMarker()
}

async function locateAnnotation(key: string) {
  selectedAnnotation.value = key
  const marker = Array.from(feedRef.value?.querySelectorAll<HTMLElement>('[data-annotation-keys]') ?? [])
    .find(element => element.dataset.annotationKeys?.split('\u0001').includes(key)) ?? null
  const message = marker?.closest<HTMLElement>('[data-message-id]') ?? null
  scrollMarkIntoCenter(feedRef.value, marker, message)
  marker?.focus({ preventScroll: true })
}

function locateArenaMessage(messageId: string) {
  const message = Array.from(feedRef.value?.querySelectorAll<HTMLElement>('[data-message-id]') ?? [])
    .find(element => element.dataset.messageId === messageId)
  if (message) scrollMarkIntoCenter(feedRef.value, null, message)
}

function pauseTimer() {
  clearInterval(timer)
  timerRunning.value = false
}

function resetTimer() {
  pauseTimer()
  secondsLeft.value = 120
  timerNotice.value = ''
}

function toggleTimer() {
  if (timerRunning.value) {
    pauseTimer()
    return
  }
  if (!secondsLeft.value) return
  timerRunning.value = true
  timer = setInterval(() => {
    secondsLeft.value--
    if (!secondsLeft.value) {
      pauseTimer()
      timerNotice.value = '本轮计时结束，可以继续完成发言。'
    }
  }, 1000)
}

function replyRound(role: MessageRole, round: number) {
  const debate = detail.value?.debate
  if (role !== 'assistant' || debate?.user_stance !== 'con' || !debate.pro_speaks_first) return round
  return Math.min(debate.total_rounds, round + 1)
}

function messageLabel(role: MessageRole, round: number) {
  const stance = role === 'user' ? detail.value?.debate.user_stance : detail.value?.debate.ai_stance
  const side = stance === 'pro' ? '正方' : '反方'
  const name = role === 'user' ? '我方' : detail.value ? AI_STYLE_LABELS[detail.value.debate.ai_style] : 'AI 对手'
  const speaker = ['一辩', '二辩', '三辩', '四辩'][replyRound(role, round) - 1] ?? ''
  return `${side}${speaker}（${name}）`
}

function messageStage(role: MessageRole, round: number) {
  return stageItems.value[replyRound(role, round) - 1]?.short ?? ''
}

function localTime(value: string) {
  return new Date(value).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
}
function feedAtBottom(element: HTMLElement) {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= 12
}
function handleFeedScroll(event: Event) {
  const element = event.currentTarget as HTMLElement
  if (element.scrollTop < lastFeedScrollTop) followFeed.value = false
  else if (feedAtBottom(element)) followFeed.value = true
  lastFeedScrollTop = element.scrollTop
}
function handleFeedWheel(event: WheelEvent) {
  if (event.deltaY < 0) followFeed.value = false
}
function handleFeedTouch() {
  followFeed.value = false
}
async function scrollFeedToBottom() {
  await nextTick()
  if (feedRef.value) {
    feedRef.value.scrollTop = feedRef.value.scrollHeight
    lastFeedScrollTop = feedRef.value.scrollTop
  }
  followFeed.value = true
}
async function keepFeedPosition() {
  const element = feedRef.value
  if (!element || !followFeed.value) return
  await scrollFeedToBottom()
}
watch([() => detail.value?.turns.length, streamText], () => { void keepFeedPosition() })

onMounted(() => {
  drawerOpen.value = readDrawerPreference()
  if (initialId && !invalidRoute) void panel.open(initialId)
})
onUnmounted(() => {
  active = false
  pauseTimer()
  stopVoice()
  panel.dispose()
})
</script>

<template>
  <section v-if="invalidRoute" class="card arena-invalid">
    <span class="arena-empty-seal" aria-hidden="true"><ArenaIcon name="shield-alert" :size="22" /></span>
    <h2>会话地址无效</h2>
    <p>未找到对应的辩论会话编号，请返回选题大厅重新发起或从历史记录进入。</p>
    <div class="arena-empty-actions">
      <button type="button" class="empty-start" @click="newPractice">返回选题大厅</button>
      <button type="button" class="empty-secondary" data-open-history @click="emit('open-history')">查看历史会话</button>
    </div>
  </section>
  <template v-else>
    <section v-if="!id" class="card arena-empty" data-arena-empty aria-label="竞技场待开赛引导">
      <div class="arena-empty-hero">
        <div class="arena-empty-meta">
          <span class="arena-empty-badge"><ArenaIcon name="swords" :size="13" />思弈阁 · 四轮标准竞技场</span>
          <span class="arena-empty-engine" :class="{ ready: modelReady }">
            <i aria-hidden="true"></i>{{ engineLabel }}
          </span>
        </div>
        <h2>开始一次辩论练习</h2>
        <p class="arena-empty-lead">前往辩题与杯赛大厅选择辩题、正反持方与对手流派，开启四轮实战交锋与逐句逻辑复盘。</p>
        <div class="arena-empty-actions">
          <button type="button" class="empty-start" :disabled="locked" @click="newPractice">
            <ArenaIcon name="swords" :size="15" />开始新的练习
          </button>
          <button type="button" class="empty-secondary" data-open-history :disabled="locked" @click="emit('open-history')">
            <ArenaIcon name="history" :size="15" />查看历史会话
          </button>
        </div>
      </div>

      <div class="arena-empty-lower">
        <div class="arena-empty-block">
          <div class="arena-empty-block-head">
            <span>四轮标准赛节奏</span>
            <small>支持正方先手开篇立论 · 双方各四轮完整交锋</small>
          </div>
          <ol class="arena-empty-stages">
            <li v-for="stage in emptyStages" :key="stage.step" class="arena-empty-stage">
              <span class="arena-empty-step">{{ stage.step }}</span>
              <div>
                <strong>{{ stage.title }}</strong>
                <p>{{ stage.desc }}</p>
              </div>
            </li>
          </ol>
        </div>

        <div class="arena-empty-pillars" aria-label="竞技场内置辅助能力">
          <article v-for="item in emptyPillars" :key="item.title" class="arena-empty-pillar" :data-tone="item.tone">
            <span class="arena-empty-pillar-icon" aria-hidden="true"><ArenaIcon :name="item.icon" :size="16" /></span>
            <div>
              <h3>{{ item.title }}</h3>
              <p>{{ item.desc }}</p>
            </div>
          </article>
        </div>
      </div>
    </section>

    <section v-else class="arena-shell card" :aria-busy="busy" aria-label="竞技场工作区">
      <header class="arena-score-card" data-arena-score-card>
        <div class="debate-heading">
          <div>
            <div v-if="detail" class="meta-tags">
              <span class="meta-tag">{{ detail.debate.mode === 'standard_4' ? '四轮标准赛' : '三轮快速赛' }}</span>
              <span class="meta-tag">{{ detail.debate.status === 'completed' ? '已完成' : '进行中' }}</span>
              <span class="meta-tag" :class="detail.debate.user_stance">我方：{{ detail.debate.user_stance === 'pro' ? '正方' : '反方' }}</span>
              <span class="meta-tag" :class="detail.debate.ai_stance" :data-ai-style="detail.debate.ai_style">AI {{ detail.debate.ai_stance === 'pro' ? '正方' : '反方' }}：{{ AI_STYLE_LABELS[detail.debate.ai_style] }}</span>
              <span class="sr-only">会话 {{ id }}</span>
            </div>
            <h2>{{ detail?.debate.topic.title ?? '正在读取会话' }}</h2>
          </div>
          <div class="heading-actions">
            <div v-if="detail?.debate.status === 'active'" class="unavailable-tool" data-timer>
              <ArenaIcon name="timer" :size="16" />
              <span class="timer-display">{{ timerText }}</span>
              <button type="button" :aria-label="timerRunning ? '暂停计时' : '开始计时'" :disabled="!secondsLeft" @click="toggleTimer">
                <ArenaIcon :name="timerRunning ? 'pause' : 'play'" :size="14" />
              </button>
              <button type="button" aria-label="重置计时" @click="resetTimer"><ArenaIcon name="rotate-ccw" :size="14" /></button>
            </div>
            <Button :disabled="locked" @click="panel.refresh"><ArenaIcon name="refresh-cw" :size="14" />查询状态</Button>
            <Button :disabled="locked" @click="newPractice"><ArenaIcon name="shuffle" :size="14" />换辩题</Button>
            <Button :disabled="locked || !detail || restartUncertain" :loading="restarting" @click="restart"><ArenaIcon name="rotate-ccw" :size="14" />重开本局</Button>
          </div>
        </div>
        <p v-if="restartError" role="alert">{{ restartError }}</p>
        <p v-if="timerNotice" class="muted" role="status">{{ timerNotice }}</p>
        <div class="score-card-lower">
          <div class="stage-track-wrap">
            <ol v-if="detail" id="roundStepper" class="stage-track" data-stage-track aria-label="辩论阶段轨">
              <template v-for="(stage, index) in stageItems" :key="stage.round">
                <li v-if="index > 0" class="stage-separator" aria-hidden="true">›</li>
                <li
                  :class="['stage-item', { done: stageCompleted(index), current: stageCurrent(index) }]"
                  :data-stage="stage.label"
                >
                  <span class="stage-dot">{{ stageCompleted(index) ? '✓' : stage.round }}</span>
                  <span class="stage-name">{{ stage.label }}</span>
                </li>
              </template>
            </ol>
          </div>
          <div class="score-summary">
            <div class="momentum-head">
              <span>正方气势 {{ momentum?.pro_percent ?? 50 }}%</span>
              <span title="实时说服力博弈">{{ momentum ? '实时说服力博弈' : '暂用中立显示，等待气势数据' }}</span>
              <span>{{ 100 - (momentum?.pro_percent ?? 50) }}% 反方气势</span>
            </div>
            <div class="momentum-empty" :aria-label="momentum ? '双方实时气势' : '暂无气势数据，当前显示中立比例'">
              <span :style="{ flex: momentum?.pro_percent ?? 50 }"></span>
              <span :style="{ flex: 100 - (momentum?.pro_percent ?? 50) }"></span>
            </div>
            <span v-if="detail" class="sr-only">已完成 {{ detail.debate.completed_rounds }} / {{ detail.debate.total_rounds }} 轮</span>
          </div>
        </div>
      </header>

      <div class="arena-grid" :class="{ 'is-drawer-open': drawerOpen }" data-arena-grid :data-drawer-open="drawerOpen ? 'true' : 'false'">
        <main class="arena-main" aria-label="首轮辩论面板">
          <div class="arena-statusbar">
            <div>
              <span class="status-dot" :class="{ live: streaming, done: detail?.debate.status === 'completed' }"></span>
              <span :title="detail ? `已完成 ${detail.debate.completed_rounds} / ${detail.debate.total_rounds} 轮` : undefined">{{ streaming ? '正在接收回复' : detail?.debate.status === 'completed' ? '本场已完成' : currentStage ? `当前环节：第 ${currentStage.round} 轮 · ${currentStage.label} — ${currentStage.objective}` : '正在读取阶段' }}</span>
            </div>
            <div class="arena-statusbar-tools">
              <div class="annotation-legend" aria-label="批注图例">
                <span><i class="annotation-swatch strength"></i>我方亮点</span>
                <span><i class="annotation-swatch fallacy"></i>我方漏洞</span>
                <span><i class="annotation-swatch evidence"></i>论据补强</span>
                <span><i class="annotation-swatch weakness"></i>敌方破绽</span>
                <span><i class="annotation-swatch threat"></i>敌方杀招</span>
              </div>
              <button
                ref="toolboxToggle"
                type="button"
                class="arena-toolbox-toggle"
                :class="{ 'is-open': drawerOpen }"
                :aria-expanded="drawerOpen"
                aria-controls="arena-toolbox"
                data-arena-toolbox-toggle
                @click="toggleDrawer"
              >
                <ArenaIcon name="sparkles" :size="14" />
                <span>{{ drawerOpen ? '收起 AI 工具箱' : 'AI 工具箱' }}</span>
                <span v-if="annotationCount" class="arena-toolbox-count">{{ annotationCountLabel }}</span>
              </button>
            </div>
          </div>
          <p v-if="notice" v-show="!routineNotice" class="notice-inline" role="status" aria-live="polite">{{ notice }}</p>

          <div class="feed-wrap">
            <div
              id="debateFeed"
              ref="feedRef"
              class="speech-feed"
              @scroll="handleFeedScroll"
              @wheel.passive="handleFeedWheel"
              @touchmove.passive="handleFeedTouch"
            >
              <article v-if="openingFailed" class="opening-failed" data-opening-failed role="alert">
                <div class="opening-failed-head">
                  <span class="message-label">正方一辩（AI）</span>
                  <strong>开篇立论暂未完成</strong>
                </div>
                <p>{{ openingError || '正方开篇立论生成失败，你的反击发言将从第 1 轮开始保存。' }}</p>
                <Button type="primary" :disabled="openingRequesting" :loading="openingRequesting" data-retry-opening @click="retryOpening">
                  重试正方开篇立论
                </Button>
              </article>
              <article v-else-if="openingLoading" class="message assistant opening-bubble" data-opening-loading aria-live="polite">
                <div class="message-heading">
                  <div>
                    <span class="message-label">正方一辩（AI）</span>
                    <span class="message-stage">开篇立论 · 正在立论…</span>
                  </div>
                </div>
                <p class="opening-loading-text"><span class="opening-typing" aria-hidden="true"></span>正方一辩正在整理定义、判准与主论点，完成后即可直接反击。</p>
              </article>
              <article v-else-if="openingContent" class="message assistant opening-bubble" data-opening-content>
                <div class="message-heading">
                  <div>
                    <span class="message-label">正方一辩（AI）</span>
                    <span class="message-stage">开篇立论</span>
                  </div>
                </div>
                <div class="message-body" data-opening-body><SafeMarkdown :content="openingContent" /></div>
              </article>
              <div v-for="turn in detail?.turns" :key="turn.id" class="turn-block" :data-round-no="turn.round_no">
                <article
                  v-for="message in turn.messages"
                  :key="message.id"
                  :class="['message', message.role]"
                  :data-message-id="message.id"
                >
                  <div class="message-heading">
                    <div>
                      <span class="message-label" :title="message.role === 'assistant' ? 'AI 回复 · 仅供练习参考' : undefined">{{ messageLabel(message.role, turn.round_no) }}</span>
                      <span class="message-stage">第 {{ turn.round_no }} 轮 · {{ messageStage(message.role, turn.round_no) }}</span>
                    </div>
                    <time :datetime="message.created_at">{{ localTime(message.created_at) }}</time>
                  </div>
                  <div class="message-body" data-message-content tabindex="-1">
                    <AnnotatedText
                      v-if="annotationItems.get(message.id)?.length"
                      :content="message.content"
                      :items="annotationItems.get(message.id) ?? []"
                      :show-markers="showAnnotations"
                      :selected-key="selectedAnnotation"
                      @select="focusAnnotation"
                    />
                    <SafeMarkdown v-else :content="message.content" />
                  </div>
                  <div v-if="annotationItems.get(message.id)?.length" class="message-tags">
                    <button
                      v-for="item in annotationItems.get(message.id)"
                      :key="annotationEntryKey(item)"
                      type="button"
                      class="annotation-badge"
                      :class="`tone-${ANNOTATION_STYLES[item.category].className}`"
                      @click="focusAnnotation([annotationEntryKey(item)])"
                    >[{{ ANNOTATION_STYLES[item.category].label }}] {{ item.label }}</button>
                  </div>
                </article>
                <p v-if="turn.status === 'generating'" class="turn-generating" role="status">
                  第 {{ turn.round_no }} 轮正在生成 AI 回复（v{{ turn.attempt_version }}）…
                </p>
                <div v-else-if="turn.status === 'failed'" class="turn-failed" role="alert">
                  <p>
                    第 {{ turn.round_no }} 轮生成未完成（错误码：{{ turn.error_code }} · 当前版本 v{{ turn.attempt_version }}），你的发言原文已保存。
                  </p>
                  <Button
                    type="primary"
                    data-retry-turn
                    :disabled="locked || !canRetryTurn"
                    :loading="busy"
                    @click="panel.retryTurn"
                  >
                    重试第 {{ turn.round_no }} 轮（v{{ turn.attempt_version }}）
                  </Button>
                </div>
              </div>
              <article
                v-if="optimistic && !detail?.turns.some(turn => turn.round_no === optimistic?.round)"
                class="optimistic-bubble"
                :data-optimistic-round="optimistic.round"
              >
                <div class="message-heading">
                  <div>
                    <span class="message-label">{{ messageLabel('user', optimistic.round) }}</span>
                    <span class="message-stage">第 {{ optimistic.round }} 轮 · 已上屏，等待服务端确认</span>
                  </div>
                  <time :datetime="optimistic.createdAt">{{ localTime(optimistic.createdAt) }}</time>
                </div>
                <div class="message-body" data-message-content><SafeMarkdown :content="optimistic.content" /></div>
              </article>
              <section v-if="streaming" class="stream-preview" data-stream-preview aria-label="AI 实时回复" :aria-busy="streaming">
                <div class="stream-heading">
                  <span class="message-label">AI 对手</span>
                  <span class="stream-stage">第 {{ streamRound }} 轮 · {{ messageStage('assistant', streamRound ?? 1) }} · 正在回应</span>
                  <button type="button" class="stream-stop" data-stop-stream :disabled="props.auth.state.pending" @click="panel.cancelStream">
                    停止
                  </button>
                </div>
                <div class="stream-text" data-stream-text aria-live="polite">
                  <SafeMarkdown :content="streamText || '正在组织回应…'" />
                </div>
              </section>
              <div v-if="!detail?.turns.length && !streaming" class="feed-system-guide">
                <span class="guide-seal"><ArenaIcon name="gavel" :size="18" /></span>
                <div>
                  <strong>本场你持{{ detail?.debate.user_stance === 'pro' ? '正方' : '反方' }} · {{ detail?.debate.pro_speaks_first && detail?.debate.user_stance === 'con' ? '等待正方开篇' : '一辩立论' }}</strong>
                  <p>{{ detail?.debate.pro_speaks_first && detail?.debate.user_stance === 'con' ? '正方一辩先行立论，完成后你可以直接接续反击。' : '先确立核心定义、价值判准与 2 个主论点，再进入攻辩。发完首轮后，本引导会自动收起。' }}</p>
                </div>
              </div>
            </div>
            <button v-if="!followFeed && (Boolean(detail?.turns.length) || streaming || Boolean(optimistic))" type="button" class="jump-latest" data-jump-latest @click="scrollFeedToBottom"><ArenaIcon name="arrow-down" :size="14" />回到底部</button>
          </div>

          <form v-if="detail && nextRound !== null" class="debate-composer" data-first-turn @submit.prevent="submit">
            <div class="composer-tools" aria-label="原型辅助工具展示">
              <span class="tool-label">队友/辅助：</span>
              <button
                type="button"
                class="composer-tool tool-ai"
                :disabled="!canAdjustDraft || Boolean(arenaPending)"
                :aria-busy="arenaPending === 'teammate'"
                @click="requestDraft('teammate')"
              ><ArenaIcon name="users" :size="12" />AI 队友代打本轮 <small>AI</small></button>
              <button
                type="button"
                class="composer-tool tool-framework"
                :disabled="!canAdjustDraft || Boolean(arenaPending)"
                @click="frameworkDialog = !frameworkDialog"
              ><ArenaIcon name="layout-template" :size="12" />三段论框架 <small>AI</small></button>
              <span class="tool-divider" aria-hidden="true">|</span>
              <button type="button" class="composer-tool tool-strong" :disabled="!canAdjustDraft" @click="setDraft(strongDraft)">
                <ArenaIcon name="sparkles" :size="12" />预设高分辩词
              </button>
              <button type="button" class="composer-tool tool-flawed" :disabled="!canAdjustDraft" @click="setDraft(flawedDraft)">
                <ArenaIcon name="bug" :size="12" />预设漏洞辩词（测排雷）
              </button>
            </div>
            <Modal
              :visible="frameworkDialog"
              :footer="false"
              :hide-title="true"
              modal-class="neon-framework-modal"
              width="min(420px, calc(100vw - 24px))"
              :esc-to-close="true"
              @cancel="frameworkDialog = false"
            >
              <div class="framework-dialog">
                <div class="framework-dialog-title">
                  <span class="framework-dialog-icon"><ArenaIcon name="sparkles" :size="16" /></span>
                  <strong>确认调用大模型生成三段论框架？</strong>
                </div>
                <p>将结合本场辩题与对手上轮观点，生成带留空槽位的三段论脚手架，可能消耗少量 API Token。本地模板无需调用模型。</p>
                <div class="framework-dialog-actions">
                  <button type="button" class="dialog-button" @click="frameworkDialog = false">取消</button>
                  <button type="button" class="dialog-button" @click="frameworkDialog = false; setDraft(frameworkDraft)">用本地模板</button>
                  <button type="button" class="dialog-button primary" :disabled="Boolean(arenaPending) || !canAdjustDraft" @click="requestDraft('framework')">确认调用 AI</button>
                </div>
              </div>
            </Modal>
            <p v-if="draftNotice || voiceNotice || arenaError" class="muted composer-notice" role="status">{{ draftNotice || voiceNotice || arenaError }}</p>
            <label for="first-content">{{ nextRound === 1 ? '第一轮发言' : `第 ${nextRound} 轮发言` }}</label>
            <div class="composer-row">
              <div class="composer-input">
                <div class="textarea-wrap">
                  <textarea
                    id="first-content"
                    v-model="input"
                    name="content"
                    rows="3"
                    :readonly="Boolean(draft)"
                    :disabled="locked || uncertain"
                    aria-describedby="content-help"
                    placeholder="输入或语音口述你的本轮辩词（支持 Ctrl+Enter 发送），也可点击上方按钮一键填入示范论点…"
                    @keydown.enter="submitShortcut"
                  />
                  <div class="textarea-footer">
                    <span class="composer-shortcut">Ctrl + Enter 发送</span>
                    <span class="char-count">{{ count }} 字</span>
                  </div>
                </div>
                <p id="content-help" class="sr-only">{{ count }} / {{ USER_CONTENT_MAX_CHARS }} 个 Unicode 字符；请围绕辩题表达你的论点。</p>
              </div>
              <div class="composer-actions">
                <button
                  type="button"
                  class="composer-voice"
                  :class="{ listening }"
                  :disabled="!canAdjustDraft && !listening"
                  :aria-pressed="listening"
                  @click="toggleVoice"
                >
                  <ArenaIcon name="mic" :size="15" />
                  <span>{{ listening ? '停止语音' : '语音输入' }}</span>
                  <i v-if="listening" class="voice-pulse" aria-hidden="true"></i>
                </button>
                <Button
                  type="primary"
                  html-type="submit"
                  class="composer-send"
                  :disabled="!sendable"
                  :loading="busy"
                >
                  <ArenaIcon name="send" :size="16" />
                  {{ openingBlocksSend ? '等待正方立论…' : busy ? '正在处理…' : draft ? '重新发送原请求' : detail.debate.mode === 'standard_4' ? '发送交锋' : nextRound === 1 ? '发送首轮' : `发送第 ${nextRound} 轮` }}
                </Button>
              </div>
            </div>
          </form>

          <div v-if="detail?.debate.status === 'completed'" class="arena-finish">
            <div class="finish-banner">
              <span><ArenaIcon name="trophy" :size="20" /></span>
              <div><strong>本场交锋已完成</strong><p>查看发言原文、逐句诊断与结构化总结。</p></div>
              <a :href="`#review=${detail.debate.id}`">查看本场深度复盘 →</a>
            </div>
          </div>
        </main>

        <button
          v-if="drawerOpen"
          type="button"
          class="arena-drawer-backdrop"
          data-arena-drawer-backdrop
          aria-label="收起 AI 工具箱"
          @click="closeDrawer"
        ></button>

        <aside
          id="arena-toolbox"
          class="arena-toolbox"
          :class="{ 'is-open': drawerOpen }"
          data-arena-toolbox
          :data-drawer-open="drawerOpen ? 'true' : 'false'"
          aria-label="AI 教练工具箱"
        >
          <nav v-show="!drawerOpen" class="arena-dock" aria-label="AI 教练工具箱入口">
            <button type="button" class="arena-dock-button" data-arena-dock-tab="coach" @click="openDrawer('coach')">
              <span class="arena-dock-icon">
                <ArenaIcon name="highlighter" :size="17" />
                <span v-if="annotationCount" class="arena-dock-badge" data-drawer-badge>{{ annotationCountLabel }}</span>
              </span>
              <span>批注</span>
            </button>
            <button type="button" class="arena-dock-button" data-arena-dock-tab="clash" @click="openDrawer('clash')">
              <ArenaIcon name="branch" :size="17" />
              <span>图谱</span>
            </button>
            <button type="button" class="arena-dock-button" data-arena-dock-tab="stream" @click="openDrawer('stream')">
              <ArenaIcon name="activity" :size="17" />
              <span>动态</span>
            </button>
          </nav>

          <div v-show="drawerOpen" class="arena-rail arena-drawer-panel" role="complementary" @keydown.esc="closeDrawer">
            <header class="arena-drawer-header">
              <div class="rail-tabs" role="tablist" aria-label="AI 教练工具箱">
                <button id="arena-tab-coach" type="button" role="tab" aria-controls="rail-coach" :aria-selected="railTab === 'coach'" data-arena-tab="coach" @click="railTab = 'coach'"><ArenaIcon name="highlighter" :size="14" />行内批注</button>
                <button id="arena-tab-clash" type="button" role="tab" aria-controls="rail-clash" :aria-selected="railTab === 'clash'" data-arena-tab="clash" @click="railTab = 'clash'"><ArenaIcon name="branch" :size="14" />交锋图谱</button>
                <button id="arena-tab-stream" type="button" role="tab" aria-controls="rail-stream" :aria-selected="railTab === 'stream'" data-arena-tab="stream" @click="railTab = 'stream'"><ArenaIcon name="activity" :size="14" />进度与锦囊</button>
              </div>
              <button type="button" class="arena-drawer-close" data-drawer-close aria-label="收起抽屉" title="收起抽屉" @click="closeDrawer">
                <ArenaIcon name="x" :size="15" />
                <span>收起</span>
              </button>
            </header>
            <div v-show="railTab === 'coach'" id="rail-coach" class="rail-content" role="tabpanel" aria-labelledby="arena-tab-coach">
              <AnnotationPanel
                v-if="detail && detail.debate.mode !== 'training_v2'"
                ref="annotationPanelRef"
                v-show="showAnnotations"
                :detail="detail"
                :api="annotationApi"
                :disabled="locked || uncertain"
                :selected-key="selectedAnnotation"
                @items-change="updateAnnotationItems"
                @locate="locateAnnotation"
                @select-key="key => { selectedAnnotation = key; annotationPanelRef?.focusFromMarker() }"
              >
                <button
                  type="button"
                  class="sr-only"
                  data-annotation-toggle
                  :aria-pressed="showAnnotations"
                  @click="showAnnotations = !showAnnotations"
                >{{ showAnnotations ? '隐藏原文批注' : '显示原文批注' }}</button>
              </AnnotationPanel>
              <div v-else-if="detail" class="coach-annotation-placeholder">
                <div><strong><ArenaIcon name="highlighter" :size="14" />行内精准批注</strong></div>
                <p>暂无本轮批注。</p>
              </div>
            </div>
            <div v-show="railTab === 'clash'" id="rail-clash" class="rail-content" role="tabpanel" aria-labelledby="arena-tab-clash">
              <p class="clash-intro">实时提取双方核心交锋点（Clash Points），追踪每个争议战场的主导权变化。</p>
              <div v-if="!arena.rounds.length" class="clash-empty">
                <div><strong>交锋焦点</strong><span>等待本轮双方发言后更新</span></div>
                <p class="pro"><strong>正</strong>暂无正方交锋数据</p>
                <p class="con"><strong>反</strong>暂无反方交锋数据</p>
              </div>
              <template v-else>
                <article v-for="(round, index) in arena.rounds" :key="round.round_no" class="graph-round">
                  <header class="graph-head">
                    <strong>{{ round.clash_title || `焦点 ${index + 1}` }}</strong>
                    <span>第 {{ round.round_no }} 轮争点</span>
                    <span v-if="round.clash_status" class="clash-status">{{ round.clash_status }}</span>
                    <small>源：本轮双方发言</small>
                  </header>
                  <button type="button" class="clash-side pro" @click="locateArenaMessage(round.user_message_id)">
                    <span class="clash-badge">正</span>
                    <span class="clash-body">{{ round.user_point }}</span>
                  </button>
                  <button type="button" class="clash-side con" @click="locateArenaMessage(round.assistant_message_id)">
                    <span class="clash-badge">反</span>
                    <span class="clash-body">{{ round.assistant_point }}</span>
                  </button>
                  <footer class="graph-foot">
                    <span>关联第 {{ round.round_no }} 轮交锋</span>
                    <button type="button" @click="locateArenaMessage(round.assistant_message_id)">跳转到本轮对话 →</button>
                  </footer>
                </article>
              </template>
            </div>
            <div v-show="railTab === 'stream'" id="rail-stream" class="rail-content" role="tabpanel" aria-labelledby="arena-tab-stream">
              <ArenaProgress :ttft="timing?.first || null" :output-rate="outputRate" :alignment="alignment" :logs="streamLog" :engine-label="engineLabel" :live="Boolean(timing)">
                {{ notice || (streaming ? 'AI 正在生成回复…' : `已完成 ${detail?.debate.completed_rounds ?? 0} / ${detail?.debate.total_rounds ?? 0} 轮`) }}
              </ArenaProgress>
              <p class="muted">{{ streamStatus }}</p>
              <details v-if="detail && detail.debate.status !== 'completed'" class="tactical-hints" :open="detail.turns.length === 0">
                <summary>
                  <strong><ArenaIcon name="lightbulb" :size="14" />第 {{ nextRound ?? detail.debate.completed_rounds }} 轮攻防锦囊</strong>
                  <span class="tactical-grow">点击锦囊可填入输入框</span>
                  <button
                    type="button"
                    class="tactical-regenerate"
                    :disabled="!canAdjustDraft || Boolean(arenaPending)"
                    @click.prevent.stop="assist('hints')"
                  >{{ arenaPending === 'hints' ? '生成中…' : 'AI 重新生成' }}</button>
                </summary>
                <button
                  v-if="hint"
                  type="button"
                  class="tactical-tip"
                  :disabled="!canAdjustDraft"
                  @click="setDraft(hint.text)"
                >
                  <SafeMarkdown :content="hint.text" inline />
                  <small>{{ hint.source === 'ai' ? 'AI 提炼' : '本地建议' }}</small>
                </button>
                <p v-else class="tactical-empty">{{ arenaLoading ? '正在读取锦囊…' : '可先发言，或让 AI 生成本轮提示。' }}</p>
                <p v-if="arenaError" class="tactical-error" role="status">{{ arenaError }}</p>
              </details>
              <div v-else-if="detail" class="post-match-card" data-post-match>
                <strong><ArenaIcon name="trophy" :size="14" />本场已收官</strong>
                <p>赛中攻防锦囊已停止更新，发言原文、批注与深度复盘仍可回看。</p>
                <a :href="`#review=${detail.debate.id}`">查看本场深度复盘 →</a>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </section>
  </template>
</template>

<style scoped src="./arena.css"></style>
<style scoped src="./arena-annotation-colors.css"></style>
