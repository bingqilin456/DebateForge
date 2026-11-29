<script setup lang="ts">
import { USER_CONTENT_MAX_CHARS } from '../../shared/limits'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { Button } from '@arco-design/web-vue'
import { AI_STYLE_LABELS } from '../../debate/styles'
import type { AuthState } from '../../auth/state'
import { createDebateApi, hasNonWhitespace, isEntityId } from '../../api/debate'
import { createFirstTurnState } from '../../debate/firstTurn'
import { createReviewApi } from '../../api/review'
import { createReviewState } from '../../debate/review'
import { locateAnnotationMarker, locateQuoteText } from '../../shared/locateQuote'
import { localFramework, sampleArguments, useArena } from '../../debate/arena'
import { useArenaVoice } from '../../debate/arenaVoice'
import { playArenaSound } from '../../debate/arenaSound'
import SummaryPanel from './SummaryPanel.vue'
import StrategyPanel from './StrategyPanel.vue'
import ReviewPanel from './ReviewPanel.vue'
import ReviewSharing from './ReviewSharing.vue'
import RepracticePanel from './RepracticePanel.vue'
import JuryPanel from './JuryPanel.vue'
import ArenaIcon from './ArenaIcon.vue'
import ArenaProgress from './ArenaProgress.vue'
import AnnotatedText from './AnnotatedText.vue'
import AnnotationPanel from './AnnotationPanel.vue'
import { createAnnotationApi } from '../../api/annotations'
import type { AnnotationItem, MessageRole, ReviewQuote } from '../../types/api'
import { ANNOTATION_STYLES, annotationEntryKey } from '../../debate/annotations'

const props = defineProps<{ auth: AuthState; route: string; focusReport?: boolean }>()
const emit = defineEmits<{
  'new-practice': []
  'open-history': []
  'cup-changed': []
}>()
const api = createDebateApi(props.auth.client)
const annotationApi = createAnnotationApi(props.auth.client)
const reviewApi = createReviewApi(props.auth.client)
const panel = createFirstTurnState(api)
const review = createReviewState(reviewApi)
const {
  detail, busy, uncertain, draft, notice, id, streamText, streaming, streamRound,
  nextRound, canSend, canRetryTurn, canRetrySummary,
} = panel
const {
  status: reviewStatus, loading: reviewLoading, busy: reviewBusy, notice: reviewNotice,
  unavailable: reviewUnavailable, canGenerate: canGenerateReview, canRetry: canRetryReview,
} = review
const input = ref('')
const feedRef = ref<HTMLElement | null>(null)
const followFeed = ref(true)
const railTab = ref<'coach' | 'clash' | 'stream'>('coach')
const annotationPanelRef = ref<InstanceType<typeof AnnotationPanel> | null>(null)
const repracticePanelRef = ref<InstanceType<typeof RepracticePanel> | null>(null)
const annotationItems = ref<Map<string, AnnotationItem[]>>(new Map())
const selectedAnnotation = ref<string | null>(null)
const showAnnotations = ref(true)
const draftNotice = ref('')
const frameworkDialog = ref(false)
const juryOpen = ref(false)
const focusedReportId = ref<string | null>(null)
const timing = ref<{ start: number; first: number; elapsed: number; chars: number } | null>(null)
const secondsLeft = ref(120)
const timerRunning = ref(false)
const timerNotice = ref('')
let timer: ReturnType<typeof setInterval> | undefined

const completedRounds = computed(() => detail.value?.debate.completed_rounds ?? 0)
const { arena, current: momentum, hint, pending: arenaPending, arenaLoading, error: arenaError, assist } =
  useArena(props.auth.client, id, completedRounds, nextRound)
const speech = useArenaVoice(text => {
  if (canAdjustDraft.value) setDraft(input.value ? `${input.value}\n${text}` : text)
})
const { listening, voiceNotice, toggleVoice, stopVoice } = speech

const routineNotice = computed(() => /^已完成 \d+ \/ \d+ 轮，请继续发送第 \d+ 轮发言。$/.test(notice.value))
const locked = computed(() => busy.value || props.auth.state.pending)
const count = computed(() => [...input.value].length)
const canAdjustDraft = computed(() => !locked.value && !uncertain.value && !draft.value && nextRound.value !== null)
const sendable = computed(() => canSend.value && !locked.value && hasNonWhitespace(input.value) && count.value <= USER_CONTENT_MAX_CHARS)
const timerText = computed(() => `${String(Math.floor(secondsLeft.value / 60)).padStart(2, '0')}:${String(secondsLeft.value % 60).padStart(2, '0')}`)
const streamStatus = computed(() => {
  if (streaming.value) return '正在接收 AI 回复'
  if (busy.value) return '正在处理请求'
  if (uncertain.value) return '等待确认会话状态'
  if (detail.value?.debate.status === 'completed') return '本场已结束'
  if (detail.value?.turns.at(-1)?.status === 'failed') return '等待重试'
  return nextRound.value === null ? '等待会话状态' : `第 ${nextRound.value} 轮 · 等待发言`
})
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

watch(id, value => {
  if (value && active) history.replaceState(null, '', `${location.pathname}${location.search}#debate=${value}`)
})
watch(draft, value => {
  if (value) input.value = value
  else if (detail.value?.turns.length) input.value = ''
})
watch(id, value => {
  if (value) void review.open(value)
})
watch(nextRound, () => {
  resetTimer()
  frameworkDialog.value = false
  draftNotice.value = ''
  stopVoice()
})
watch(streamText, value => {
  if (!timing.value || !value) return
  const elapsed = performance.now() - timing.value.start
  timing.value.first ||= elapsed
  timing.value.elapsed = elapsed
  timing.value.chars = [...value].length
}, { flush: 'sync' })
watch(() => props.focusReport && detail.value?.debate.status === 'completed', ready => {
  if (ready) jumpToReview()
}, { flush: 'post' })

async function submit() {
  if (!sendable.value) return
  stopVoice()
  playArenaSound()
  timing.value = { start: performance.now(), first: 0, elapsed: 0, chars: 0 }
  await panel.submit(draft.value || input.value)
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

async function focusAnnotation(keys: string[]) {
  selectedAnnotation.value = keys.includes(selectedAnnotation.value ?? '') ? selectedAnnotation.value : keys[0] ?? null
  railTab.value = 'coach'
  await nextTick()
  await annotationPanelRef.value?.focusFromMarker()
}

async function locateAnnotation(key: string) {
  selectedAnnotation.value = key
  locateAnnotationMarker(feedRef.value, key)
}

function locateReviewQuote(messageId: string, startCp: number, endCp: number) {
  return locateQuoteText(feedRef.value, messageId, startCp, endCp)
}

function locateArenaMessage(messageId: string) {
  const message = Array.from(feedRef.value?.querySelectorAll<HTMLElement>('[data-message-id]') ?? [])
    .find(element => element.dataset.messageId === messageId)
  const text = message?.querySelector<HTMLElement>('[data-message-content]')?.textContent
  if (text) locateReviewQuote(messageId, 0, [...text].length)
}

function canRepractice(quote: ReviewQuote | null) {
  return Boolean(quote?.resolved && detail.value?.turns.some(turn =>
    turn.messages.some(message => message.id === quote.message_id && message.role === 'user')))
}

function prepareRepractice(improvement: string, quote: ReviewQuote | null) {
  if (!quote || !canRepractice(quote) || quote.start_cp === null || quote.end_cp === null) return
  const located = locateReviewQuote(quote.message_id, quote.start_cp, quote.end_cp)
  if (!located || located.quote !== quote.quote) return
  void repracticePanelRef.value?.prepare({
    message_id: quote.message_id,
    start_cp: quote.start_cp,
    end_cp: quote.end_cp,
    quote: quote.quote,
    goal: improvement,
  })
}

function reviseMessage(messageId: string, content: string) {
  const annotation = (annotationItems.value.get(messageId) ?? []).find(item => item.anchor.resolved && item.improvement)
  const goal = annotation?.improvement ?? '让这段发言的论点和理由更清晰。'
  const fullText: ReviewQuote = {
    message_id: messageId,
    quote: content,
    start_cp: 0,
    end_cp: [...content].length,
    resolved: true,
  }
  prepareRepractice(goal, annotation?.anchor ?? fullText)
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

function jumpToReview() {
  if (detail.value?.debate.status === 'completed') focusedReportId.value = detail.value.debate.id
  const target = feedRef.value?.closest('.arena-main')?.querySelector<HTMLElement>('[data-match-review]')
    ?? feedRef.value?.closest('.arena-main')?.querySelector<HTMLElement>('[data-completed-summary]')
  target?.scrollIntoView?.({ block: 'start' })
}

function messageLabel(role: MessageRole, round: number) {
  const stance = role === 'user' ? detail.value?.debate.user_stance : detail.value?.debate.ai_stance
  const side = stance === 'pro' ? '正方' : '反方'
  const name = role === 'user' ? '我方' : detail.value ? AI_STYLE_LABELS[detail.value.debate.ai_style] : 'AI 对手'
  const speaker = ['一辩', '二辩', '三辩', '四辩'][round - 1] ?? ''
  return `${side}${speaker}（${name}）`
}

function localTime(value: string) {
  return new Date(value).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
}
function feedAtBottom(element: HTMLElement) {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= 64
}
function handleFeedScroll(event: Event) {
  followFeed.value = feedAtBottom(event.currentTarget as HTMLElement)
}
async function scrollFeedToBottom() {
  await nextTick()
  if (feedRef.value) feedRef.value.scrollTop = feedRef.value.scrollHeight
  followFeed.value = true
}
async function keepFeedPosition() {
  const element = feedRef.value
  if (!element || (!followFeed.value && !feedAtBottom(element))) return
  await scrollFeedToBottom()
}
watch([() => detail.value?.turns.length, streamText], () => { void keepFeedPosition() })

onMounted(() => {
  if (initialId && !invalidRoute) void panel.open(initialId)
})
onUnmounted(() => {
  active = false
  pauseTimer()
  stopVoice()
  panel.dispose()
  review.dispose()
})
</script>

<template>
  <section v-if="invalidRoute" class="card">
    <h2>会话地址无效</h2>
    <Button @click="newPractice">返回选题</Button>
  </section>
  <template v-else>
    <section v-if="!id" class="card">
      <h2>开始一次辩论练习</h2>
      <p>请前往辩题列表选择辩题、立场和流派。</p>
      <div class="heading-actions">
        <Button type="primary" :disabled="locked" @click="newPractice">开始新的练习</Button>
        <Button data-open-history :disabled="locked" @click="emit('open-history')">查看历史会话</Button>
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
            <Button :disabled="locked" @click="newPractice"><ArenaIcon name="shuffle" :size="14" />开始新的练习</Button>
          </div>
        </div>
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
            <div class="momentum-empty" :aria-label="momentum ? '双方实时气势' : '气势数据待接入，当前显示中立比例'">
              <span :style="{ flex: momentum?.pro_percent ?? 50 }"></span>
              <span :style="{ flex: 100 - (momentum?.pro_percent ?? 50) }"></span>
            </div>
            <span v-if="detail" class="sr-only">已完成 {{ detail.debate.completed_rounds }} / {{ detail.debate.total_rounds }} 轮</span>
          </div>
        </div>
      </header>

      <div class="arena-grid" data-arena-grid>
        <main class="arena-main" aria-label="首轮辩论面板">
          <div class="arena-statusbar">
            <div>
              <span class="status-dot" :class="{ live: streaming, done: detail?.debate.status === 'completed' }"></span>
              <span :title="detail ? `已完成 ${detail.debate.completed_rounds} / ${detail.debate.total_rounds} 轮` : undefined">{{ streaming ? '正在接收回复' : detail?.debate.status === 'completed' ? '本场已完成' : currentStage ? `当前环节：第 ${currentStage.round} 轮 · ${currentStage.label} — ${currentStage.objective}` : '正在读取阶段' }}</span>
            </div>
            <div class="annotation-legend" aria-label="批注图例">
              <span><i class="annotation-swatch strength"></i>我方亮点</span>
              <span><i class="annotation-swatch fallacy"></i>我方漏洞</span>
              <span><i class="annotation-swatch evidence"></i>论据补强</span>
              <span><i class="annotation-swatch weakness"></i>敌方破绽</span>
              <span><i class="annotation-swatch threat"></i>敌方杀招</span>
            </div>
          </div>
          <p v-if="notice" v-show="!routineNotice" class="notice-inline" role="status" aria-live="polite">{{ notice }}</p>

          <div class="feed-wrap">
            <div id="debateFeed" ref="feedRef" class="speech-feed" @scroll="handleFeedScroll">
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
                      <span class="message-stage">第 {{ turn.round_no }} 轮 · {{ stageItems[turn.round_no - 1]?.short }}</span>
                    </div>
                    <time :datetime="message.created_at">{{ localTime(message.created_at) }}</time>
                  </div>
                  <p data-message-content tabindex="-1"><AnnotatedText :content="message.content" :items="annotationItems.get(message.id) ?? []" :show-markers="showAnnotations" :selected-key="selectedAnnotation" @select="focusAnnotation" /></p>
                  <Button
                    v-if="detail?.debate.status === 'completed' && message.role === 'user' && !reviewUnavailable"
                    class="revise-button"
                    type="text"
                    size="mini"
                    @click="reviseMessage(message.id, message.content)"
                  >
                    修订并重评
                  </Button>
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
              <section v-if="streaming" class="stream-preview" data-stream-preview aria-label="实时回复预览" :aria-busy="streaming">
                <h3>第 {{ streamRound }} 轮 · 正在接收回复</h3>
                <p class="muted">以下为临时片段，尚未确认保存；提交确认后才计入正式消息和完成轮数。</p>
                <p class="stream-text" data-stream-text aria-live="polite">{{ streamText || '正在等待首个回复片段…' }}</p>
                <Button data-stop-stream :disabled="props.auth.state.pending" @click="panel.cancelStream">停止等待并查询</Button>
                <p class="muted">断线或停止等待后先查询已保存状态，不自动重新生成。</p>
              </section>
              <div v-if="!detail?.turns.length && !streaming" class="feed-system-guide">
                <ArenaIcon name="gavel" :size="16" />
                <div><strong>主席台 · 赛制引导</strong>请开始第一轮一辩立论，可直接输入观点。</div>
              </div>
            </div>
            <button v-if="!followFeed" type="button" class="jump-latest" data-jump-latest @click="scrollFeedToBottom"><ArenaIcon name="arrow-down" :size="14" />回到底部</button>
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
              <button type="button" class="composer-tool tool-strong" :disabled="!canAdjustDraft" @click="setDraft(sampleArguments.strong)">
                <ArenaIcon name="sparkles" :size="12" />预设高分辩词
              </button>
              <button type="button" class="composer-tool tool-flawed" :disabled="!canAdjustDraft" @click="setDraft(sampleArguments.flawed)">
                <ArenaIcon name="bug" :size="12" />预设漏洞辩词（测排雷）
              </button>
            </div>
            <fieldset v-if="frameworkDialog" class="framework-options">
              <legend>生成当前轮的三段论框架？</legend>
              <p>确认后可能调用已配置的模型。本地框架无需调用模型。</p>
              <div>
                <Button size="mini" @click="frameworkDialog = false">取消</Button>
                <Button size="mini" @click="frameworkDialog = false; setDraft(localFramework)">用本地框架</Button>
                <Button size="mini" :disabled="Boolean(arenaPending) || !canAdjustDraft" @click="requestDraft('framework')">确认生成</Button>
              </div>
            </fieldset>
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
                    <button
                      type="button"
                      class="voice-input-placeholder"
                      :disabled="!canAdjustDraft && !listening"
                      :aria-pressed="listening"
                      @click="toggleVoice"
                    ><ArenaIcon name="mic" :size="12" />{{ listening ? '停止语音输入' : '语音输入' }}</button>
                    <span class="char-count">{{ count }} 字</span>
                  </div>
                </div>
                <p id="content-help" class="sr-only">{{ count }} / {{ USER_CONTENT_MAX_CHARS }} 个 Unicode 字符；请围绕辩题表达你的论点。</p>
              </div>
              <Button
                type="primary"
                html-type="submit"
                :class="{ 'send-normal': !draft }"
                :disabled="!sendable"
                :loading="busy"
              >
                <ArenaIcon name="send" :size="16" />
                {{ busy ? '正在处理…' : draft ? '重新发送原请求' : detail.debate.mode === 'standard_4' ? '发送交锋' : nextRound === 1 ? '发送首轮' : `发送第 ${nextRound} 轮` }}
              </Button>
            </div>
          </form>

          <div v-if="detail?.debate.status === 'completed'" class="arena-finish">
            <div class="finish-banner">
              <span><ArenaIcon name="trophy" :size="20" /></span>
              <div><strong>本场交锋已完成</strong><p>查看发言原文、逐句诊断与结构化总结。</p></div>
              <a :href="`#review=${detail.debate.id}`">查看本场深度复盘 <ArenaIcon name="arrow-right" :size="14" /></a>
            </div>
            <SummaryPanel
              data-completed-summary
              :summary="detail.summary_status"
              :busy="locked"
              :can-retry="canRetrySummary"
              :can-start="!locked && !uncertain && detail.summary_status.status === 'not_started'"
              @retry="panel.retrySummary"
              @start="panel.requestSummary"
            />
            <p v-if="reviewNotice && !reviewUnavailable" class="notice-inline" role="status" data-review-notice>{{ reviewNotice }}</p>
            <details
              v-if="id && detail.debate.mode === 'standard_4'"
              class="jury-details"
              @toggle="juryOpen ||= ($event.target as HTMLDetailsElement).open"
            >
              <summary>五维评分与裁判团</summary>
              <JuryPanel
                v-if="juryOpen"
                :client="auth.client"
                :debate-id="id"
                :practice="detail.debate.practice"
                @settled="emit('cup-changed')"
              />
            </details>
            <ReviewPanel
              v-if="!reviewUnavailable"
              data-match-review
              :feedback-only="detail.debate.mode === 'standard_4'"
              :review="reviewStatus"
              :busy="locked || reviewBusy"
              :loading="reviewLoading"
              :can-generate="canGenerateReview && !locked && !uncertain"
              :can-retry="canRetryReview && !locked && !uncertain"
              :locate="locateReviewQuote"
              :repractice="prepareRepractice"
              :can-repractice="canRepractice"
              @generate="review.generate"
              @retry="review.retry"
              @refresh="review.refresh()"
            />
            <ReviewSharing
              v-if="id && detail.debate.mode === 'standard_4' && (focusReport || focusedReportId === id)"
              :key="id"
              :client="auth.client"
              :debate-id="id"
            />
            <RepracticePanel
              v-if="id && !reviewUnavailable"
              :key="id"
              ref="repracticePanelRef"
              :client="auth.client"
              :debate-id="id"
            />
          </div>
        </main>

        <aside class="arena-rail" data-arena-rail aria-label="竞技场侧栏">
          <div class="rail-tabs" role="tablist" aria-label="竞技场工具">
            <button type="button" role="tab" :aria-selected="railTab === 'coach'" @click="railTab = 'coach'"><ArenaIcon name="bot" :size="14" />AI 教练</button>
            <button type="button" role="tab" :aria-selected="railTab === 'clash'" @click="railTab = 'clash'"><ArenaIcon name="branch" :size="14" />交锋图谱</button>
            <button type="button" role="tab" :aria-selected="railTab === 'stream'" @click="railTab = 'stream'"><ArenaIcon name="activity" :size="14" />AI 进度</button>
          </div>
          <div v-show="railTab === 'coach'" id="rail-coach" class="rail-content" role="tabpanel">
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
              <details class="tactical-hints" :open="detail.turns.length === 0">
                <summary><strong><ArenaIcon name="lightbulb" :size="14" />第 {{ nextRound ?? detail.debate.completed_rounds }} 轮攻防锦囊</strong><span><small>点击展开</small><ArenaIcon name="chevron-down" :size="14" /></span></summary>
                <p v-if="hint">{{ hint.text }} <small>{{ hint.source === 'ai' ? 'AI 提炼' : '本地建议' }}</small></p>
                <p v-else class="muted">{{ arenaLoading ? '正在读取锦囊…' : '可先发言，或生成当前轮的提示。' }}</p>
                <Button
                  size="mini"
                  :loading="arenaPending === 'hints'"
                  :disabled="locked || uncertain || Boolean(arenaPending)"
                  @click="assist('hints')"
                >AI 重新生成</Button>
                <StrategyPanel v-if="railTab === 'coach'" :auth="auth" :detail="detail" :disabled="locked || uncertain" />
              </details>
            </AnnotationPanel>
            <div v-else-if="detail" class="coach-annotation-placeholder">
              <div><strong><ArenaIcon name="highlighter" :size="14" />行内精准批注</strong></div>
              <p>训练赛批注待接入。</p>
            </div>
          </div>
          <div v-if="railTab === 'clash'" id="rail-clash" class="rail-content" role="tabpanel">
            <p class="clash-intro">实时提取双方核心交锋点（Clash Points），追踪每个争议战场的主导权变化。</p>
            <div v-if="!arena.rounds.length" class="clash-empty">
              <div><strong>交锋焦点</strong><span>待接入</span></div>
              <p class="pro"><strong>正</strong>暂无正方交锋数据</p>
              <p class="con"><strong>反</strong>暂无反方交锋数据</p>
            </div>
            <article v-for="round in arena.rounds" v-else :key="round.round_no" class="graph-round">
              <h4><button type="button" @click="locateArenaMessage(round.user_message_id)">第 {{ round.round_no }} 轮争点</button></h4>
              <p><strong>我方：</strong>{{ round.user_point }}</p>
              <p><button type="button" @click="locateArenaMessage(round.assistant_message_id)"><strong>对方：</strong>{{ round.assistant_point }}</button></p>
            </article>
          </div>
          <div v-else-if="railTab === 'stream'" id="rail-stream" class="rail-content" role="tabpanel">
            <ArenaProgress>
              {{ notice || (streaming ? 'AI 正在生成回复…' : `已完成 ${detail?.debate.completed_rounds ?? 0} / ${detail?.debate.total_rounds ?? 0} 轮`) }}
            </ArenaProgress>
            <p class="muted">{{ streamStatus }}</p>
            <p v-if="timing?.first" class="muted">首段延迟 {{ Math.round(timing.first) }} ms · {{ Math.round(timing.chars * 1000 / Math.max(1, timing.elapsed)) }} 字/秒</p>
            <p v-else class="muted">本次尚未收到回复片段。</p>
          </div>
        </aside>
      </div>
    </section>
  </template>
</template>

<style scoped src="./arena.css"></style>
<style scoped src="./arena-annotation-colors.css"></style>
