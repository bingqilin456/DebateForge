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
import type { ApiClient } from '../api/client'
import type { Verdict } from '../api/jury'
import ArenaIcon from '../components/debate/ArenaIcon.vue'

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
const hasTranscript = computed(() => transcript.value.length > 0 || (props.detail?.turns.length ?? 0) > 0)
const selectedAnnotation = ref<ReportAnnotation | null>(null)
const locatedAnnotationId = ref<string | null>(null)
const messageElements = new Map<string, HTMLElement>()
type ReportFilter = 'all' | ReportAnnotation['category']
const activeFilter = ref<ReportFilter>('all')
const filteredTranscript = computed(() => transcript.value.map(message => ({
  ...message,
  annotations: props.annotations?.[message.id] ?? [],
})))
const dimensions = ['逻辑严密性', '论据充分度', '临场反击力', '价值升华', '表达感染力']
const outcomes = { win: '我方胜出', loss: 'AI 胜出', draw: '平局' }
const score = computed(() => activeVerdict.value?.score)
const radar = computed(() => dimensions.map((title, index) => ({ title, score: score.value?.user[index] ?? 0 })))
const radarOpponent = computed(() => score.value?.assistant ?? [0, 0, 0, 0, 0])
const canWrite = computed(() => props.detail?.debate.status === 'completed' && !isPreview.value && Boolean(props.client))
const kpis = computed(() => {
  const notes = filteredTranscript.value.flatMap(message => message.annotations.map(annotation => ({ annotation, content: message.content })))
  const aligned = notes.filter(({ annotation: { start_cp, end_cp, quote }, content }) => {
    const points = [...content]
    return start_cp !== null && end_cp !== null && start_cp >= 0 && end_cp <= points.length
      && end_cp > start_cp && points.slice(start_cp, end_cp).join('') === quote
  })
  return {
    strengths: notes.filter(({ annotation }) => annotation.category === 'strength').length,
    issues: notes.filter(({ annotation }) => annotation.category === 'fallacy').length,
    alignment: notes.length ? Math.round(aligned.length * 100 / notes.length) + '%' : '—',
  }
})
const visibleAnnotations = computed(() => filteredTranscript.value
  .flatMap(message => message.annotations)
  .filter(annotation => activeFilter.value === 'all' || annotation.category === activeFilter.value))
const eloText = computed(() => {
  const delta = activeVerdict.value?.elo_delta
  if (typeof delta === 'number') return `${delta > 0 ? '+' : ''}${delta} ELO`
  return score.value ? 'ELO 待结算' : 'ELO 待裁决'
})
const verdictNarrative = computed(() => {
  const completedSeats = activeVerdict.value?.seats
    .filter(seat => seat.status === 'completed' && seat.reason?.trim())
    .map(seat => seat.reason!.trim()) ?? []
  if (completedSeats.length) return completedSeats.slice(0, 2).join(' ')
  if (summary.value.status === 'completed') {
    const content = summary.value.content
    const parts: string[] = []
    if (content.strengths[0]) parts.push(`亮点：${content.strengths[0].point}，${content.strengths[0].reason}`)
    if (content.issues[0]) parts.push(`需要留意：${content.issues[0].point}，${content.issues[0].reason}`)
    if (content.suggestions[0]) parts.push(`下一次：${content.suggestions[0].action}，${content.suggestions[0].example}`)
    if (parts.length) return parts.join(' ')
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

function selectAnnotation(annotation: ReportAnnotation) {
  selectedAnnotation.value = annotation
  locatedAnnotationId.value = null
}

function selectFilter(filter: ReportFilter) {
  activeFilter.value = filter
  const available = visibleAnnotations.value
  if (selectedAnnotation.value && !available.some(annotation => annotation.id === selectedAnnotation.value?.id)) {
    selectedAnnotation.value = available[0] ?? null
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

function registerMessage(messageId: string, element: Element | null) {
  if (element) messageElements.set(messageId, element as HTMLElement)
  else messageElements.delete(messageId)
}

async function locateSelectedAnnotation() {
  const annotation = selectedAnnotation.value
  if (!annotation?.message_id) return
  await nextTick()
  const message = messageElements.get(annotation.message_id)
  if (!message) return
  message.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  message.querySelector<HTMLElement>(`[data-annotation-id="${annotation.id}"]`)?.focus({ preventScroll: true })
  locatedAnnotationId.value = annotation.id
  window.setTimeout(() => {
    if (locatedAnnotationId.value === annotation.id) locatedAnnotationId.value = null
  }, 800)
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
        <div>
          <div class="score-zone" :data-report-score="score ? '' : undefined">
            <div class="verdict-topline">
              <span class="card-kicker">AI 裁判团综合裁决</span>
              <span v-if="score" class="elo-pill">{{ eloText }}</span>
            </div>
            <div v-if="score" class="score-line">
              <strong class="score-pro">{{ score.user_total }}</strong>
              <span class="score-vs">vs</span>
              <strong class="score-con">{{ score.assistant_total }}</strong>
              <span class="winner-badge">{{ outcomes[score.outcome] }}</span>
            </div>
            <div v-else class="score-line score-placeholder"><strong>待裁决</strong><span>AI 裁判团尚未完成评分</span></div>
          </div>
          <p id="verdict-heading" class="verdict-description">{{ verdictNarrative }}</p>
        </div>
        <div class="kpi-grid">
          <div class="kpi kpi-jade"><strong>{{ annotationLoading || annotationError ? '—' : kpis.strengths }}</strong><span>有效交锋亮点</span></div>
          <div class="kpi kpi-pro"><strong>{{ annotationLoading || annotationError ? '—' : kpis.issues }}</strong><span>检出逻辑隐患</span></div>
          <div class="kpi kpi-gold"><strong>{{ annotationLoading || annotationError ? '—' : kpis.alignment }}</strong><span>原文跨度对齐</span></div>
        </div>
      </section>

      <section class="report-card radar-card" aria-labelledby="radar-heading">
        <div class="card-heading">
          <h3 id="radar-heading">五维思辨能力雷达图</h3>
          <span class="card-note">我方表现 vs AI 对手</span>
        </div>
        <NeonRadarChart :dimensions="radar" :opponent-scores="radarOpponent" :min="0" :empty="!score" />
      </section>
    </div>

    <JuryPanel
      v-if="client && detail && canWrite"
      class="report-card"
      :client="client"
      :debate-id="detail.debate.id"
      :practice="detail.debate.practice"
      compact
      @verdict="emit('verdict', $event)"
    />
    <JuryPanel
      v-else-if="isPreview && activeVerdict"
      class="report-card"
      compact
      read-only
      :preview-verdict="activeVerdict"
    />

    <div class="transcript-grid">
      <section class="report-card transcript-card" aria-labelledby="transcript-heading">
        <div class="transcript-heading">
          <h3 id="transcript-heading"><ArenaIcon name="scan-text" :size="16" />四轮全文行内批注复盘</h3>
          <div class="filter-list" aria-label="批注筛选">
            <button
              v-for="filter in ([['all', '全部'], ['strength', '我方亮点'], ['fallacy', '我方漏洞'], ['evidence', '论据补强'], ['ai_weakness', '敌方破绽'], ['ai_threat', '敌方杀招']] as const)"
              :key="filter[0]"
              type="button"
              :class="['filter-button', { active: activeFilter === filter[0] }]"
              :data-report-filter="filter[0]"
              @click="selectFilter(filter[0])"
            >{{ filter[1] }}</button>
          </div>
        </div>
        <div v-if="annotationError" class="transcript-status error" role="alert">
          {{ annotationNotice }} <button type="button" @click="emit('retry-annotations')">重试批注</button>
        </div>
        <p v-else-if="annotationLoading || annotationNotice" class="transcript-status" role="status">{{ annotationLoading ? '正在读取批注…' : annotationNotice }}</p>
        <div id="reportTranscriptList" class="transcript-list" data-report-transcript>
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
              <p><ReportAnnotationText :content="message.content" :items="activeFilter === 'all' ? message.annotations : message.annotations.filter(annotation => annotation.category === activeFilter)" @select="selectAnnotation" /></p>
            </article>
          </template>
          <p v-else class="empty-state" role="status">{{ detail ? '当前会话还没有可供复盘的正式发言。' : '读取会话后显示正式发言。' }}</p>
          <template v-for="turn in detail?.turns" :key="turn.id">
            <p v-if="turn.status === 'generating'" class="transcript-status" role="status">第 {{ turn.round_no }} 轮仍在生成，暂不纳入正式复盘。</p>
            <p v-else-if="turn.status === 'failed'" class="transcript-status error" role="alert">第 {{ turn.round_no }} 轮生成失败（{{ turn.error_code }}），已保存的发言仍可查看。</p>
          </template>
        </div>
        <RepracticePanel v-if="client && detail && canWrite" ref="repractice" :client="client" :debate-id="detail.debate.id" />
      </section>

      <aside class="report-card inspector-card" aria-labelledby="inspector-heading" data-report-inspector>
        <div class="inspector-heading">
          <h3 id="inspector-heading"><ArenaIcon name="microscope" :size="16" />逐句诊断与大师改写</h3>
          <span>点击左侧高亮句查看</span>
        </div>
        <div v-if="selectedAnnotation" class="inspector-detail" role="status">
          <div class="inspector-meta">
            <span :class="['inspector-label', annotationBadgeClass(selectedAnnotation.category)]">[{{ selectedAnnotation.label }}]</span>
            <span>当前选中原文</span>
          </div>
          <div class="quote-box">
            <div>精准定位原文片段</div>
            <blockquote>
              <button v-if="selectedAnnotation.message_id" type="button" data-inspector-locate @click="locateSelectedAnnotation">“{{ selectedAnnotation.quote }}”</button>
              <template v-else>“{{ selectedAnnotation.quote }}”</template>
            </blockquote>
          </div>
          <div class="diagnosis"><h4>逻辑与策略诊断</h4><p>{{ selectedAnnotation.reason }}</p></div>
          <div class="inspector-suggestion"><strong><ArenaIcon name="wand-2" :size="14" />进阶改写示范</strong><p>{{ selectedAnnotation.improvement }}</p></div>
        </div>
        <div v-else class="inspector-placeholder" role="status">
          <ArenaIcon name="microscope" :size="24" />
          <strong>{{ annotationLoading ? '正在读取批注…' : annotationError ? '重试后可查看批注' : visibleAnnotations.length ? '等待一条可分析的原文' : '当前筛选下暂无批注' }}</strong>
          <p>{{ annotationError ? '批注加载失败，重试后会恢复逐句诊断。' : visibleAnnotations.length ? '点击左侧任意高亮句，这里会显示诊断与大师改写。' : '换一个筛选，或等待批注生成后再查看。' }}</p>
        </div>
      </aside>
    </div>

    <div class="summary-status-section">
      <SummaryPanel :summary="summary" :busy="busy" :can-retry="canRetry" :can-start="canStart" @retry="emit('retry-summary')" @start="emit('start-summary')" />
    </div>
  </section>
</template>

<style scoped>
.report-view { display: flex; flex-direction: column; gap: 20px; }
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
.report-card { min-width: 0; padding: 20px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-2xl); background: var(--df-surface); box-shadow: var(--df-shadow-sm); }
.verdict-card { display: flex; flex-direction: column; justify-content: space-between; gap: 16px; }
.score-zone { display: grid; gap: 12px; }
.verdict-topline { justify-content: space-between; gap: 12px; }
.card-kicker { color: var(--df-stone-500); font-size: 12px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
.elo-pill { padding: 4px 11px; border: 1px solid var(--df-teal-200); border-radius: var(--df-radius-pill); color: var(--df-jade); background: var(--df-jade-light); font-size: 12px; font-weight: 700; }
.score-line { align-items: baseline; gap: 12px; }
.score-line strong { font-family: var(--df-font-serif); line-height: 1; }
.score-pro { color: var(--df-pro); font-size: 38px; letter-spacing: -.03em; }
.score-con { color: var(--df-con); font-size: 30px; }
.score-vs { color: var(--df-stone-400); font-size: 14px; }
.winner-badge { margin-left: auto; padding: 6px 12px; border-radius: var(--df-radius-lg); color: var(--df-surface); background: var(--df-pro); font-size: 12px; font-weight: 700; white-space: nowrap; }
.score-placeholder strong { color: var(--df-stone-400); font-size: 30px; }
.score-placeholder span { color: var(--df-stone-400); font-size: 13px; }
.verdict-description { margin: 14px 0 0; color: var(--df-stone-600); font-size: 14px; line-height: 1.7; overflow-wrap: anywhere; }
.kpi-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; padding-top: 12px; border-top: 1px solid var(--df-stone-100); }
.kpi { padding: 10px 8px; border-radius: var(--df-radius-xl); text-align: center; }
.kpi strong, .kpi span { display: block; }
.kpi strong { font-size: 18px; }
.kpi span { margin-top: 3px; color: var(--df-stone-600); font-size: 11px; }
.kpi-jade { background: rgb(240 253 250 / .7); color: var(--df-jade); }
.kpi-pro { background: rgb(253 242 240 / .7); color: var(--df-pro); }
.kpi-gold { background: rgb(254 249 236 / .8); color: var(--df-gold); }
.card-heading { justify-content: space-between; margin-bottom: 4px; }
.card-heading h3, .transcript-heading h3, .inspector-heading h3 { display: inline-flex; align-items: center; gap: 8px; margin: 0; color: var(--df-ink); font-size: 14px; line-height: 1.45; font-weight: 700; }
.card-note, .inspector-heading > span { color: var(--df-stone-400); font-size: 12px; }
.radar-card { display: flex; flex-direction: column; }

.transcript-grid { align-items: start; }
.transcript-card { display: grid; gap: 12px; }
.transcript-heading { justify-content: space-between; padding-bottom: 12px; border-bottom: 1px solid var(--df-stone-100); }
.filter-list { justify-content: flex-end; gap: 6px; }
.filter-button { padding: 6px 10px; border: 0; border-radius: var(--df-radius-lg); color: var(--df-stone-600); background: var(--df-stone-100); font-size: 12px; font-weight: 500; }
.filter-button.active { color: var(--df-surface); background: var(--df-ink); }
.transcript-list { display: grid; gap: 14px; max-height: 540px; padding: 4px 4px 0 0; overflow-y: auto; }
.transcript-list::-webkit-scrollbar { width: 6px; }
.transcript-list::-webkit-scrollbar-thumb { border-radius: 999px; background: var(--df-scroll-thumb); }
.transcript-message { min-width: 0; padding: 14px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-xl); }
.transcript-message.user { border-color: rgb(254 202 202 / .7); background: rgb(253 242 240 / .3); }
.transcript-message.assistant { border-color: rgb(191 219 254 / .7); background: rgb(239 246 255 / .3); }
.transcript-message header { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--df-stone-400); font-size: 12px; }
.transcript-message header div { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.transcript-message.user header strong { color: var(--df-pro); }
.transcript-message.assistant header strong { color: var(--df-con); }
.revision-button { display: inline-flex; align-items: center; gap: 4px; padding: 5px 9px; border: 1px solid var(--df-red-200); border-radius: var(--df-radius-md); color: var(--df-pro); background: var(--df-surface); font-size: 11px; font-weight: 600; }
.transcript-message p { margin: 8px 0 0; color: var(--df-ink); font-size: 14px; line-height: 1.8; overflow-wrap: anywhere; }
.transcript-message.is-located { border-color: var(--df-amber-400); box-shadow: 0 0 0 2px rgb(245 158 11 / .14); }
.empty-state, .transcript-status { padding: 24px 12px; margin: 0; color: var(--df-stone-400); font-size: 13px; text-align: center; }
.transcript-status { padding: 10px 12px; border: 1px solid var(--df-blue-200); border-radius: var(--df-radius-xl); background: var(--df-con-light); text-align: left; }
.transcript-status.error { border-color: var(--df-red-200); color: var(--df-red-700); background: var(--df-pro-light); }
.transcript-status button { margin-left: 6px; border: 0; color: inherit; background: transparent; font-weight: 600; text-decoration: underline; }

.inspector-card { align-self: start; }
.inspector-heading { justify-content: space-between; }
.inspector-heading h3 .arena-icon { color: var(--df-gold); }
.inspector-placeholder { display: grid; justify-items: center; gap: 8px; margin-top: 14px; padding: 28px 14px; border: 1px dashed var(--df-stone-200); border-radius: var(--df-radius-xl); color: var(--df-stone-400); text-align: center; }
.inspector-placeholder .arena-icon { color: var(--df-stone-300); }
.inspector-placeholder strong { color: var(--df-stone-700); font-size: 13px; }
.inspector-placeholder p { margin: 0; font-size: 12px; line-height: 1.7; }
.inspector-detail { display: grid; gap: 14px; margin-top: 14px; }
.inspector-meta { justify-content: space-between; color: var(--df-stone-400); font-size: 12px; }
.inspector-label { padding: 4px 10px; border: 1px solid var(--df-teal-200); border-radius: var(--df-radius-pill); color: var(--df-jade); background: var(--df-jade-light); font-size: 12px; font-weight: 600; }
.badge-fallacy { border-color: var(--df-red-200); color: var(--df-pro); background: var(--df-pro-light); }
.badge-evidence { border-color: var(--df-amber-200); color: var(--df-amber-900); background: var(--df-gold-light); }
.badge-weakness { border-color: var(--df-violet-200); color: var(--df-violet-700); background: var(--df-violet-50); }
.badge-threat { border-color: var(--df-blue-200); color: var(--df-con); background: var(--df-con-light); }
.quote-box { padding: 12px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-xl); background: var(--df-paper); }
.quote-box > div { color: var(--df-stone-500); font-size: 11px; font-weight: 600; }
.quote-box blockquote { margin: 6px 0 0; color: var(--df-ink); font-size: 13px; font-style: italic; line-height: 1.7; }
.quote-box button { display: block; width: 100%; padding: 0; border: 0; color: inherit; background: transparent; font: inherit; font-style: inherit; text-align: left; cursor: pointer; }
.quote-box button:focus-visible { outline: 2px solid var(--df-con); outline-offset: 3px; }
.diagnosis h4 { margin: 0 0 6px; color: var(--df-ink); font-size: 13px; }
.diagnosis p { margin: 0; color: var(--df-stone-600); font-size: 12px; line-height: 1.7; }
.inspector-suggestion { padding: 12px; border: 1px solid var(--df-teal-200); border-radius: var(--df-radius-xl); color: var(--df-jade); background: var(--df-jade-light); }
.inspector-suggestion strong { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; }
.inspector-suggestion p { margin: 6px 0 0; color: inherit; font-size: 12px; line-height: 1.7; }
.summary-status-section { margin-top: -4px; }
.summary-status-section :deep(.summary-panel) { margin-top: 0; padding: 18px; border-radius: var(--df-radius-2xl); }

@media (min-width: 1024px) {
  .overview-grid { grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); }
  .transcript-grid { grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); }
  .inspector-card { position: sticky; top: var(--df-inspector-top); }
}

@media (max-width: 767px) {
  .report-header { flex-direction: column; }
  .report-actions { width: 100%; justify-content: flex-start; }
  .report-action, .report-actions :deep([data-report-publish]), .report-actions :deep([data-report-withdraw]), .report-actions :deep([data-report-export]) { flex: 1 1 100%; }
  .kpi-grid { grid-template-columns: 1fr; }
  .score-pro { font-size: 34px; }
  .score-con { font-size: 27px; }
}
</style>
