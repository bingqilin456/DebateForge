<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { AI_STYLE_LABELS } from '../debate/styles'
import type { DebateDetail, SummaryStatus } from '../types/api'
import SummaryPanel from '../components/debate/SummaryPanel.vue'
import ReportAnnotationText, { type ReportAnnotation } from '../components/debate/ReportAnnotationText.vue'
import NeonRadarChart from '../components/debate/NeonRadarChart.vue'
import JuryPanel from '../components/debate/JuryPanel.vue'
import RepracticePanel from '../components/debate/RepracticePanel.vue'
import ReviewSharing from '../components/debate/ReviewSharing.vue'
import SafeMarkdown from '../components/SafeMarkdown.vue'
import type { ApiClient } from '../api/client'
import type { Verdict } from '../api/jury'
import ArenaIcon from '../components/debate/ArenaIcon.vue'
import { formatDebateCopy } from '../utils/debateCopy'
import { scrollMarkIntoCenter } from '../utils/scrollToMark'

export interface ReportViewProps {
  detail?: DebateDetail | null
  summary?: SummaryStatus
  annotations?: Record<string, ReportAnnotation[]>
  source?: 'current' | 'showcase'
  busy?: boolean
  canRetry?: boolean
  canStart?: boolean
  client?: ApiClient
  verdict?: Verdict
  previewVerdict?: Verdict
  preview?: boolean
  canSwitch?: boolean
  annotationLoading?: boolean
  annotationError?: boolean
  annotationNotice?: string
}

const props = withDefaults(defineProps<ReportViewProps>(), {
  detail: null,
  annotations: () => ({}),
  source: 'current',
  busy: false,
  canRetry: false,
  canStart: false,
  preview: false,
  canSwitch: true,
})

const emit = defineEmits<{
  'retry-summary': []
  'start-summary': []
  'switch-source': []
  'retry-annotations': []
  verdict: [value: Verdict]
}>()

const summary = computed<SummaryStatus>(() => props.summary ?? props.detail?.summary_status ?? {
  status: 'not_started',
  attempt_version: null,
})
const isPreview = computed(() => props.preview || props.source === 'showcase')
const topicTitle = computed(() => props.detail?.debate.topic.title ?? '当前会话')
const sourceLabel = computed(() => isPreview.value ? '完整示例复盘' : '当前对局')
const opponentLabel = computed(() => {
  const debate = props.detail?.debate
  return debate ? `AI · ${AI_STYLE_LABELS[debate.ai_style]}` : 'AI 对手'
})
const activeVerdict = computed(() => isPreview.value ? props.previewVerdict : props.verdict)
const transcript = computed(() => props.detail?.turns.flatMap(turn => turn.messages.map(message => ({
  ...message,
  roundNo: turn.round_no,
  turnStatus: turn.status,
  attemptVersion: turn.attempt_version,
  errorCode: turn.error_code,
}))) ?? [])
const openingContent = computed(() => props.detail?.debate.opening_content?.trim() ?? '')
const hasTranscript = computed(() => transcript.value.length > 0 || (props.detail?.turns.length ?? 0) > 0
  || Boolean(openingContent.value))
// 只有真实演示兜底回复（model_name=fake）才限制裁判席为本地演示裁判；
// 普通练手局即便未解锁赛段，也允许真实模型裁判团打分（不计正式 ELO）。
const restrictJuryDemo = computed(() => props.detail?.turns.some(turn =>
  turn.messages.some(message => message.model_name === 'fake')) ?? false)
const selectedAnnotation = ref<ReportAnnotation | null>(null)
const locatedAnnotationId = ref<string | null>(null)
const messageElements = new Map<string, HTMLElement>()
const jumpButtonElements = new Map<string, HTMLElement>()
const transcriptList = ref<HTMLElement | null>(null)
const inspectorStrip = ref<HTMLElement | null>(null)
type ReportFilter = 'all' | ReportAnnotation['category']
interface ReportAnnotationEntry {
  annotation: ReportAnnotation
  messageId: string
  roundNo: number
  role: 'user' | 'assistant'
}
const reportFilters: ReadonlyArray<readonly [ReportFilter, string]> = [
  ['all', '全部'],
  ['strength', '我方亮点'],
  ['fallacy', '我方漏洞'],
  ['evidence', '论据补强'],
  ['ai_weakness', '敌方破绽'],
  ['ai_threat', '敌方杀招'],
]
const activeFilter = ref<ReportFilter>('all')
const filteredTranscript = computed(() => transcript.value.map(message => ({
  ...message,
  annotations: props.annotations?.[message.id] ?? [],
})))
const dimensions = ['逻辑严密性', '论据充分度', '临场反击力', '价值升华', '表达感染力']
const outcomes = { win: '我方胜出', loss: 'AI 胜出', draw: '平局' }
const userStance = computed(() => props.detail?.debate.user_stance ?? 'pro')
const score = computed(() => activeVerdict.value?.score)
const radar = computed(() => dimensions.map((title, index) => ({ title, score: score.value?.user[index] ?? 0 })))
const radarOpponent = computed(() => score.value?.assistant ?? [0, 0, 0, 0, 0])
const canWrite = computed(() => props.detail?.debate.status === 'completed' && !isPreview.value && Boolean(props.client))
const allAnnotationEntries = computed<ReportAnnotationEntry[]>(() => filteredTranscript.value.flatMap(message =>
  message.annotations.map(annotation => ({
    annotation,
    messageId: annotation.message_id || message.id,
    roundNo: message.roundNo,
    role: message.role === 'user' ? 'user' : 'assistant',
  })),
))
const filterCounts = computed<Record<string, number>>(() => {
  const counts: Record<string, number> = { all: allAnnotationEntries.value.length }
  for (const entry of allAnnotationEntries.value) {
    counts[entry.annotation.category] = (counts[entry.annotation.category] ?? 0) + 1
  }
  return counts
})
const visibleEntries = computed(() => allAnnotationEntries.value
  .filter(entry => activeFilter.value === 'all' || entry.annotation.category === activeFilter.value))
const visibleAnnotations = computed(() => visibleEntries.value.map(entry => entry.annotation))
const selectedIndex = computed(() => {
  const id = selectedAnnotation.value?.id
  if (!id) return -1
  return visibleEntries.value.findIndex(entry => entry.annotation.id === id)
})
const selectedEntry = computed<ReportAnnotationEntry | null>(() =>
  selectedIndex.value >= 0 ? (visibleEntries.value[selectedIndex.value] ?? null) : null)
const eloText = computed(() => {
  const delta = activeVerdict.value?.elo_delta
  if (typeof delta === 'number') return `${delta > 0 ? '+' : ''}${delta} ELO`
  if (props.detail?.debate.practice && !isPreview.value) return '练手局不计 ELO'
  return score.value ? 'ELO 待结算' : 'ELO 待裁决'
})
function formatCopy(text: string) {
  return formatDebateCopy(text, userStance.value)
}
const displaySummary = computed<SummaryStatus>(() => {
  const value = summary.value
  if (value.status !== 'completed') return value
  const copy = (text: string) => formatCopy(text)
  return {
    ...value,
    content: {
      strengths: value.content.strengths.map(item => ({ ...item, point: copy(item.point), reason: copy(item.reason) })),
      issues: value.content.issues.map(item => ({ ...item, point: copy(item.point), reason: copy(item.reason) })),
      suggestions: value.content.suggestions.map(item => ({ ...item, action: copy(item.action), example: copy(item.example) })),
    },
  }
})
function compactCopy(text: string, max = 118) {
  const points = [...formatCopy(text).replace(/\s+/g, ' ').trim()]
  return points.length > max ? `${points.slice(0, max).join('')}…` : points.join('')
}
const verdictNarrative = computed(() => {
  const firstSeatReason = activeVerdict.value?.seats
    .filter(seat => seat.status === 'completed' && seat.reason?.trim())
    .map(seat => seat.reason!.trim())[0]
  const result = score.value ? `${outcomes[score.value.outcome]}，总分 ${score.value.user_total} : ${score.value.assistant_total}。` : ''
  if (firstSeatReason) return compactCopy(`${result}${firstSeatReason}`)
  if (summary.value.status === 'completed') {
    const content = summary.value.content
    const first = content.strengths[0] ?? content.issues[0]
    if (first) return compactCopy(`${result}亮点：${first.point}。${first.reason}`)
  }
  if (score.value) return `本场裁决已完成：我方 ${score.value.user_total} 分，AI 对手 ${score.value.assistant_total} 分。点击左侧高亮句查看逐句诊断。`
  if (activeVerdict.value?.status === 'generating') return 'AI 裁判团正在评阅本场发言，完成后将展示分票、五维表现与改写建议。'
  return '暂无裁决'
})
const repractice = ref<InstanceType<typeof RepracticePanel> | null>(null)

function revise(message: (typeof filteredTranscript.value)[number]) {
  void repractice.value?.prepare({
    message_id: message.id,
    start_cp: 0,
    end_cp: [...message.content].length,
    quote: message.content,
    goal: message.annotations.find(note => note.improvement)?.improvement ?? '让论点和理由更清晰。',
  }, message.annotations)
}

function roundTitle(roundNo: number) {
  if (roundNo === 1) return '一辩立论'
  if (roundNo === 2) return '二辩攻辩'
  if (roundNo === 3) return '自由交锋'
  return '四辩结辩'
}

function selectAnnotation(annotation: ReportAnnotation, options: { locate?: boolean } = {}) {
  selectedAnnotation.value = annotation
  locatedAnnotationId.value = null
  void scrollJumpChipIntoView(annotation.id)
  if (options.locate) void locateSelectedAnnotation({ focusMark: false })
}

function selectFilter(filter: ReportFilter) {
  activeFilter.value = filter
  const available = visibleAnnotations.value
  if (!selectedAnnotation.value || !available.some(annotation => annotation.id === selectedAnnotation.value?.id)) {
    selectedAnnotation.value = available[0] ?? null
  }
  if (selectedAnnotation.value) {
    void scrollJumpChipIntoView(selectedAnnotation.value.id)
    void locateSelectedAnnotation({ focusMark: false })
  }
}

function stepAnnotation(delta: -1 | 1) {
  const entries = visibleEntries.value
  if (entries.length <= 1) return
  const current = selectedIndex.value >= 0 ? selectedIndex.value : 0
  const next = (current + delta + entries.length) % entries.length
  const target = entries[next]
  if (!target) return
  selectAnnotation(target.annotation, { locate: true })
}

function handleInspectorKeydown(event: KeyboardEvent) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const target = event.target as HTMLElement | null
  if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    stepAnnotation(-1)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    stepAnnotation(1)
  }
}

function annotationShortLabel(annotation: ReportAnnotation) {
  switch (annotation.category) {
    case 'strength': return '亮点'
    case 'fallacy': return '漏洞'
    case 'evidence': return '论据'
    case 'ai_weakness': return '破绽'
    case 'ai_threat': return '杀招'
    default: return annotation.label.slice(0, 2) || '批注'
  }
}

function annotationBadgeClass(category: ReportAnnotation['category']) {
  switch (category) {
    case 'strength': return 'badge-strength'
    case 'fallacy': return 'badge-fallacy'
    case 'evidence': return 'badge-evidence'
    case 'ai_weakness': return 'badge-weakness'
    case 'ai_threat': return 'badge-threat'
    default: return 'badge-fallacy'
  }
}

function annotationChipToneClass(category: ReportAnnotation['category']) {
  switch (category) {
    case 'strength': return 'tone-strength'
    case 'fallacy': return 'tone-fallacy'
    case 'evidence': return 'tone-evidence'
    case 'ai_weakness': return 'tone-weakness'
    case 'ai_threat': return 'tone-threat'
    default: return 'tone-fallacy'
  }
}

function registerMessage(messageId: string, element: Element | null) {
  if (element) messageElements.set(messageId, element as HTMLElement)
  else messageElements.delete(messageId)
}

function registerJumpButton(annotationId: string, element: Element | null) {
  if (element) jumpButtonElements.set(annotationId, element as HTMLElement)
  else jumpButtonElements.delete(annotationId)
}

async function scrollJumpChipIntoView(annotationId: string) {
  await nextTick()
  const strip = inspectorStrip.value
  const chip = jumpButtonElements.get(annotationId)
  if (!strip || !chip) return
  const stripRect = strip.getBoundingClientRect()
  const chipRect = chip.getBoundingClientRect()
  const chipOffsetInStrip = strip.scrollLeft + (chipRect.left - stripRect.left)
  const targetLeft = chipOffsetInStrip - (strip.clientWidth - chipRect.width) / 2
  const maxLeft = Math.max(0, strip.scrollWidth - strip.clientWidth)
  const left = Math.min(maxLeft, Math.max(0, targetLeft))
  if (typeof strip.scrollTo === 'function') strip.scrollTo({ left, behavior: 'smooth' })
  else strip.scrollLeft = left
}

async function locateSelectedAnnotation(options: { focusMark?: boolean } = {}) {
  const annotation = selectedAnnotation.value
  const messageId = annotation?.message_id || selectedEntry.value?.messageId
  if (!annotation || !messageId) return
  await nextTick()
  const message = messageElements.get(messageId)
  if (!message) return
  const mark = Array.from(message.querySelectorAll<HTMLElement>('[data-annotation-id]'))
    .find(element => element.dataset.annotationId === annotation.id) ?? null
  scrollMarkIntoCenter(transcriptList.value, mark, message)
  if (options.focusMark !== false) mark?.focus({ preventScroll: true })
  locatedAnnotationId.value = annotation.id
  window.setTimeout(() => {
    if (locatedAnnotationId.value === annotation.id) locatedAnnotationId.value = null
  }, 1500)
}

function downloadPreview() {
  const content = [
    `# ${topicTitle.value}`,
    '',
    `> ${verdictNarrative.value}`,
    '',
    ...transcript.value.map(message => `## 第 ${message.roundNo} 轮 · ${message.role === 'user' ? '我方' : 'AI 对手'}\n\n${message.content}`),
  ].join('\n')
  const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'siyige-showcase-review.md'
  link.click()
  URL.revokeObjectURL(url)
}

watch(
  () => [props.annotations, activeFilter.value, props.annotationLoading, props.annotationError] as const,
  () => {
    const available = visibleAnnotations.value
    if (selectedAnnotation.value && available.some(annotation => annotation.id === selectedAnnotation.value?.id)) return
    selectedAnnotation.value = available[0] ?? null
  },
  { immediate: true, deep: true },
)

onUnmounted(() => {
  messageElements.clear()
  jumpButtonElements.clear()
})
</script>

<template>
  <section class="report-view" aria-label="赛后深度复盘报告" data-view="report" :data-debate-id="detail?.debate.id" :aria-busy="busy">
    <header class="report-header">
      <div class="report-heading">
        <div class="report-heading-line">
          <h2>赛后深度复盘报告</h2>
          <span class="source-badge" data-report-source>{{ sourceLabel }}</span>
        </div>
        <p class="report-subtitle" data-report-motion>辩题：{{ topicTitle }} · {{ opponentLabel }}</p>
      </div>
      <div class="report-actions">
        <button type="button" class="report-action action-neutral" data-report-toggle-source :disabled="!canSwitch" @click="emit('switch-source')">
          <ArenaIcon name="shuffle" :size="14" />切换：当前对局 / 完整示例
        </button>
        <ReviewSharing
          v-if="client && detail && canWrite && detail.debate.mode !== 'training_v2'"
          :client="client"
          :debate-id="detail.debate.id"
          compact
        />
        <template v-else-if="isPreview">
          <button type="button" class="report-action action-jade" disabled title="示例复盘不会发布到热门榜">
            <ArenaIcon name="globe" :size="14" />公开复盘到热门榜
          </button>
          <button type="button" class="report-action action-ink" data-report-export @click="downloadPreview">
            <ArenaIcon name="download" :size="14" />导出复盘报告 (.md)
          </button>
        </template>
      </div>
    </header>

    <div class="overview-grid">
      <section class="report-card verdict-card" aria-labelledby="verdict-heading">
        <div class="score-zone" :data-report-score="score ? '' : undefined">
          <div class="verdict-topline">
            <span class="card-kicker">AI 裁判团综合裁决</span>
            <span v-if="score" class="elo-pill">{{ eloText }}</span>
          </div>
          <div v-if="score" class="score-line">
            <strong class="score-pro">{{ score.user_total }}</strong>
            <span class="score-vs">vs</span>
            <strong class="score-con">{{ score.assistant_total }}</strong>
            <span class="winner-badge" :class="`is-${score.outcome}`">{{ outcomes[score.outcome] }}</span>
          </div>
          <div v-else class="score-line score-placeholder"><strong>待裁决</strong><span>AI 裁判团尚未完成评分</span></div>
        </div>
        <p id="verdict-heading" class="verdict-description">{{ verdictNarrative }}</p>
        <div class="dimension-bars" aria-label="五维得分">
          <div v-for="(label, index) in dimensions" :key="label" class="dimension-row">
            <span class="dimension-label">{{ label }}</span>
            <strong>{{ score ? score.user[index] : '—' }}</strong>
            <div class="dimension-track" aria-hidden="true">
              <i :style="{ width: `${score?.user[index] ?? 0}%` }"></i>
              <b :style="{ left: `${score?.assistant[index] ?? 0}%` }"></b>
            </div>
          </div>
        </div>
      </section>

      <section class="report-card radar-card" aria-labelledby="radar-heading">
        <div class="card-heading">
          <h3 id="radar-heading">五维思辨能力雷达图</h3>
          <span class="card-note">我方表现 vs AI 对手</span>
        </div>
        <div class="radar-canvas">
          <NeonRadarChart :dimensions="radar" :opponent-scores="radarOpponent" :min="0" :empty="!score" />
        </div>
      </section>
    </div>

    <JuryPanel
      v-if="client && detail && canWrite"
      class="report-card"
      :client="client"
      :debate-id="detail.debate.id"
      :practice="detail.debate.practice"
      :restrict-demo="restrictJuryDemo"
      :user-stance="userStance"
      compact
      @verdict="emit('verdict', $event)"
    />
    <JuryPanel
      v-else-if="isPreview && activeVerdict"
      class="report-card"
      compact
      read-only
      :preview-verdict="activeVerdict"
      :user-stance="userStance"
    />

    <div class="transcript-grid">
      <section class="report-card transcript-card" aria-labelledby="transcript-heading">
        <div class="transcript-heading">
          <h3 id="transcript-heading"><ArenaIcon name="scan-text" :size="16" />四轮全文行内批注复盘</h3>
          <div class="filter-list" aria-label="批注筛选">
            <button
              v-for="filter in reportFilters"
              :key="filter[0]"
              type="button"
              :class="['filter-button', { active: activeFilter === filter[0], 'is-empty': filter[0] !== 'all' && !(filterCounts[filter[0]] ?? 0) }]"
              :data-report-filter="filter[0]"
              @click="selectFilter(filter[0])"
            >
              <span>{{ filter[1] }}</span>
              <span v-if="allAnnotationEntries.length > 0" class="filter-count">{{ filterCounts[filter[0]] ?? 0 }}</span>
            </button>
          </div>
        </div>
        <div v-if="annotationError" class="transcript-status error" role="alert">
          {{ annotationNotice }} <button type="button" @click="emit('retry-annotations')">重试批注</button>
        </div>
        <p v-else-if="annotationLoading || annotationNotice" class="transcript-status" role="status">{{ annotationLoading ? '正在读取批注…' : annotationNotice }}</p>
        <div id="reportTranscriptList" ref="transcriptList" class="transcript-list" data-report-transcript>
          <article v-if="openingContent" class="transcript-message assistant opening-transcript" data-report-opening>
            <header>
              <div><strong>正方一辩（AI）</strong><span>开篇立论 · 先于第 1 轮</span></div>
            </header>
            <div class="opening-copy"><SafeMarkdown :content="openingContent" /></div>
          </article>
          <template v-if="hasTranscript">
            <article
              v-for="message in filteredTranscript"
              :key="message.id"
              :ref="element => registerMessage(message.id, element as Element | null)"
              :class="['transcript-message', message.role, { 'is-located': message.annotations.some(annotation => annotation.id === locatedAnnotationId) }]"
              :data-message-id="message.id"
              :data-round-no="message.roundNo"
              :data-report-message-id="message.id"
            >
              <header>
                <div><strong>{{ message.role === 'user' ? '你的发言' : 'AI 回复' }}</strong><span>第 {{ message.roundNo }} 轮 · {{ roundTitle(message.roundNo) }}</span></div>
                <button v-if="canWrite && message.role === 'user' && message.turnStatus === 'completed' && message.content.trim()" type="button" class="revision-button" @click="revise(message)">
                  <ArenaIcon name="pencil" :size="12" />修订并重评
                </button>
              </header>
              <p><ReportAnnotationText :content="message.content" :items="activeFilter === 'all' ? message.annotations : message.annotations.filter(annotation => annotation.category === activeFilter)" :selected-id="selectedAnnotation?.id ?? null" @select="annotation => selectAnnotation(annotation)" /></p>
            </article>
          </template>
          <p v-else class="empty-state" role="status">{{ detail ? '当前会话还没有可供复盘的正式发言。' : '读取会话后显示正式发言。' }}</p>
          <template v-for="turn in detail?.turns" :key="turn.id">
            <p v-if="turn.status === 'generating'" class="transcript-status" role="status">第 {{ turn.round_no }} 轮仍在生成，暂不纳入正式复盘。</p>
            <p v-else-if="turn.status === 'failed'" class="transcript-status error" role="alert">第 {{ turn.round_no }} 轮生成失败（{{ turn.error_code }}），已保存的发言仍可查看。</p>
          </template>
        </div>
      </section>

      <aside class="report-card inspector-card" aria-labelledby="inspector-heading" data-report-inspector @keydown="handleInspectorKeydown">
        <div class="inspector-heading">
          <h3 id="inspector-heading"><ArenaIcon name="microscope" :size="16" />逐句诊断与大师改写</h3>
          <div v-if="visibleEntries.length > 0" class="inspector-nav" data-inspector-nav role="group" aria-label="切换批注">
            <button
              type="button"
              class="inspector-nav-btn"
              data-inspector-prev
              :disabled="visibleEntries.length <= 1"
              aria-label="上一条批注"
              title="上一条批注（←）"
              @click="stepAnnotation(-1)"
            >
              <ArenaIcon name="chevron-left" :size="14" />
              <span>上一条</span>
            </button>
            <span class="inspector-counter" data-inspector-counter aria-live="polite">
              {{ selectedIndex >= 0 ? selectedIndex + 1 : 1 }} / {{ visibleEntries.length }}
            </span>
            <button
              type="button"
              class="inspector-nav-btn"
              data-inspector-next
              :disabled="visibleEntries.length <= 1"
              aria-label="下一条批注"
              title="下一条批注（→）"
              @click="stepAnnotation(1)"
            >
              <span>下一条</span>
              <ArenaIcon name="chevron-right" :size="14" />
            </button>
          </div>
          <span v-else>点击左侧高亮句查看</span>
        </div>
        <div v-if="visibleEntries.length > 0" ref="inspectorStrip" class="inspector-strip" data-inspector-strip role="navigation" aria-label="批注快速定位条">
          <button
            v-for="(entry, index) in visibleEntries"
            :key="entry.annotation.id"
            :ref="element => registerJumpButton(entry.annotation.id, element as Element | null)"
            type="button"
            :class="['inspector-chip', annotationChipToneClass(entry.annotation.category), { 'is-active': selectedAnnotation?.id === entry.annotation.id }]"
            :data-inspector-jump="entry.annotation.id"
            :aria-current="selectedAnnotation?.id === entry.annotation.id ? 'true' : undefined"
            :title="`第 ${entry.roundNo} 轮 · ${entry.annotation.label}：${entry.annotation.quote.trim()}`"
            @click="selectAnnotation(entry.annotation, { locate: true })"
          >
            <i class="chip-dot" aria-hidden="true"></i>
            <span class="chip-round">R{{ entry.roundNo }}</span>
            <span class="chip-label">{{ annotationShortLabel(entry.annotation) }}</span>
            <span class="sr-only">（第 {{ index + 1 }} 条）</span>
          </button>
        </div>
        <div v-if="selectedAnnotation" class="inspector-detail" role="status">
          <div class="inspector-meta">
            <span :class="['inspector-label', annotationBadgeClass(selectedAnnotation.category)]">[{{ selectedAnnotation.label }}]</span>
            <span>{{ selectedEntry ? `第 ${selectedEntry.roundNo} 轮 · ${selectedEntry.role === 'user' ? '你的发言' : 'AI 回复'}` : '当前选中原文' }}</span>
          </div>
          <div class="inspect-block quote-box">
            <div class="quote-heading">
              <span class="block-kicker">原文定位</span>
              <button v-if="selectedAnnotation.message_id || selectedEntry?.messageId" type="button" class="quote-locate-link" data-inspector-locate @click="locateSelectedAnnotation()">
                定位原文 ↗
              </button>
            </div>
            <blockquote>
              <button v-if="selectedAnnotation.message_id || selectedEntry?.messageId" type="button" @click="locateSelectedAnnotation()">
                <SafeMarkdown :content="`“${selectedAnnotation.quote.trim()}”`" inline />
              </button>
              <template v-else>“{{ selectedAnnotation.quote.trim() }}”</template>
            </blockquote>
          </div>
          <div class="inspect-block diagnosis">
            <span class="block-kicker">诊断分析</span>
            <SafeMarkdown :content="formatCopy(selectedAnnotation.reason)" />
          </div>
          <div class="inspect-block inspector-suggestion">
            <span class="block-kicker"><ArenaIcon name="wand-2" :size="13" />改写建议</span>
            <SafeMarkdown :content="formatCopy(selectedAnnotation.improvement)" />
          </div>
        </div>
        <div v-else class="inspector-placeholder" role="status">
          <ArenaIcon name="microscope" :size="24" />
          <strong>{{ annotationLoading ? '正在读取批注…' : annotationError ? '重试后可查看批注' : visibleAnnotations.length ? '等待一条可分析的原文' : '当前筛选下暂无批注' }}</strong>
          <p>{{ annotationError ? '批注加载失败，重试后会恢复逐句诊断。' : visibleAnnotations.length ? '点击左侧任意高亮句，这里会显示诊断与大师改写。' : '换一个筛选，或等待批注生成后再查看。' }}</p>
        </div>
      </aside>
    </div>

    <RepracticePanel
      v-if="client && detail && canWrite"
      ref="repractice"
      class="repractice-card"
      :client="client"
      :debate-id="detail.debate.id"
    />

    <div class="summary-status-section">
      <SummaryPanel :summary="displaySummary" :busy="busy" :can-retry="canRetry" :can-start="canStart" @retry="emit('retry-summary')" @start="emit('start-summary')" />
    </div>
  </section>
</template>

<style scoped>
.report-view { display: flex; flex-direction: column; gap: 20px; font-variant-numeric: tabular-nums; }
.report-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.report-heading { min-width: 0; flex: 1 1 420px; }
.report-heading-line, .report-actions, .verdict-topline, .score-line, .card-heading, .transcript-heading, .filter-list, .inspector-heading, .inspector-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.report-heading-line h2 { margin: 0; color: var(--df-ink); font: 700 24px/1.35 var(--df-font-serif); }
.source-badge { padding: 2px 10px; border: 1px solid var(--df-amber-200); border-radius: var(--df-radius-pill); color: var(--df-amber-800); background: var(--df-gold-light); font-size: 12px; font-weight: 600; }
.report-subtitle { margin: 3px 0 0; color: var(--df-stone-500); font-size: 14px; line-height: 1.55; overflow-wrap: anywhere; }
.report-actions { justify-content: flex-end; gap: 8px; flex: 0 0 auto; }
.report-action, .report-actions :deep([data-report-publish]), .report-actions :deep([data-report-withdraw]), .report-actions :deep([data-report-export]) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 36px;
  height: 36px;
  padding: 0 14px;
  border: 1px solid var(--df-stone-200);
  border-radius: 12px;
  color: var(--df-stone-700);
  background: var(--df-surface);
  font: 500 12px/1 var(--df-font-body);
  text-decoration: none;
  white-space: nowrap;
  transition: background-color .15s, border-color .15s, color .15s;
}
.report-action:enabled:hover { background: var(--df-stone-50); }
.report-action.action-jade, .report-actions :deep([data-report-publish]) { border-color: var(--df-teal-200); color: var(--df-jade); background: var(--df-jade-light); font-weight: 600; }
.report-actions :deep([data-report-withdraw]) { border-color: var(--df-teal-200); color: var(--df-jade); background: var(--df-jade-light); font-weight: 600; }
.report-action.action-ink, .report-actions :deep([data-report-export]) { border-color: var(--df-ink); color: var(--df-surface); background: var(--df-ink); box-shadow: var(--df-shadow-sm); }
.report-action.action-ink:hover, .report-actions :deep([data-report-export]):hover { background: var(--df-stone-800); }
.report-actions :deep(.sharing-compact) { display: contents; }

.overview-grid, .transcript-grid { display: grid; gap: 16px; }
.overview-grid { align-items: stretch; }
.overview-grid > .report-card { height: 100%; }
.report-card { min-width: 0; padding: 20px; border: 1px solid var(--df-card-border); border-radius: var(--df-card-radius); background: var(--df-card-bg); box-shadow: var(--df-card-shadow); }
.verdict-card { display: flex; flex-direction: column; gap: 13px; }
.score-zone { display: grid; gap: 12px; }
.verdict-topline { justify-content: space-between; gap: 12px; }
.card-kicker { color: var(--df-stone-500); font-size: 12px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
.elo-pill { padding: 4px 11px; border: 1px solid var(--df-teal-200); border-radius: var(--df-radius-pill); color: var(--df-jade); background: var(--df-jade-light); font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; }
.score-line { align-items: baseline; gap: 12px; }
.score-line strong { font-family: var(--df-font-serif); line-height: 1; font-variant-numeric: tabular-nums; }
.score-pro { color: var(--df-pro); font-size: 38px; letter-spacing: -.03em; }
.score-con { color: var(--df-con); font-size: 30px; }
.score-vs { color: var(--df-stone-400); font-size: 14px; }
.winner-badge { margin-left: auto; padding: 6px 12px; border-radius: var(--df-radius-lg); color: var(--df-surface); background: var(--df-pro); font-size: 12px; font-weight: 700; white-space: nowrap; }
.winner-badge.is-loss { background: var(--df-con); }
.winner-badge.is-draw { background: var(--df-stone-600); }
.score-placeholder strong { color: var(--df-stone-400); font-size: 30px; }
.score-placeholder span { color: var(--df-stone-400); font-size: 13px; }
.verdict-description { display: -webkit-box; min-height: 3.8em; margin: 0; overflow: hidden; color: var(--df-stone-600); font-size: 13px; line-height: 1.75; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
.dimension-bars { display: grid; gap: 7px; margin-top: auto; padding-top: 12px; border-top: 1px solid var(--df-stone-100); }
.dimension-row { display: grid; grid-template-columns: 78px 34px minmax(0, 1fr); align-items: center; gap: 8px; }
.dimension-label { color: var(--df-stone-500); font-size: 12px; line-height: 1.4; white-space: nowrap; }
.dimension-row strong { color: var(--df-ink); font: 700 12px/1 var(--df-font-mono); font-variant-numeric: tabular-nums; text-align: right; }
.dimension-track { position: relative; height: 6px; overflow: visible; border-radius: 999px; background: var(--df-stone-100); }
.dimension-track i { position: absolute; inset: 0 auto 0 0; border-radius: inherit; background: linear-gradient(to right, var(--df-pro), var(--df-red-400)); }
.dimension-track b { position: absolute; top: 50%; width: 8px; height: 8px; border: 2px solid var(--df-surface); border-radius: 50%; background: var(--df-con); box-shadow: 0 0 0 1px var(--df-blue-200); transform: translate(-50%, -50%); }
.card-heading { justify-content: space-between; margin-bottom: 4px; }
.card-heading h3, .transcript-heading h3, .inspector-heading h3 { display: inline-flex; align-items: center; gap: 8px; margin: 0; color: var(--df-ink); font-size: 14px; line-height: 1.45; font-weight: 700; }
.card-note, .inspector-heading > span { color: var(--df-stone-400); font-size: 12px; }
.radar-card { display: flex; flex-direction: column; }
.radar-canvas { display: flex; flex: 1 1 auto; align-items: center; justify-content: center; min-height: 0; }
.radar-canvas :deep(.neon-radar) { margin-block: auto; }

.transcript-grid { align-items: stretch; }
.transcript-card, .inspector-card { height: 100%; }
.transcript-card { display: grid; gap: 12px; }
.transcript-heading { justify-content: space-between; padding-bottom: 12px; border-bottom: 1px solid var(--df-stone-100); }
.filter-list { justify-content: flex-end; gap: 6px; }
.filter-button { display: inline-flex; align-items: center; gap: 5px; min-height: 30px; padding: 6px 11px; border: 1px solid transparent; border-radius: var(--df-radius-lg); color: var(--df-stone-600); background: var(--df-stone-100); font-size: 12px; font-weight: 500; transition: background-color .15s, color .15s, border-color .15s, opacity .15s; }
.filter-button:hover { color: var(--df-ink); background: var(--df-stone-200); }
.filter-button.is-empty:not(.active) { opacity: .62; }
.filter-button.active { color: var(--df-surface); background: var(--df-ink); }
.filter-count { padding: 1px 5px; border-radius: 999px; background: color-mix(in srgb, currentColor 12%, transparent); font: 600 10px/1.3 var(--df-font-mono); font-variant-numeric: tabular-nums; }
.transcript-list { display: grid; gap: 14px; max-height: 540px; padding: 4px 4px 0 0; overflow-y: auto; }
.transcript-list::-webkit-scrollbar { width: 6px; }
.transcript-list::-webkit-scrollbar-thumb { border-radius: 999px; background: var(--df-scroll-thumb); }
.transcript-message { min-width: 0; padding: 14px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-xl); }
.transcript-message.user { border-color: var(--df-red-200); background: color-mix(in srgb, var(--df-pro-light) 55%, transparent); }
.transcript-message.assistant { border-color: var(--df-blue-200); background: color-mix(in srgb, var(--df-con-light) 55%, transparent); }
.transcript-message.opening-transcript { border-style: dashed; }
.opening-copy { margin: 0; color: var(--df-ink); font-size: 14px; line-height: 1.8; overflow-wrap: anywhere; }
.opening-copy :deep(.safe-markdown) { margin: 0; }
.transcript-message header { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--df-stone-400); font-size: 12px; }
.transcript-message header div { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.transcript-message.user header strong { color: var(--df-pro); }
.transcript-message.assistant header strong { color: var(--df-con); }
.revision-button { display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border: 1px solid var(--df-red-200); border-radius: var(--df-radius-lg); color: var(--df-pro); background: var(--df-surface); font-size: 12px; font-weight: 600; }
.transcript-message p { margin: 8px 0 0; color: var(--df-ink); font-size: 14px; line-height: 1.8; overflow-wrap: anywhere; }
.empty-state, .transcript-status { padding: 24px 12px; margin: 0; color: var(--df-stone-400); font-size: 13px; text-align: center; }
.transcript-status { padding: 10px 12px; border: 1px solid var(--df-blue-200); border-radius: var(--df-radius-xl); background: var(--df-con-light); text-align: left; }
.transcript-status.error { border-color: var(--df-red-200); color: var(--df-red-700); background: var(--df-pro-light); }
.transcript-status button { margin-left: 6px; border: 0; color: inherit; background: transparent; font-weight: 600; text-decoration: underline; }

.inspector-card { display: flex; flex-direction: column; align-self: stretch; }
.inspector-heading { justify-content: space-between; gap: 8px 10px; }
.inspector-heading h3 .arena-icon { color: var(--df-gold); }
.inspector-nav { display: inline-flex; align-items: center; gap: 4px; padding: 2px; border: 1px solid var(--df-stone-200); border-radius: 10px; background: var(--df-inset-bg); }
.inspector-nav-btn { display: inline-flex; align-items: center; gap: 2px; min-height: 26px; padding: 3px 8px; border: 0; border-radius: 8px; color: var(--df-stone-700); background: transparent; font: 600 12px/1 var(--df-font-body); white-space: nowrap; transition: background-color .15s, color .15s; }
.inspector-nav-btn:hover:not(:disabled) { color: var(--df-ink); background: var(--df-surface); box-shadow: var(--df-shadow-sm); }
.inspector-nav-btn:disabled { opacity: .4; cursor: not-allowed; }
.inspector-counter { min-width: 40px; padding: 0 4px; color: var(--df-stone-500); font: 700 11px/1 var(--df-font-mono); font-variant-numeric: tabular-nums; text-align: center; white-space: nowrap; }
.inspector-strip { position: relative; display: flex; align-items: center; gap: 6px; margin-top: 12px; padding: 4px 2px 8px; overflow-x: auto; border-bottom: 1px solid var(--df-stone-100); scrollbar-width: thin; }
.inspector-strip::-webkit-scrollbar { height: 4px; }
.inspector-strip::-webkit-scrollbar-thumb { border-radius: 999px; background: var(--df-scroll-thumb); }
.inspector-chip { display: inline-flex; flex: none; align-items: center; gap: 5px; min-height: 28px; padding: 4px 10px; border: 1px solid var(--df-stone-200); border-radius: 999px; color: var(--df-stone-500); background: var(--df-inset-bg); font: 500 11.5px/1 var(--df-font-body); white-space: nowrap; transition: border-color .15s, background-color .15s, color .15s, box-shadow .15s, transform .15s; }
.inspector-chip:hover:not(.is-active) { color: var(--df-ink); border-color: var(--df-stone-300); background: var(--df-surface); }
.inspector-chip .chip-dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--df-jade); }
.inspector-chip.tone-fallacy .chip-dot { background: var(--df-pro); }
.inspector-chip.tone-evidence .chip-dot { background: var(--df-gold); }
.inspector-chip.tone-weakness .chip-dot { background: var(--df-violet-600); }
.inspector-chip.tone-threat .chip-dot { background: var(--df-con); }
.inspector-chip .chip-round { color: var(--df-stone-400); font: 700 10.5px/1 var(--df-font-mono); font-variant-numeric: tabular-nums; }
.inspector-chip.is-active { border-color: var(--df-jade); color: #ffffff; background: var(--df-jade); font-weight: 700; box-shadow: 0 0 0 2px color-mix(in srgb, var(--df-jade) 32%, transparent); }
.inspector-chip.is-active.tone-fallacy { border-color: var(--df-pro); background: var(--df-pro); box-shadow: 0 0 0 2px color-mix(in srgb, var(--df-pro) 32%, transparent); }
.inspector-chip.is-active.tone-evidence { border-color: var(--df-gold); background: var(--df-gold); box-shadow: 0 0 0 2px color-mix(in srgb, var(--df-gold) 34%, transparent); }
.inspector-chip.is-active.tone-weakness { border-color: var(--df-violet-600); background: var(--df-violet-600); box-shadow: 0 0 0 2px color-mix(in srgb, var(--df-violet-600) 32%, transparent); }
.inspector-chip.is-active.tone-threat { border-color: var(--df-con); background: var(--df-con); box-shadow: 0 0 0 2px color-mix(in srgb, var(--df-con) 32%, transparent); }
.inspector-chip.is-active .chip-dot { background: currentColor; }
.inspector-chip.is-active .chip-round { color: inherit; opacity: .9; }
.inspector-placeholder { display: grid; flex: 1 1 auto; align-content: center; justify-items: center; gap: 8px; margin-top: 14px; padding: 28px 14px; border: 1px dashed var(--df-stone-200); border-radius: var(--df-radius-xl); color: var(--df-stone-400); text-align: center; }
.inspector-placeholder .arena-icon { color: var(--df-stone-300); }
.inspector-placeholder strong { color: var(--df-stone-700); font-size: 13px; }
.inspector-placeholder p { margin: 0; font-size: 12px; line-height: 1.7; }
.inspector-detail { display: grid; flex: 1 1 auto; align-content: start; gap: 12px; margin-top: 14px; padding-right: 2px; overflow-y: auto; scrollbar-gutter: stable; }
.inspector-detail::-webkit-scrollbar { width: 6px; }
.inspector-detail::-webkit-scrollbar-thumb { border-radius: 999px; background: var(--df-scroll-thumb); }
.inspector-meta { justify-content: space-between; color: var(--df-stone-400); font-size: 12px; }
.inspector-label { padding: 4px 10px; border: 1px solid var(--df-teal-200); border-radius: var(--df-radius-pill); color: var(--df-jade); background: var(--df-jade-light); font-size: 12px; font-weight: 600; }
.badge-fallacy { border-color: var(--df-red-200); color: var(--df-pro); background: var(--df-pro-light); }
.badge-evidence { border-color: var(--df-amber-200); color: var(--df-amber-900); background: var(--df-gold-light); }
.badge-weakness { border-color: var(--df-violet-200); color: var(--df-violet-700); background: var(--df-violet-50); }
.badge-threat { border-color: var(--df-blue-200); color: var(--df-con); background: var(--df-con-light); }
.inspect-block { display: grid; gap: 8px; padding: 12px 13px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); }
.block-kicker { display: inline-flex; align-items: center; gap: 5px; color: var(--df-stone-500); font-size: 11px; font-weight: 700; letter-spacing: .06em; }
.quote-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.quote-box blockquote { margin: 0; color: var(--df-ink); font-size: 13px; font-style: italic; line-height: 1.75; overflow-wrap: anywhere; }
.quote-box blockquote button { display: block; width: 100%; padding: 7px 10px; border: 1px solid transparent; border-radius: 8px; color: inherit; background: transparent; font: inherit; font-style: inherit; text-align: left; cursor: pointer; transition: border-color .15s, background-color .15s; }
.quote-box button:hover, .quote-box button:focus-visible { border-color: var(--df-blue-200); outline: 0; background: var(--df-con-light); }
.quote-locate-link { flex: none; padding: 2px 8px; border: 1px solid var(--df-blue-200); border-radius: 999px; color: var(--df-con); background: var(--df-surface); font: 700 11px/1.5 var(--df-font-body); white-space: nowrap; cursor: pointer; transition: background-color .15s; }
.quote-locate-link:hover { background: var(--df-con-light); }
.quote-locate-link:focus-visible { outline: 2px solid var(--df-con); outline-offset: 2px; }
.diagnosis p, .diagnosis :deep(.safe-markdown) { margin: 0; color: var(--df-stone-600); font-size: 13px; line-height: 1.75; }
.inspector-suggestion { border-color: var(--df-teal-200); color: var(--df-jade); background: var(--df-jade-light); }
.inspector-suggestion .block-kicker { color: var(--df-jade); }
.inspector-suggestion :deep(.safe-markdown) { margin: 0; color: inherit; font-size: 13px; line-height: 1.75; }
.repractice-card { width: 100%; }
.summary-status-section { margin-top: -4px; }
.summary-status-section :deep(.summary-panel) { margin-top: 0; padding: 20px; border-radius: var(--df-card-radius); }
:deep([data-located-mark]) { animation: report-located-mark 0.9s ease-in-out 2; border-radius: 4px; }
@keyframes report-located-mark {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}

@media (min-width: 1024px) {
  .overview-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .transcript-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (max-width: 767px) {
  .report-header { flex-direction: column; }
  .report-actions { width: 100%; justify-content: flex-start; }
  .report-action, .report-actions :deep([data-report-publish]), .report-actions :deep([data-report-withdraw]), .report-actions :deep([data-report-export]) { flex: 1 1 100%; }
  .score-pro { font-size: 34px; }
  .score-con { font-size: 27px; }
}
@media (prefers-reduced-motion: reduce) {
  :deep([data-located-mark]) { animation: none; }
}

/* 暗夜模式：筛选激活态改为炭墨，避免整块近白底反光。 */
:global(:root[data-theme='dark']) .filter-button.active {
  border-color: #5a534d;
  color: var(--df-ink);
  background: #2c2925;
}
:global(:root[data-theme='dark']) .inspector-nav-btn:hover:not(:disabled) {
  background: #2c2925;
}
:global(:root[data-theme='dark']) .inspector-chip.is-active {
  color: #18181b;
}
</style>
