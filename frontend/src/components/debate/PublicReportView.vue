<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { ApiError } from '../../api/client'
import {
  getPublicReport, publicReportMarkdownURL,
  type PublicJudgeSeat, type PublicReport, type PublicReportAnnotation,
} from '../../api/publicReports'
import NeonRadarChart from './NeonRadarChart.vue'
import ArenaIcon from './ArenaIcon.vue'
import SafeMarkdown from '../SafeMarkdown.vue'
import { formatDebateCopy } from '../../utils/debateCopy'
import { scrollMarkIntoCenter } from '../../utils/scrollToMark'
import { splitMarkedText } from '../../debate/annotations'

const props = defineProps<{ shareId: string }>()
const emit = defineEmits<{ close: [] }>()
const report = ref<PublicReport | null>(null)
const openingContent = computed(() => report.value?.opening_content?.trim() ?? '')
const loading = ref(false)
const error = ref('')
const selectedNote = ref<PublicReportAnnotation | null>(null)
type PublicFilter = 'all' | 'strength' | 'fallacy' | 'evidence' | 'ai_weakness' | 'ai_threat'
const activeFilter = ref<PublicFilter>('all')
const speechRefs = new Map<string, HTMLElement>()
const locatedSpeechKey = ref('')
const roundList = ref<HTMLElement | null>(null)
const expandedSeats = ref(new Set<number>())
let locateTimer: ReturnType<typeof setTimeout> | undefined
const stance = { pro: '正方', con: '反方' }
const side = { user: '我方', assistant: 'AI 对手' }
const outcome = { win: '我方获胜', loss: 'AI 对手获胜', draw: '平局' }
const metrics = ['逻辑严密性', '论据充分度', '临场反击力', '价值升华', '表达感染力']
const filters: Array<[PublicFilter, string]> = [
  ['all', '全部'], ['strength', '我方亮点'], ['fallacy', '我方漏洞'],
  ['evidence', '论据补强'], ['ai_weakness', '敌方破绽'], ['ai_threat', '敌方杀招'],
]
const radarDimensions = computed(() => {
  const score = report.value?.score
  return score ? metrics.map((title, index) => ({ title, score: score.user[index] ?? 0 })) : metrics.map(title => ({ title, score: 0 }))
})
const radarOpponentScores = computed(() => report.value?.score?.assistant ?? [0, 0, 0, 0, 0])
const score = computed(() => report.value?.score)
const filteredNotes = computed(() => (report.value?.annotations ?? []).filter(note => activeFilter.value === 'all' || noteCategory(note) === activeFilter.value))
const judgeSeats = computed(() => report.value?.judge_seats ?? [])
const summaryGroups = computed(() => report.value?.summary_groups)
const hasJudgeCommentary = computed(() => judgeSeats.value.length > 0 || Boolean(report.value?.judge_comments.length))
const hasSummaryCommentary = computed(() => Boolean(summaryGroups.value) || Boolean(report.value?.feedback.length))
function formatCopy(text: string) {
  return formatDebateCopy(text, report.value?.user_stance ?? 'pro')
}
function compactCopy(text: string, max = 118) {
  const points = [...formatCopy(text).replace(/\s+/g, ' ').trim()]
  return points.length > max ? `${points.slice(0, max).join('')}…` : points.join('')
}
const verdictNarrative = computed(() => {
  const firstReason = judgeSeats.value.find(seat => seat.reason.trim())?.reason
  if (firstReason) return compactCopy(firstReason)
  if (report.value?.judge_comments.length) return compactCopy(report.value.judge_comments[0]!)
  if (report.value?.feedback.length) return compactCopy(report.value.feedback[0]!)
  return score.value ? '这场复盘保存了完整裁决与原文批注，可继续阅读下方逐轮发言。' : '这场复盘尚未保存裁决。'
})

const NEON_CATEGORIES = new Set<Exclude<PublicFilter, 'all'>>(['strength', 'fallacy', 'evidence', 'ai_weakness', 'ai_threat'])

function noteCategory(note: PublicReportAnnotation): Exclude<PublicFilter, 'all'> {
  if (note.category && NEON_CATEGORIES.has(note.category as Exclude<PublicFilter, 'all'>)) {
    return note.category as Exclude<PublicFilter, 'all'>
  }
  if (/亮点|优点|有效|强项/.test(note.label)) return 'strength'
  if (/破绽|弱点/.test(note.label)) return 'ai_weakness'
  if (/杀招|威胁/.test(note.label)) return 'ai_threat'
  if (/论据|证据|补强|材料/.test(note.label)) return 'evidence'
  return 'fallacy'
}

function categoryClass(note: PublicReportAnnotation) {
  return `category-${noteCategory(note)}`
}

function selectFilter(filter: PublicFilter) {
  activeFilter.value = filter
  if (selectedNote.value && !filteredNotes.value.includes(selectedNote.value)) selectedNote.value = filteredNotes.value[0] ?? null
}

function selectNote(note: PublicReportAnnotation) {
  selectedNote.value = note
}

function registerSpeech(round: number, speaker: 'user' | 'assistant', element: Element | null) {
  const key = `${round}-${speaker}`
  if (element) speechRefs.set(key, element as HTMLElement)
  else speechRefs.delete(key)
}

function noteKey(note: PublicReportAnnotation) {
  return `${note.round}|${note.side}|${note.category ?? ''}|${note.label}|${note.quote}`
}

async function locateNote(note: PublicReportAnnotation | null) {
  if (!note) return
  selectedNote.value = note
  await nextTick()
  const key = `${note.round}-${note.side}`
  const element = speechRefs.get(key)
  const container = roundList.value
  const mark = Array.from(container?.querySelectorAll<HTMLElement>('[data-public-note]') ?? [])
    .find(candidate => candidate.dataset.publicNote === noteKey(note)) ?? null
  scrollMarkIntoCenter(container, mark, element ?? null)
  locatedSpeechKey.value = key
  if (locateTimer) clearTimeout(locateTimer)
  locateTimer = setTimeout(() => {
    if (locatedSpeechKey.value === key) locatedSpeechKey.value = ''
  }, 1500)
}

function stanceClass(value: 'pro' | 'con') {
  return value === 'pro' ? 'is-pro' : 'is-con'
}

function uniqueRange(content: string, quote: string) {
  const points = [...content]
  const needle = [...quote]
  if (!needle.length) return null
  let found = -1
  for (let index = 0; index + needle.length <= points.length; index++) {
    if (!needle.every((char, offset) => points[index + offset] === char)) continue
    if (found !== -1) return null
    found = index
  }
  return found === -1 ? null : { start: found, end: found + needle.length }
}

function speechSegments(content: string, round: number, speaker: 'user' | 'assistant') {
  const points = [...content]
  const notes = filteredNotes.value
    .filter(note => note.round === round && note.side === speaker)
    .map(note => ({ note, range: uniqueRange(content, note.quote) }))
    .filter((entry): entry is { note: PublicReportAnnotation; range: { start: number; end: number } } => entry.range !== null)
    .sort((a, b) => a.range.start - b.range.start)
  let cursor = 0
  const segments: Array<{ text: string; note?: PublicReportAnnotation }> = []
  for (const entry of notes) {
    if (entry.range.start < cursor) continue
    if (entry.range.start > cursor) segments.push({ text: points.slice(cursor, entry.range.start).join('') })
    for (const chunk of splitMarkedText(points.slice(entry.range.start, entry.range.end).join(''))) {
      segments.push(chunk.marked ? { text: chunk.text, note: entry.note } : { text: chunk.text })
    }
    cursor = entry.range.end
  }
  if (cursor < points.length) segments.push({ text: points.slice(cursor).join('') })
  return segments
}

function notesForSpeech(round: number, speaker: 'user' | 'assistant') {
  return filteredNotes.value.filter(note => note.round === round && note.side === speaker)
}

function seatOutcome(seat: PublicJudgeSeat) {
  return outcome[seat.outcome as keyof typeof outcome] ?? seat.outcome
}

function seatOutcomeClass(seat: PublicJudgeSeat) {
  if (seat.outcome === 'win') return 'is-win'
  if (seat.outcome === 'loss') return 'is-loss'
  return 'is-draw'
}

function longSeatReason(seat: PublicJudgeSeat) {
  return [...formatCopy(seat.reason)].length > 80
}

function toggleSeat(index: number) {
  const next = new Set(expandedSeats.value)
  if (next.has(index)) next.delete(index)
  else next.add(index)
  expandedSeats.value = next
}

watch(() => props.shareId, async (id, _, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  report.value = null
  selectedNote.value = null
  activeFilter.value = 'all'
  speechRefs.clear()
  locatedSpeechKey.value = ''
  expandedSeats.value = new Set()
  error.value = ''
  loading.value = true
  try {
    const value = await getPublicReport(id)
    if (active) {
      report.value = value
      selectedNote.value = value.annotations[0] ?? null
    }
  } catch (cause) {
    if (active) error.value = cause instanceof ApiError && cause.status === 404
      ? '这场复盘未公开或已撤回。' : '复盘暂时无法读取，请稍后重新打开。'
  } finally {
    if (active) loading.value = false
  }
}, { immediate: true })

onUnmounted(() => {
  if (locateTimer) clearTimeout(locateTimer)
  speechRefs.clear()
})
</script>

<template>
  <section class="public-report" aria-label="公开复盘">
    <button class="back" type="button" @click="emit('close')"><span aria-hidden="true">←</span>返回热门榜</button>
    <div v-if="loading" class="state-card" role="status"><ArenaIcon name="refresh-cw" :size="18" /><span>正在读取公开复盘…</span></div>
    <div v-else-if="error" class="state-card is-error" role="alert"><ArenaIcon name="shield-alert" :size="18" /><span>{{ error }}</span></div>
    <template v-else-if="report">
      <header class="public-header">
        <div class="public-heading">
          <span class="read-only-badge"><ArenaIcon name="globe" :size="13" />公开复盘 · 只读</span>
          <h1>{{ report.title }}</h1>
          <div class="stance-line">
            <span class="stance-pill" :class="stanceClass(report.user_stance)">我方 · {{ stance[report.user_stance] }}</span>
            <span class="stance-pill" :class="stanceClass(report.ai_stance)">AI 对手 · {{ stance[report.ai_stance] }}</span>
          </div>
        </div>
        <a class="export-button" :href="publicReportMarkdownURL(shareId)" download="siyige-review.md">
          <ArenaIcon name="download" :size="14" />导出 Markdown
        </a>
      </header>

      <div class="overview-grid">
        <section class="neon-card verdict-card" aria-label="公开裁决">
          <div class="verdict-topline">
            <span>AI 裁判团综合裁决</span>
            <span v-if="score" class="source-badge">{{ score.source === 'ai' ? '模型裁决' : '演示裁决' }}</span>
          </div>
          <template v-if="score">
            <div class="score-line">
              <strong class="score-pro">{{ score.user_total }}</strong>
              <span>vs</span>
              <strong class="score-con">{{ score.assistant_total }}</strong>
              <span class="outcome-badge">{{ outcome[score.outcome] }}</span>
            </div>
            <p class="verdict-copy">{{ verdictNarrative }}</p>
          </template>
          <p v-else class="verdict-copy">暂无已保存的裁决。</p>
          <div class="dimension-bars" aria-label="五维得分">
            <div v-for="(label, index) in metrics" :key="label">
              <span class="dimension-label">{{ label }}</span>
              <strong>{{ score ? score.user[index] : '—' }}</strong>
              <div class="dimension-track" aria-hidden="true">
                <i :style="{ width: `${score?.user[index] ?? 0}%` }"></i>
                <b :style="{ left: `${score?.assistant[index] ?? 0}%` }"></b>
              </div>
            </div>
          </div>
        </section>

        <section class="neon-card radar-card" aria-label="五维评分">
          <div class="card-heading">
            <h2>五维思辨能力</h2>
            <span>我方表现 vs AI 对手</span>
          </div>
          <div class="radar-canvas">
            <NeonRadarChart :dimensions="radarDimensions" :opponent-scores="radarOpponentScores" :min="0" :empty="!score" />
          </div>
        </section>
      </div>

      <section v-if="hasJudgeCommentary" class="neon-card report-band judge-commentary-band" aria-label="裁判评议">
        <div class="card-heading"><h2>裁判评议</h2><span>{{ judgeSeats.length ? `${judgeSeats.length} 位评委` : '多视角摘录' }}</span></div>
        <div v-if="judgeSeats.length" class="judge-seat-grid">
          <article v-for="(seat, index) in judgeSeats" :key="`seat-${index}`" class="judge-seat-card">
            <header>
              <strong>{{ seat.name }}</strong>
              <span class="role-badge">{{ seat.role }}</span>
              <span class="seat-outcome" :class="seatOutcomeClass(seat)">{{ seatOutcome(seat) }}</span>
            </header>
            <div class="seat-score">
              <span>我方 <b>{{ seat.user_total }}</b></span>
              <i>:</i>
              <span><b>{{ seat.assistant_total }}</b> AI</span>
            </div>
            <p class="seat-reason" :class="{ expanded: expandedSeats.has(index) }">{{ formatCopy(seat.reason) }}</p>
            <button v-if="longSeatReason(seat)" type="button" class="seat-toggle" @click="toggleSeat(index)">
              {{ expandedSeats.has(index) ? '收起评语' : '展开评语' }}
            </button>
          </article>
        </div>
        <div v-else class="comment-list">
          <p v-for="(comment, index) in report.judge_comments" :key="`judge-${index}`"><ArenaIcon name="gavel" :size="14" />{{ formatCopy(comment) }}</p>
          <p v-if="!report.judge_comments.length" class="muted">暂无已保存的裁判评语。</p>
        </div>
      </section>

      <section v-if="hasSummaryCommentary" class="neon-card report-band summary-band" aria-label="复盘摘要">
        <div class="card-heading">
          <h2>复盘摘要</h2>
          <span>{{ summaryGroups ? '论证 · 问题 · 建议' : `${report.feedback.length} 条` }}</span>
        </div>
        <div v-if="summaryGroups" class="summary-groups">
          <section class="summary-group is-strength">
            <h3>论证亮点</h3>
            <article v-for="(item, index) in summaryGroups.strengths" :key="`strength-${index}`">
              <strong>{{ formatCopy(item.title) }}</strong>
              <p>{{ formatCopy(item.detail) }}</p>
            </article>
            <p v-if="!summaryGroups.strengths.length" class="muted">暂无亮点记录。</p>
          </section>
          <section class="summary-group is-issue">
            <h3>核心问题</h3>
            <article v-for="(item, index) in summaryGroups.issues" :key="`issue-${index}`">
              <strong>{{ formatCopy(item.title) }}</strong>
              <p>{{ formatCopy(item.detail) }}</p>
            </article>
            <p v-if="!summaryGroups.issues.length" class="muted">暂无问题记录。</p>
          </section>
          <section class="summary-group is-suggestion">
            <h3>改进建议</h3>
            <article v-for="(item, index) in summaryGroups.suggestions" :key="`suggestion-${index}`">
              <strong>{{ formatCopy(item.title) }}</strong>
              <p>{{ formatCopy(item.detail) }}</p>
            </article>
            <p v-if="!summaryGroups.suggestions.length" class="muted">暂无建议记录。</p>
          </section>
        </div>
        <div v-else class="comment-list">
          <p v-for="(item, index) in report.feedback" :key="`feedback-${index}`"><ArenaIcon name="lightbulb" :size="14" />{{ formatCopy(item) }}</p>
          <p v-if="!report.feedback.length" class="muted">暂无已保存的复盘摘要。</p>
        </div>
      </section>

      <div class="replay-grid">
        <section class="neon-card transcript-card" aria-label="本场辩词">
          <div class="transcript-heading">
            <h2><ArenaIcon name="scan-text" :size="16" />四轮全文与行内批注</h2>
            <div class="filter-list" aria-label="公开批注筛选">
              <button
                v-for="filter in filters"
                :key="filter[0]"
                type="button"
                :class="[`category-${filter[0]}`, { active: activeFilter === filter[0] }]"
                @click="selectFilter(filter[0])"
              >{{ filter[1] }}</button>
            </div>
          </div>
          <div ref="roundList" class="round-list">
            <article v-if="openingContent" class="round-card opening-round" data-public-opening>
              <h3>开篇立论 · 先于第 1 轮</h3>
              <div class="public-speech assistant">
                <strong>正方一辩（AI）</strong>
                <div class="opening-copy"><SafeMarkdown :content="openingContent" /></div>
              </div>
            </article>
            <article v-for="round in report.rounds" :key="round.number" class="round-card">
              <h3>第 {{ round.number }} 轮</h3>
              <div
                v-for="(speech, index) in round.speeches"
                :key="index"
                :ref="element => registerSpeech(round.number, speech.side, element as Element | null)"
                :class="['public-speech', speech.side, { 'is-located': locatedSpeechKey === `${round.number}-${speech.side}` }]"
                :data-public-speech="`${round.number}-${speech.side}`"
              >
                <strong>{{ side[speech.side] }}</strong>
                <p>
                  <template v-for="(segment, segmentIndex) in speechSegments(speech.content, round.number, speech.side)" :key="segmentIndex">
                    <button v-if="segment.note" type="button" class="public-highlight" :class="categoryClass(segment.note)" :data-public-note="noteKey(segment.note)" @click="selectNote(segment.note)">{{ segment.text }}</button>
                    <span v-else>{{ segment.text }}</span>
                  </template>
                </p>
                <div v-if="notesForSpeech(round.number, speech.side).length" class="note-pills">
                  <button
                    v-for="(note, noteIndex) in notesForSpeech(round.number, speech.side)"
                    :key="noteIndex"
                    type="button"
                    :class="categoryClass(note)"
                    @click="selectNote(note)"
                  >{{ note.label }}</button>
                </div>
              </div>
            </article>
          </div>
        </section>

        <aside class="neon-card inspector-card" aria-label="批注诊断">
          <div class="card-heading"><h2><ArenaIcon name="microscope" :size="16" />逐句诊断</h2><span>点击高亮句查看</span></div>
          <div
            v-if="selectedNote"
            class="inspector-detail"
            role="button"
            tabindex="0"
            title="点击定位左侧原文"
            @click="locateNote(selectedNote)"
            @keydown.enter.prevent="locateNote(selectedNote)"
          >
            <div class="inspector-meta">
              <span class="note-label" :class="categoryClass(selectedNote)">{{ selectedNote.label }}</span>
              <span>当前选中原文</span>
            </div>
            <div class="inspect-block quote-box">
              <div class="quote-heading">
                <span class="block-kicker">原文定位</span>
                <button type="button" class="quote-locate-link" @click.stop="locateNote(selectedNote)">定位原文 ↗</button>
              </div>
              <blockquote>
                <button type="button" class="quote-link" @click.stop="locateNote(selectedNote)">
                  <SafeMarkdown :content="`“${selectedNote.quote.trim()}”`" inline />
                </button>
              </blockquote>
            </div>
            <div class="inspect-block diagnosis">
              <span class="block-kicker">诊断分析</span>
              <SafeMarkdown :content="formatCopy(selectedNote.reason)" />
            </div>
            <div class="inspect-block suggestion">
              <span class="block-kicker">改写建议</span>
              <SafeMarkdown :content="formatCopy(selectedNote.suggestion || '暂无额外改写建议。')" />
            </div>
            <p class="locate-hint"><ArenaIcon name="scan-text" :size="12" />点击卡片可回到左侧原文段落</p>
          </div>
          <div v-else class="inspector-empty">
            <ArenaIcon name="microscope" :size="24" /><strong>等待一条可分析的原文</strong><p>点击左侧高亮句或批注标签查看诊断。</p>
          </div>
        </aside>
      </div>
    </template>
  </section>
</template>

<style scoped>
.public-report { display: grid; gap: 16px; margin: 4px auto 42px; font-family: var(--df-font-body); font-variant-numeric: tabular-nums; }
.back { display: inline-flex; align-items: center; gap: 7px; justify-self: start; min-height: 34px; padding: 7px 12px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-lg); color: var(--df-stone-600); background: var(--df-surface); font-size: 12px; font-weight: 600; box-shadow: var(--df-shadow-sm); }
.back:hover { background: var(--df-stone-50); color: var(--df-ink); }
.state-card { display: flex; align-items: center; gap: 8px; padding: 22px; border: 1px solid var(--df-card-border); border-radius: var(--df-card-radius); color: var(--df-stone-500); background: var(--df-card-bg); box-shadow: var(--df-card-shadow); }
.state-card.is-error { border-color: var(--df-red-200); color: var(--df-red-700); background: var(--df-pro-light); }
.public-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.public-heading { min-width: 0; }
.read-only-badge { display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-pill); color: var(--df-stone-600); background: var(--df-stone-50); font-size: 12px; font-weight: 600; }
.public-heading h1 { margin: 7px 0 8px; color: var(--df-ink); font: 700 clamp(22px, 3vw, 30px)/1.35 var(--df-font-serif); overflow-wrap: anywhere; }
.stance-line { display: flex; flex-wrap: wrap; gap: 6px; }
.stance-pill { padding: 4px 11px; border-radius: var(--df-radius-pill); font-size: 12px; font-weight: 600; }
.stance-pill.is-pro { color: var(--df-pro); background: var(--df-pro-light); }
.stance-pill.is-con { color: var(--df-con); background: var(--df-con-light); }
.export-button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: none; min-height: 36px; padding: 0 14px; border: 1px solid var(--df-ink); border-radius: 12px; color: var(--df-surface); background: var(--df-ink); box-shadow: var(--df-shadow-sm); font-size: 12px; font-weight: 600; text-decoration: none; }
.neon-card { min-width: 0; padding: 20px; border: 1px solid var(--df-card-border); border-radius: var(--df-card-radius); background: var(--df-card-bg); box-shadow: var(--df-card-shadow); }
.overview-grid, .replay-grid { display: grid; gap: 16px; }
.overview-grid { align-items: stretch; }
.overview-grid > .neon-card { height: 100%; }
.report-band { display: grid; gap: 13px; }
.verdict-card { display: flex; flex-direction: column; gap: 12px; }
.verdict-topline, .card-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.verdict-topline > span:first-child { color: var(--df-stone-500); font-size: 12px; font-weight: 700; letter-spacing: .08em; }
.source-badge { padding: 3px 9px; border: 1px solid var(--df-teal-200); border-radius: var(--df-radius-pill); color: var(--df-jade); background: var(--df-jade-light); font-size: 11px; font-weight: 600; }
.score-line { display: flex; align-items: baseline; flex-wrap: wrap; gap: 11px; }
.score-line strong { font: 700 38px/1 var(--df-font-serif); font-variant-numeric: tabular-nums; }
.score-pro { color: var(--df-pro); }
.score-con { color: var(--df-con); font-size: 30px !important; }
.score-line > span:not(.outcome-badge) { color: var(--df-stone-400); font-size: 13px; }
.outcome-badge { margin-left: auto; padding: 6px 12px; border-radius: var(--df-radius-lg); color: var(--df-surface); background: var(--df-pro); font-size: 12px; font-weight: 700; white-space: nowrap; }
.verdict-copy { display: -webkit-box; min-height: 3.8em; margin: 0; overflow: hidden; color: var(--df-stone-600); font-size: 13px; line-height: 1.75; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
.dimension-bars { display: grid; gap: 7px; margin-top: auto; padding-top: 12px; border-top: 1px solid var(--df-stone-100); }
.dimension-bars > div { display: grid; grid-template-columns: 78px 34px minmax(0, 1fr); align-items: center; gap: 8px; }
.dimension-label { color: var(--df-stone-500); font-size: 12px; line-height: 1.4; white-space: nowrap; }
.dimension-bars strong { color: var(--df-ink); font: 700 12px/1 var(--df-font-mono); font-variant-numeric: tabular-nums; text-align: right; }
.dimension-track { position: relative; height: 6px; border-radius: 999px; background: var(--df-stone-100); }
.dimension-track i { position: absolute; inset: 0 auto 0 0; border-radius: inherit; background: linear-gradient(to right, var(--df-pro), var(--df-red-400)); }
.dimension-track b { position: absolute; top: 50%; width: 8px; height: 8px; border: 2px solid var(--df-surface); border-radius: 50%; background: var(--df-con); box-shadow: 0 0 0 1px var(--df-blue-200); transform: translate(-50%, -50%); }
.card-heading h2 { display: inline-flex; align-items: center; gap: 7px; margin: 0; color: var(--df-ink); font-size: 15px; font-weight: 700; }
.card-heading span { color: var(--df-stone-400); font-size: 12px; }
.radar-card { display: flex; flex-direction: column; }
.radar-canvas { display: flex; flex: 1 1 auto; align-items: center; justify-content: center; min-height: 0; }
.radar-canvas :deep(.neon-radar) { margin-block: auto; }
.comment-list { display: grid; gap: 7px; }
.comment-list p { display: flex; gap: 7px; margin: 0; padding: 10px 12px; border-radius: var(--df-inset-radius); color: var(--df-stone-600); background: var(--df-inset-bg); font-size: 13px; line-height: 1.7; }
.comment-list p .arena-icon { flex: none; margin-top: 3px; color: var(--df-gold); }
.comment-list .muted { color: var(--df-stone-400); }
.judge-seat-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.judge-seat-card { display: grid; gap: 8px; padding: 12px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); }
.judge-seat-card header { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.judge-seat-card header strong { color: var(--df-ink); font-size: 13px; }
.role-badge, .seat-outcome { padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; line-height: 1.5; }
.role-badge { color: var(--df-amber-800); background: var(--df-gold-light); }
.seat-outcome { margin-left: auto; }
.seat-outcome.is-win { color: var(--df-jade); background: var(--df-jade-light); }
.seat-outcome.is-loss { color: var(--df-pro); background: var(--df-pro-light); }
.seat-outcome.is-draw { color: var(--df-stone-600); background: var(--df-stone-100); }
.seat-score { display: flex; align-items: baseline; gap: 8px; color: var(--df-stone-500); font-size: 12px; }
.seat-score b { color: var(--df-ink); font: 700 16px/1 var(--df-font-mono); font-variant-numeric: tabular-nums; }
.seat-score i { color: var(--df-stone-300); font-style: normal; }
.seat-reason { display: -webkit-box; margin: 0; overflow: hidden; color: var(--df-stone-600); font-size: 13px; line-height: 1.7; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 4; }
.seat-reason.expanded { display: block; overflow: visible; -webkit-line-clamp: unset; }
.seat-toggle { justify-self: start; padding: 0; border: 0; color: var(--df-pro); background: transparent; font-size: 12px; font-weight: 600; }
.seat-toggle:hover { color: var(--df-red-700); }
.summary-groups { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; align-items: stretch; }
.summary-group { display: grid; align-content: start; gap: 7px; padding: 12px; border: 1px solid var(--df-inset-border); border-left-width: 3px; border-radius: var(--df-inset-radius); background: var(--df-inset-bg); }
.summary-group h3 { margin: 0 0 2px; font-size: 12px; font-weight: 700; letter-spacing: .04em; }
.summary-group article { display: grid; gap: 3px; }
.summary-group strong { color: var(--df-ink); font-size: 13px; line-height: 1.55; }
.summary-group p { margin: 0; color: var(--df-stone-600); font-size: 12px; line-height: 1.7; overflow-wrap: anywhere; }
.summary-group.is-strength { border-left-color: var(--df-jade); background: var(--df-jade-light); }
.summary-group.is-strength h3 { color: var(--df-jade); }
.summary-group.is-issue { border-left-color: var(--df-pro); background: var(--df-pro-light); }
.summary-group.is-issue h3 { color: var(--df-pro); }
.summary-group.is-suggestion { border-left-color: var(--df-gold); background: var(--df-gold-light); }
.summary-group.is-suggestion h3 { color: var(--df-amber-800); }
.summary-group .muted { color: var(--df-stone-400); }
.transcript-card { display: grid; gap: 12px; }
.transcript-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--df-stone-100); }
.transcript-heading h2 { display: inline-flex; align-items: center; gap: 7px; margin: 0; color: var(--df-ink); font-size: 15px; font-weight: 700; }
.filter-list { display: flex; flex-wrap: wrap; gap: 5px; }
.filter-list button { min-height: 30px; padding: 6px 10px; border: 1px solid transparent; border-radius: var(--df-radius-lg); color: var(--df-stone-600); background: var(--df-stone-100); font-size: 12px; font-weight: 500; transition: background-color .15s, color .15s, border-color .15s; }
.filter-list button:hover { color: var(--df-ink); background: var(--df-stone-200); }
.filter-list button.category-strength { color: var(--df-jade); background: var(--df-jade-light); }
.filter-list button.category-fallacy { color: var(--df-pro); background: var(--df-pro-light); }
.filter-list button.category-evidence { color: var(--df-amber-800); background: var(--df-gold-light); }
.filter-list button.category-ai_weakness { color: var(--df-violet-700); background: var(--df-violet-50); }
.filter-list button.category-ai_threat { color: var(--df-con); background: var(--df-con-light); }
.filter-list button.active { color: var(--df-surface); background: var(--df-ink); }
.filter-list button.category-strength.active { background: var(--df-jade); }
.filter-list button.category-fallacy.active { background: var(--df-pro); }
.filter-list button.category-evidence.active { background: var(--df-gold); }
.filter-list button.category-ai_weakness.active { background: var(--df-violet-600); }
.filter-list button.category-ai_threat.active { background: var(--df-con); }
.round-list { display: grid; gap: 12px; max-height: 560px; overflow-y: auto; padding-right: 4px; }
.round-list::-webkit-scrollbar { width: 6px; }
.round-list::-webkit-scrollbar-thumb { border-radius: 999px; background: var(--df-scroll-thumb); }
.round-card { padding: 12px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); box-shadow: none; }
.round-card h3 { margin: 0 0 9px; color: var(--df-stone-400); font-size: 12px; font-weight: 700; letter-spacing: .06em; }
.public-speech + .public-speech { margin-top: 10px; padding-top: 10px; border-top: 1px dashed var(--df-stone-200); }
.public-speech strong { color: var(--df-pro); font-size: 12px; }
.public-speech.assistant strong { color: var(--df-con); }
.public-speech p { margin: 5px 0 0; color: var(--df-ink); font-size: 14px; line-height: 1.8; white-space: pre-wrap; overflow-wrap: anywhere; }
.opening-round { border-style: dashed; }
.opening-copy { margin-top: 4px; color: var(--df-ink); font-size: 14px; line-height: 1.8; overflow-wrap: anywhere; }
.opening-copy :deep(.safe-markdown) { margin: 0; }
.public-highlight { display: inline; padding: 0 1px; border: 0; border-radius: 3px; color: inherit; background: rgb(201 59 43 / .12); text-decoration: underline; text-decoration-color: var(--df-pro); text-decoration-thickness: 2px; text-underline-offset: 2px; font: inherit; text-align: left; }
.public-highlight.category-strength { background: rgb(15 118 110 / .13); text-decoration-color: var(--df-jade); }
.public-highlight.category-fallacy { background: rgb(201 59 43 / .13); text-decoration: underline dashed var(--df-pro); }
.public-highlight.category-evidence { background: rgb(180 138 62 / .17); text-decoration: underline dotted var(--df-gold); }
.public-highlight.category-ai_weakness { background: rgb(124 58 237 / .13); text-decoration: underline dashed var(--df-violet-600); }
.public-highlight.category-ai_threat { background: rgb(29 78 216 / .13); text-decoration: underline var(--df-con); }
.public-highlight[data-located-mark] { animation: public-mark-blink 0.9s ease-in-out 2; }
.note-pills { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.note-pills button { padding: 2px 8px; border: 1px solid var(--df-stone-200); border-radius: 999px; color: var(--df-stone-600); background: var(--df-surface); font-size: 11px; line-height: 1.6; }
.note-pills button.category-strength { border-color: var(--df-teal-200); color: var(--df-jade); background: var(--df-jade-light); }
.note-pills button.category-fallacy { border-color: var(--df-red-200); color: var(--df-pro); background: var(--df-pro-light); }
.note-pills button.category-evidence { border-color: var(--df-amber-200); color: var(--df-amber-800); background: var(--df-gold-light); }
.note-pills button.category-ai_weakness { border-color: var(--df-violet-200); color: var(--df-violet-700); background: var(--df-violet-50); }
.note-pills button.category-ai_threat { border-color: var(--df-blue-200); color: var(--df-con); background: var(--df-con-light); }
.public-speech.is-located { border-radius: 8px; }
.inspector-card { align-self: start; }
.inspector-detail { display: grid; gap: 12px; margin-top: 12px; }
.inspector-meta { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; color: var(--df-stone-400); font-size: 12px; }
.note-label { justify-self: start; padding: 4px 10px; border-radius: 999px; color: var(--df-jade); background: var(--df-jade-light); font-size: 12px; font-weight: 600; }
.note-label.category-strength { color: var(--df-jade); background: var(--df-jade-light); }
.note-label.category-fallacy { color: var(--df-pro); background: var(--df-pro-light); }
.note-label.category-evidence { color: var(--df-amber-800); background: var(--df-gold-light); }
.note-label.category-ai_weakness { color: var(--df-violet-700); background: var(--df-violet-50); }
.note-label.category-ai_threat { color: var(--df-con); background: var(--df-con-light); }
.inspect-block { display: grid; gap: 8px; padding: 12px 13px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); }
.block-kicker { display: inline-flex; align-items: center; gap: 5px; color: var(--df-stone-500); font-size: 11px; font-weight: 700; letter-spacing: .06em; }
.quote-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.inspector-detail blockquote { margin: 0; color: var(--df-ink); font-size: 13px; font-style: italic; line-height: 1.75; overflow-wrap: anywhere; }
.quote-link { display: block; width: 100%; padding: 7px 10px; border: 1px solid transparent; border-radius: 8px; color: inherit; background: transparent; font: inherit; text-align: left; transition: border-color .15s, background-color .15s; }
.quote-link:hover, .quote-link:focus-visible { border-color: var(--df-blue-200); outline: 0; color: var(--df-pro); background: var(--df-con-light); }
.quote-locate-link { flex: none; padding: 2px 8px; border: 1px solid var(--df-blue-200); border-radius: 999px; color: var(--df-con); background: var(--df-surface); font: 700 11px/1.5 var(--df-font-body); white-space: nowrap; cursor: pointer; }
.quote-locate-link:hover { background: var(--df-con-light); }
.quote-locate-link:focus-visible { outline: 2px solid var(--df-con); outline-offset: 2px; }
.inspector-detail[role='button'] { cursor: pointer; }
.locate-hint { display: flex; align-items: center; gap: 4px; margin: 0; color: var(--df-stone-400); font-size: 11px; line-height: 1.6; }
.inspector-detail p, .inspector-detail :deep(.safe-markdown) { margin: 0; color: var(--df-stone-600); font-size: 13px; line-height: 1.75; }
.inspector-detail .suggestion { border-color: var(--df-teal-200); color: var(--df-jade); background: var(--df-jade-light); }
.inspector-detail .suggestion .block-kicker { color: var(--df-jade); }
.inspector-detail .suggestion p, .inspector-detail .suggestion :deep(.safe-markdown) { color: inherit; }
.inspector-empty { display: grid; justify-items: center; gap: 7px; margin-top: 12px; padding: 24px 12px; border: 1px dashed var(--df-stone-200); border-radius: var(--df-inset-radius); color: var(--df-stone-400); text-align: center; }
.inspector-empty strong { color: var(--df-stone-700); font-size: 13px; }
.inspector-empty p { margin: 0; font-size: 12px; line-height: 1.6; }
@keyframes public-mark-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}

@media (min-width: 1024px) {
  .overview-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .replay-grid { grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); align-items: start; }
  .judge-seat-grid, .summary-groups { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 767px) {
  .public-header { flex-direction: column; }
  .export-button { width: 100%; }
  .score-pro { font-size: 34px; }
  .score-con { font-size: 27px !important; }
}
@media (prefers-reduced-motion: reduce) {
  .public-highlight[data-located-mark] { animation: none; }
}

/* 暗夜模式：「全部」筛选激活时用炭墨而不是近白底。 */
:global(:root[data-theme='dark']) .filter-list button.category-all.active {
  border-color: #5a534d;
  color: var(--df-ink);
  background: #2c2925;
}
</style>
