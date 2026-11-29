<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref } from 'vue'
import { AI_STYLE_LABELS } from '../debate/styles'
import type { DebateDetail, SummaryStatus } from '../types/api'
import SummaryPanel from '../components/debate/SummaryPanel.vue'
import ReportAnnotationText, { type ReportAnnotation } from '../components/debate/ReportAnnotationText.vue'
import ArenaIcon from '../components/debate/ArenaIcon.vue'

export interface ReportViewProps {
  detail?: DebateDetail | null
  summary?: SummaryStatus
  annotations?: Record<string, ReportAnnotation[]>
  source?: 'current' | 'showcase'
  busy?: boolean
  canRetry?: boolean
  canStart?: boolean
}

const props = withDefaults(defineProps<ReportViewProps>(), {
  detail: null,
  annotations: () => ({}),
  source: 'current',
  busy: false,
  canRetry: false,
  canStart: false,
})

const emit = defineEmits<{
  'retry-summary': []
  'start-summary': []
}>()

const summary = computed<SummaryStatus>(() => props.summary ?? props.detail?.summary_status ?? {
  status: 'not_started',
  attempt_version: null,
})
const topicTitle = computed(() => props.detail?.debate.topic.title ?? '当前会话')
const sourceLabel = computed(() => props.source === 'showcase' ? '完整示例复盘' : '当前实战场次复盘')
const opponentLabel = computed(() => {
  const debate = props.detail?.debate
  return debate ? `AI · ${AI_STYLE_LABELS[debate.ai_style]}` : 'AI 对手'
})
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
const statusText = computed(() => {
  if (!props.detail) return '等待会话详情'
  if (props.detail.debate.status === 'completed') return '本场已完成'
  return '会话尚未完成'
})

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
  const available = filteredTranscript.value
    .flatMap(message => message.annotations)
    .filter(annotation => filter === 'all' || annotation.category === filter)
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

onUnmounted(() => {
  messageElements.clear()
})
</script>

<template>
  <section class="report-view" aria-label="赛后深度复盘报告" data-view="report" :aria-busy="busy">
    <header class="report-header">
      <div class="report-heading">
        <div class="report-heading-line">
          <h2>赛后深度复盘报告</h2>
          <span class="source-badge" data-report-source>{{ sourceLabel }}</span>
        </div>
        <p class="report-subtitle" data-report-motion>辩题：{{ topicTitle }} · {{ opponentLabel }}</p>
      </div>
      <div class="report-actions">
        <button type="button" class="report-action action-neutral" data-report-toggle-source disabled title="报告来源切换待接入"><ArenaIcon name="shuffle" :size="14" />切换：当前对局 / 完整示例</button>
        <button type="button" class="report-action action-jade" data-report-publish disabled title="报告发布待接入"><ArenaIcon name="globe" :size="14" />公开复盘到热门榜（待接入）</button>
        <button type="button" class="report-action action-ink" data-report-export disabled title="报告导出待接入"><ArenaIcon name="download" :size="14" />导出复盘报告 (.md)</button>
      </div>
    </header>
    <div class="report-meta" role="status">
      <span><ArenaIcon name="file-bar-chart-2" :size="14" />{{ statusText }}</span>
      <span v-if="detail">会话 {{ detail.debate.id }}</span>
      <span v-if="detail">{{ detail.debate.mode === 'training_v2' ? '完整训练赛' : detail.debate.total_rounds + ' 轮练习' }}</span>
    </div>
    <div class="overview-grid">
      <section class="report-card verdict-card" aria-labelledby="verdict-heading">
        <div class="verdict-topline"><span class="card-kicker">AI 裁判团综合裁决</span><span class="status-badge">评分待接入</span></div>
        <div class="score-line" data-report-score-placeholder><strong class="score-pro">—</strong><span>vs</span><strong class="score-con">—</strong><span class="verdict-tag">结果待接入</span></div>
        <p id="verdict-heading" class="verdict-description">本页保留正式总结的生成状态和会话实录。评分、ELO 变化及裁判结论当前没有生产数据源。</p>
        <div class="kpi-grid"><div class="kpi kpi-jade"><strong>待接入</strong><span>有效交锋亮点</span></div><div class="kpi kpi-pro"><strong>待接入</strong><span>检出逻辑隐患</span></div><div class="kpi kpi-gold"><strong>待接入</strong><span>原文跨度对齐</span></div></div>
      </section>
      <section class="report-card radar-card" aria-labelledby="radar-heading">
        <div class="card-heading"><h3 id="radar-heading">五维思辨能力雷达图</h3><span class="card-note">我方表现 vs AI 对手</span></div>
        <div class="radar-placeholder" data-report-radar-placeholder role="status"><span class="radar-shape" aria-hidden="true"></span><strong>雷达评分待接入</strong><span>当前接口未提供五维分数</span></div>
      </section>
    </div>
    <section class="report-card judge-panel" aria-labelledby="judge-heading" data-report-judge>
      <div class="judge-heading">
        <div><h3 id="judge-heading"><ArenaIcon name="scale" :size="16" />AI 裁判团分票与多视角评议 <span class="vote-badge">评议待接入</span></h3><p>支持单 Key 三视角评委。当前没有裁判接口，保留 Neon 评委池与席位结构。</p></div>
        <div class="judge-actions"><button type="button" class="small-action action-gold" disabled title="自定义裁判待接入"><ArenaIcon name="plus-circle" :size="14" />自定义 AI 裁判风格</button><button type="button" class="small-action action-pro" disabled title="真实裁判待接入"><ArenaIcon name="gavel" :size="14" />调用真实 AI 裁判团裁决</button></div>
      </div>
      <div class="judge-pool"><div class="pool-label"><strong>选择上场评委（最多选 3 位）</strong><span>已选 0 / 3</span></div><div class="pool-chips"><button type="button" disabled>＋ 本地演示裁判（待接入）</button><button type="button" disabled>＋ 逻辑审阅席（待接入）</button><button type="button" disabled>＋ 反方视角席（待接入）</button></div></div>
      <div class="judge-grid"><article v-for="seat in ['评委席位一', '评委席位二', '评委席位三']" :key="seat" class="judge-seat"><div class="seat-topline"><strong>{{ seat }}</strong><span>裁决待接入</span></div><label>裁决模型 <select disabled><option>当前接口未接入</option></select></label><div class="seat-score">评委打分：待接入</div><p>接入裁判接口后，这里显示独立视角的评分与评议。</p></article></div>
    </section>
    <div class="transcript-grid">
      <section class="report-card transcript-card" aria-labelledby="transcript-heading">
        <div class="transcript-heading">
          <h3 id="transcript-heading"><ArenaIcon name="scan-text" :size="16" />四轮全文行内批注复盘</h3>
          <div class="filter-list" aria-label="批注筛选"><button v-for="filter in ([['all', '全部'], ['strength', '我方亮点'], ['fallacy', '我方漏洞'], ['evidence', '论据补强'], ['ai_weakness', '敌方破绽'], ['ai_threat', '敌方杀招']] as const)" :key="filter[0]" type="button" :class="['filter-button', { active: activeFilter === filter[0] }]" :data-report-filter="filter[0]" @click="selectFilter(filter[0])">{{ filter[1] }}</button></div>
        </div>
        <div id="reportTranscriptList" class="transcript-list" data-report-transcript>
          <template v-if="hasTranscript">
            <article
              v-for="message in filteredTranscript"
              :key="message.id"
              :ref="element => registerMessage(message.id, element as Element | null)"
              :class="['transcript-message', message.role, { 'is-located': message.annotations.some(annotation => annotation.id === locatedAnnotationId) }]"
              :data-round-no="message.roundNo"
              :data-report-message-id="message.id"
            >
              <header><div><strong>{{ message.role === 'user' ? '你的发言' : 'AI 回复' }}</strong><span>第 {{ message.roundNo }} 轮 · {{ roundTitle(message.roundNo) }}</span></div><button v-if="message.role === 'user'" type="button" class="revision-button" disabled title="修订重评待接入"><ArenaIcon name="pencil" :size="12" />修订并重评</button></header>
              <p><ReportAnnotationText :content="message.content" :items="activeFilter === 'all' ? message.annotations : message.annotations.filter(annotation => annotation.category === activeFilter)" @select="selectAnnotation" /></p>
            </article>
          </template>
          <p v-else class="empty-state" role="status">{{ detail ? '当前会话还没有可供复盘的正式发言。' : '读取会话后显示正式发言。' }}</p>
          <template v-for="turn in detail?.turns" :key="turn.id"><p v-if="turn.status === 'generating'" class="transcript-status" role="status">第 {{ turn.round_no }} 轮仍在生成，暂不纳入正式复盘。</p><p v-else-if="turn.status === 'failed'" class="transcript-status error" role="alert">第 {{ turn.round_no }} 轮生成失败（{{ turn.error_code }}），已保存的发言仍可查看。</p></template>
        </div>
      </section>
      <aside class="report-card inspector-card" aria-labelledby="inspector-heading" data-report-inspector>
        <div class="inspector-heading"><h3 id="inspector-heading"><ArenaIcon name="microscope" :size="16" />逐句诊断与大师改写</h3><span>点击左侧高亮句查看</span></div>
        <div v-if="selectedAnnotation" class="inspector-detail" role="status">
          <div class="inspector-meta"><span :class="['inspector-label', annotationBadgeClass(selectedAnnotation.category)]">[{{ selectedAnnotation.label }}]</span><span>当前选中原文</span></div>
          <div class="quote-box"><div>精准定位原文片段</div><blockquote><button v-if="selectedAnnotation.message_id" type="button" data-inspector-locate @click="locateSelectedAnnotation">“{{ selectedAnnotation.quote }}”</button><template v-else>“{{ selectedAnnotation.quote }}”</template></blockquote></div>
          <div class="diagnosis"><h4>逻辑与策略诊断</h4><p>{{ selectedAnnotation.reason }}</p></div>
          <div class="inspector-suggestion"><strong><ArenaIcon name="wand-2" :size="14" />进阶华示范</strong><p>{{ selectedAnnotation.improvement }}</p></div>
        </div>
        <div v-else class="inspector-placeholder" role="status"><strong>行内批注待接入</strong><p>当前筛选下暂无批注。正式接入后，检查器会显示原文片段、诊断和建议。</p></div>
      </aside>
    </div>
    <div class="summary-status-section"><SummaryPanel :summary="summary" :busy="busy" :can-retry="canRetry" :can-start="canStart" @retry="emit('retry-summary')" @start="emit('start-summary')" /></div>
  </section>
</template>

<style scoped>
.report-view{display:flex;flex-direction:column;gap:20px}
.report-header,.report-heading-line,.report-actions,.report-meta,.verdict-topline,.score-line,.card-heading,.judge-heading,.judge-actions,.pool-label,.transcript-heading,.filter-list,.inspector-heading,.inspector-meta,.seat-topline{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.report-header{align-items:flex-start;justify-content:space-between;gap:12px}
.report-heading{min-width:0;flex:1 1 420px}.report-heading-line{gap:8px}
.report-heading h2{margin:0;color:var(--df-ink);font-family:var(--df-font-serif);font-size:24px;line-height:1.35}
.source-badge{padding:2px 10px;border:1px solid var(--df-amber-200);border-radius:var(--df-radius-pill);color:var(--df-amber-800);background:var(--df-gold-light);font-size:12px;font-weight:600}
.report-subtitle{margin:2px 0 0;color:var(--df-stone-500);font-size:14px;line-height:1.55;overflow-wrap:anywhere}
.report-actions{justify-content:flex-end}
.report-action,.small-action{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;border:1px solid var(--df-stone-200);border-radius:var(--df-radius-xl);padding:8px 14px;color:var(--df-stone-700);background:var(--df-surface);font-size:12px;font-weight:500;white-space:nowrap}
.report-action:disabled,.small-action:disabled{cursor:not-allowed;opacity:1}.action-neutral:disabled{color:var(--df-stone-700);background:var(--df-surface)}.action-jade:disabled{border-color:var(--df-teal-200);color:var(--df-jade);background:var(--df-jade-light)}.action-ink:disabled,.action-pro:disabled{border-color:var(--df-pro);color:var(--df-surface);background:var(--df-pro)}.action-gold:disabled{border-color:var(--df-amber-200);color:var(--df-amber-900);background:var(--df-gold-light)}
.report-meta{justify-content:space-between;min-height:36px;padding:8px 12px;border:1px solid var(--df-stone-200);border-radius:var(--df-radius-xl);color:var(--df-stone-500);background:rgb(255 255 255 / .55);font-size:12px}.report-meta span{display:inline-flex;align-items:center;gap:6px}
.overview-grid,.transcript-grid{display:grid;gap:16px}.report-card{min-width:0;padding:20px;border:1px solid var(--df-stone-200);border-radius:var(--df-radius-2xl);background:var(--df-surface);box-shadow:var(--df-shadow-sm)}
.verdict-topline{justify-content:space-between}.card-kicker{margin:0;color:var(--df-stone-500);font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase}.status-badge,.vote-badge{padding:4px 10px;border:1px solid var(--df-teal-200);border-radius:var(--df-radius-pill);color:var(--df-jade);background:var(--df-jade-light);font-size:12px;font-weight:700}
.score-line{align-items:baseline;gap:12px;margin-top:16px}.score-line strong{font-family:var(--df-font-serif);font-size:30px;line-height:1}.score-line>span:not(.verdict-tag){color:var(--df-stone-400);font-size:14px}.score-pro{color:var(--df-pro)}.score-con{color:var(--df-con);font-size:24px!important}.verdict-tag{margin-left:auto;padding:6px 12px;border-radius:var(--df-radius-lg);color:var(--df-pro);background:var(--df-pro-light);font-size:12px;font-weight:700}
.verdict-description{margin:16px 0 0;color:var(--df-stone-600);font-size:14px;line-height:1.7}.kpi-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:18px;padding-top:12px;border-top:1px solid var(--df-stone-100)}.kpi{padding:10px;border-radius:var(--df-radius-xl);text-align:center}.kpi strong,.kpi span{display:block}.kpi strong{font-size:18px}.kpi span{margin-top:3px;color:var(--df-stone-600);font-size:11px}.kpi-jade{background:rgb(240 253 250 / .7);color:var(--df-jade)}.kpi-pro{background:rgb(253 242 240 / .7);color:var(--df-pro)}.kpi-gold{background:rgb(254 249 236 / .8);color:var(--df-gold)}
.card-heading{justify-content:space-between;margin-bottom:8px}.card-heading h3,.judge-heading h3,.transcript-heading h3,.inspector-heading h3{display:inline-flex;align-items:center;gap:8px;margin:0;color:var(--df-ink);font-size:16px;line-height:1.45}.card-note,.inspector-heading>span{color:var(--df-stone-400);font-size:12px}
.radar-placeholder{position:relative;display:grid;justify-items:center;align-content:center;gap:8px;min-height:288px;color:var(--df-stone-500);font-size:13px;text-align:center}.radar-placeholder strong{color:var(--df-stone-700)}.radar-shape{position:absolute;width:190px;height:190px;border:1px dashed var(--df-stone-200);clip-path:polygon(50% 0,97% 35%,79% 90%,21% 90%,3% 35%);opacity:.85}.radar-shape::before,.radar-shape::after{content:'';position:absolute;inset:25px;border:1px dashed var(--df-stone-200);clip-path:inherit}.radar-placeholder>*:not(.radar-shape){position:relative}
.judge-panel{display:grid;gap:14px}.judge-heading{align-items:flex-start;justify-content:space-between}.judge-heading h3{flex-wrap:wrap}.judge-heading h3 .vote-badge{margin-left:2px;font-size:11px}.judge-heading p{margin:4px 0 0;color:var(--df-stone-500);font-size:12px;line-height:1.6}.judge-actions{justify-content:flex-end}.small-action{min-height:30px;padding:6px 10px;font-size:11px}.judge-pool{display:grid;gap:8px;padding:12px;border:1px solid rgb(231 229 228 / .8);border-radius:var(--df-radius-xl);background:rgb(247 246 242 / .7)}.pool-label{justify-content:space-between;color:var(--df-stone-700);font-size:11px}.pool-label span{color:var(--df-pro);font-weight:700}.pool-chips{display:flex;flex-wrap:wrap;gap:6px}.pool-chips button{padding:6px 10px;border:1px solid var(--df-stone-200);border-radius:var(--df-radius-lg);color:var(--df-stone-600);background:var(--df-surface);font-size:12px}.pool-chips button:disabled{cursor:not-allowed;opacity:.7}.judge-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.judge-seat{display:grid;gap:8px;padding:14px;border:1px solid var(--df-stone-200);border-radius:var(--df-radius-xl);background:rgb(247 246 242 / .6)}.seat-topline{justify-content:space-between;font-size:12px}.seat-topline span{padding:2px 6px;border-radius:var(--df-radius-md);color:var(--df-stone-500);background:var(--df-stone-100);font-size:11px}.judge-seat label{display:flex;align-items:center;gap:6px;color:var(--df-stone-400);font-size:10px}.judge-seat select{min-width:0;flex:1;padding:5px 6px;border:1px solid var(--df-stone-200);border-radius:var(--df-radius-lg);color:var(--df-stone-500);background:var(--df-surface);font-size:11px}.seat-score{color:var(--df-stone-600);font-family:var(--df-font-mono);font-size:11px;font-weight:600}.judge-seat p{margin:0;color:var(--df-stone-600);font-size:12px;line-height:1.6}
.summary-status-section{margin-top:-4px}.summary-status-section :deep(.summary-panel){margin-top:0;padding:18px;border-radius:var(--df-radius-2xl)}
.transcript-grid{align-items:start}.transcript-heading{justify-content:space-between;align-items:center;padding-bottom:12px;border-bottom:1px solid var(--df-stone-100)}.filter-list{justify-content:flex-end;gap:6px}.filter-button{padding:6px 10px;border:0;border-radius:var(--df-radius-lg);color:var(--df-stone-600);background:var(--df-stone-100);font-size:12px;font-weight:500}.filter-button.active{color:var(--df-surface);background:var(--df-ink)}
.transcript-list{display:grid;gap:16px;max-height:540px;padding:16px 4px 0 0;overflow-y:auto}.transcript-message{min-width:0;padding:14px;border:1px solid var(--df-stone-200);border-radius:var(--df-radius-xl)}.transcript-message.user{border-color:var(--df-red-100);background:rgb(253 242 240 / .3)}.transcript-message.assistant{border-color:var(--df-blue-100);background:rgb(239 246 255 / .3)}.transcript-message header{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--df-stone-400);font-size:12px}.transcript-message header div{display:flex;align-items:center;flex-wrap:wrap;gap:8px}.transcript-message.user header strong{color:var(--df-pro)}.transcript-message.assistant header strong{color:var(--df-con)}.transcript-message header span{color:var(--df-stone-400)}.revision-button{display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:1px solid var(--df-red-200);border-radius:var(--df-radius-md);color:var(--df-pro);background:var(--df-surface);font-size:11px;font-weight:600}.revision-button:disabled{cursor:not-allowed;opacity:.8}.transcript-message p{margin:8px 0 0;color:var(--df-ink);font-size:14px;line-height:1.8;white-space:pre-wrap;overflow-wrap:anywhere}.transcript-message.is-located{border-color:var(--df-amber-400);box-shadow:0 0 0 2px rgb(245 158 11 / .14)}
.empty-state,.transcript-status{padding:24px 12px;margin:0;color:var(--df-stone-400);font-size:13px;text-align:center}.transcript-status{padding:10px 12px;border:1px solid var(--df-blue-200);border-radius:var(--df-radius-xl);background:var(--df-con-light);text-align:left}.transcript-status.error{border-color:var(--df-red-200);color:var(--df-red-700);background:var(--df-pro-light)}
.inspector-card{align-self:start}.inspector-heading{justify-content:space-between}.inspector-heading h3 .arena-icon{color:var(--df-gold)}.inspector-placeholder{display:grid;gap:8px;margin-top:14px;padding:24px 14px;color:var(--df-stone-400);text-align:center}.inspector-placeholder strong{color:var(--df-stone-700);font-size:14px}.inspector-placeholder p{margin:0;font-size:12px;line-height:1.7}.inspector-detail{display:grid;gap:14px;margin-top:14px}.inspector-meta{justify-content:space-between;color:var(--df-stone-400);font-size:12px}.inspector-label{padding:4px 10px;border:1px solid var(--df-teal-200);border-radius:var(--df-radius-pill);color:var(--df-jade);background:var(--df-jade-light);font-size:12px;font-weight:600}.badge-fallacy{border-color:var(--df-red-200);color:var(--df-pro);background:var(--df-pro-light)}.badge-evidence{border-color:var(--df-amber-200);color:var(--df-amber-900);background:var(--df-gold-light)}.badge-weakness{border-color:var(--df-violet-200);color:var(--df-violet-700);background:var(--df-violet-50)}.badge-threat{border-color:var(--df-blue-200);color:var(--df-con);background:var(--df-con-light)}
.quote-box{padding:12px;border:1px solid var(--df-stone-200);border-radius:var(--df-radius-xl);background:var(--df-paper)}.quote-box>div{color:var(--df-stone-500);font-size:11px;font-weight:600}.quote-box blockquote{margin:6px 0 0;color:var(--df-ink);font-size:13px;font-style:italic;line-height:1.7}.quote-box button{display:block;width:100%;padding:0;border:0;color:inherit;background:transparent;font:inherit;font-style:inherit;text-align:left;cursor:pointer}.quote-box button:focus-visible{outline:2px solid var(--df-con);outline-offset:3px}.diagnosis h4{margin:0 0 6px;color:var(--df-ink);font-size:14px}.diagnosis p{margin:0;color:var(--df-stone-600);font-size:12px;line-height:1.7}.inspector-suggestion{padding:12px;border:1px solid var(--df-teal-200);border-radius:var(--df-radius-xl);color:var(--df-jade);background:var(--df-jade-light)}.inspector-suggestion strong{display:inline-flex;align-items:center;gap:6px;font-size:13px}.inspector-suggestion p{margin:6px 0 0;color:inherit;font-size:12px;line-height:1.7}
@media (min-width:1024px){.overview-grid{grid-template-columns:minmax(0,5fr) minmax(0,7fr)}.transcript-grid{grid-template-columns:minmax(0,7fr) minmax(0,5fr)}.inspector-card{position:sticky;top:var(--df-inspector-top)}}
@media (max-width:767px){.report-actions,.report-action{width:100%}.report-action{flex:1 1 100%}.judge-grid{grid-template-columns:1fr}.kpi-grid{grid-template-columns:1fr}.report-meta{align-items:flex-start}}
</style>
