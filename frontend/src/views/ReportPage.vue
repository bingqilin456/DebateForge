<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import type { AuthState } from '../auth/state'
import { createAnnotationApi, annotationLabels } from '../api/annotations'
import { ApiError } from '../api/client'
import { createDebateApi, isEntityId } from '../api/debate'
import { GENERATION_POLL_BUDGET_MS, GENERATION_POLL_INTERVAL_MS } from '../shared/limits'
import type { AnnotationCategory, AnnotationItem, DebateDetail, SummaryStatus } from '../types/api'
import { annotationEntryKey } from '../debate/annotations'
import ReportView from './ReportView.vue'
import type { ReportAnnotation, ReportAnnotationCategory } from '../components/debate/ReportAnnotationText.vue'

const props = defineProps<{ auth: AuthState; route: string }>()
const debateApi = createDebateApi(props.auth.client)
const annotationApi = createAnnotationApi(props.auth.client)
const detail = ref<DebateDetail | null>(null)
const annotations = ref<Record<string, ReportAnnotation[]>>({})
const loading = ref(false)
const summaryBusy = ref(false)
const error = ref('')
const annotationNotice = ref('')
let active = true
let requestVersion = 0
let summaryTimer: ReturnType<typeof setTimeout> | undefined
let summaryPollingSince = 0

const debateId = computed(() => /^#review=([1-9]\d{0,19})$/.exec(props.route)?.[1] ?? '')
const invalidRoute = computed(() => Boolean(props.route.startsWith('#review=') && (!debateId.value || !isEntityId(debateId.value))))
const summary = computed<SummaryStatus>(() => detail.value?.summary_status ?? { status: 'not_started', attempt_version: null })
const canStartSummary = computed(() => Boolean(
  detail.value
  && detail.value.debate.status === 'completed'
  && summary.value.status === 'not_started'
  && !summaryBusy.value,
))
const canRetrySummary = computed(() => summary.value.status === 'failed' && !summaryBusy.value)

function canonicalCategory(category: AnnotationCategory): ReportAnnotationCategory {
  if (category === 'strength') return 'strength'
  if (category === 'evidence' || category === 'insufficient_support') return 'evidence'
  if (category === 'ai_weakness' || category === 'opponent_weakness') return 'ai_weakness'
  if (category === 'ai_threat' || category === 'opponent_strength') return 'ai_threat'
  return 'fallacy'
}

function toReportAnnotation(item: AnnotationItem): ReportAnnotation {
  return {
    id: annotationEntryKey(item),
    message_id: item.anchor.message_id,
    category: canonicalCategory(item.category),
    label: annotationLabels[item.category],
    quote: item.anchor.quote,
    start_cp: item.anchor.start_cp,
    end_cp: item.anchor.end_cp,
    reason: item.reason,
    improvement: item.improvement,
  }
}

function stopSummaryPolling() {
  clearTimeout(summaryTimer)
  summaryTimer = undefined
}

function scheduleSummaryPolling() {
  stopSummaryPolling()
  if (!active || summary.value.status !== 'generating') return
  if (Date.now() - summaryPollingSince >= GENERATION_POLL_BUDGET_MS) return
  summaryTimer = setTimeout(() => void refreshSummary(), GENERATION_POLL_INTERVAL_MS)
}

async function refreshSummary() {
  if (!active || !debateId.value || !detail.value) return
  const version = requestVersion
  try {
    const status = await debateApi.summary(debateId.value, detail.value.debate.total_rounds)
    if (!active || version !== requestVersion || !detail.value) return
    detail.value = { ...detail.value, summary_status: status }
    scheduleSummaryPolling()
  } catch (cause) {
    if (!active || version !== requestVersion) return
    error.value = cause instanceof ApiError ? cause.message : '总结状态读取失败，请稍后重试。'
  }
}

async function loadAnnotations(version: number, loadedDetail: DebateDetail) {
  if (loadedDetail.debate.mode === 'training_v2') {
    annotationNotice.value = '完整训练赛不调用 V1 批注接口。'
    annotations.value = {}
    return
  }
  annotationNotice.value = ''
  try {
    const list = await annotationApi.list(loadedDetail.debate.id)
    if (!active || version !== requestVersion) return
    const grouped: Record<string, ReportAnnotation[]> = {}
    for (const batch of list.items) {
      if (batch.status !== 'completed') continue
      for (const item of batch.items) {
        const entries = grouped[item.anchor.message_id] ?? []
        entries.push(toReportAnnotation(item))
        grouped[item.anchor.message_id] = entries
      }
    }
    annotations.value = grouped
  } catch (cause) {
    if (!active || version !== requestVersion) return
    annotationNotice.value = cause instanceof ApiError ? cause.message : '批注读取失败，报告正文仍可查看。'
  }
}

async function load() {
  stopSummaryPolling()
  error.value = ''
  annotationNotice.value = ''
  annotations.value = {}
  const version = ++requestVersion
  if (!debateId.value || invalidRoute.value) {
    detail.value = null
    return
  }
  loading.value = true
  try {
    const loaded = await debateApi.detail(debateId.value)
    if (!active || version !== requestVersion) return
    detail.value = loaded
    await loadAnnotations(version, loaded)
  } catch (cause) {
    if (!active || version !== requestVersion) return
    detail.value = null
    error.value = cause instanceof ApiError ? cause.message : '复盘读取失败，请稍后重试。'
  } finally {
    if (active && version === requestVersion) loading.value = false
  }
}

async function requestSummary(retry: boolean) {
  if (!detail.value || !debateId.value || summaryBusy.value) return
  summaryBusy.value = true
  error.value = ''
  const version = requestVersion
  try {
    const status = await debateApi.requestSummary(debateId.value, {
      retry,
      expectedAttemptVersion: retry ? summary.value.attempt_version ?? undefined : undefined,
      totalRounds: detail.value.debate.total_rounds,
    })
    if (!active || version !== requestVersion || !detail.value) return
    detail.value = { ...detail.value, summary_status: status }
    summaryPollingSince = Date.now()
    scheduleSummaryPolling()
  } catch (cause) {
    if (!active || version !== requestVersion) return
    error.value = cause instanceof ApiError ? cause.message : '总结请求未完成，请查询会话状态。'
  } finally {
    if (active && version === requestVersion) summaryBusy.value = false
  }
}

watch(() => props.route, () => void load(), { immediate: true })
onUnmounted(() => {
  active = false
  requestVersion++
  stopSummaryPolling()
})
</script>

<template>
  <section class="report-page" aria-label="深度复盘">
    <div v-if="invalidRoute" class="report-page-state" role="alert">
      <strong>复盘地址无效</strong>
      <p>请从竞技场或本人历史记录打开一场已经保存的辩论。</p>
      <a href="#history">返回个人中心</a>
    </div>
    <div v-else-if="loading && !detail" class="report-page-state" role="status">
      <strong>正在读取深度复盘…</strong>
      <p>会话正文、真实总结与已保存批注会分别加载。</p>
    </div>
    <div v-else-if="error && !detail" class="report-page-state" role="alert">
      <strong>复盘暂时无法读取</strong>
      <p>{{ error }}</p>
      <button type="button" @click="load">重新读取</button>
    </div>
    <template v-else>
      <p v-if="error" class="report-page-notice" role="alert">{{ error }}</p>
      <p v-else-if="annotationNotice" class="report-page-notice" role="status">{{ annotationNotice }}</p>
      <ReportView
        :detail="detail"
        :annotations="annotations"
        :busy="loading || summaryBusy"
        :can-retry="canRetrySummary"
        :can-start="canStartSummary"
        @retry-summary="requestSummary(true)"
        @start-summary="requestSummary(false)"
      />
    </template>
  </section>
</template>

<style scoped>
.report-page { min-width: 0; }
.report-page-state {
  display: grid;
  justify-items: start;
  gap: 8px;
  padding: 24px;
  border: 1px solid var(--df-stone-200);
  border-radius: var(--df-radius-2xl);
  color: var(--df-stone-500);
  background: var(--df-surface);
  box-shadow: var(--df-shadow-sm);
}
.report-page-state strong { color: var(--df-ink); font-size: 16px; }
.report-page-state p { margin: 0; font-size: 13px; line-height: 1.7; }
.report-page-state a,
.report-page-state button {
  min-height: 34px;
  padding: 7px 12px;
  border: 1px solid var(--df-stone-200);
  border-radius: var(--df-radius-lg);
  color: var(--df-stone-700);
  background: var(--df-surface);
  text-decoration: none;
}
.report-page-notice {
  margin: 0 0 12px;
  padding: 10px 12px;
  border: 1px solid var(--df-amber-200);
  border-radius: var(--df-radius-xl);
  color: var(--df-amber-900);
  background: var(--df-gold-light);
  font-size: 12px;
  line-height: 1.6;
}
</style>
