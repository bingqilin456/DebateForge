<script setup lang="ts">
import { ref, watch } from 'vue'
import { Modal } from '@arco-design/web-vue'
import { listPublicReports, publicReportLink, type PublicReportSummary } from '../../api/publicReports'
import type { ProfileIdentity } from '../../api/profile'
import ProfileAvatar from '../ProfileAvatar.vue'

const props = defineProps<{ topicId: string; topicTitle: string }>()
const expanded = ref(false)
const items = ref<PublicReportSummary[]>([])
const page = ref(1)
const total = ref(0)
const loading = ref(false)
const error = ref(false)
const pageSize = 10
const viewVersion = ref(0)

const difficultyLabels: Record<string, string> = { beginner: '入门', varsity: '校队', national: '国赛级' }
const outcomeLabels: Record<string, string> = { win: '胜', loss: '负', draw: '平' }

function authorIdentity(item: PublicReportSummary): ProfileIdentity {
  const name = item.author_name?.trim() ?? ''
  const seal = item.author_seal?.trim() || [...(name || '辩')][0] || '辩'
  return { nickname: name || '匿名辩手', avatar_kind: 'seal', avatar_seal: seal.slice(0, 2), avatar_image: '' }
}

function difficultyLabel(item: PublicReportSummary) {
  return item.difficulty ? difficultyLabels[item.difficulty] ?? item.difficulty : '难度待补'
}

function stanceLabel(item: PublicReportSummary) {
  return item.user_stance === 'pro' ? '正方' : item.user_stance === 'con' ? '反方' : '持方待补'
}

function outcomeLabel(item: PublicReportSummary) {
  if (!item.outcome) return ''
  const score = item.user_total != null && item.assistant_total != null
    ? ` ${item.user_total} : ${item.assistant_total}` : ''
  return `${outcomeLabels[item.outcome] ?? item.outcome}${score}`
}

function publishedLabel(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '发布时间待补' : date.toLocaleString()
}

watch(() => props.topicId, () => { page.value = 1; viewVersion.value++ })
watch([expanded, page, viewVersion], async ([open, selectedPage], _, onCleanup) => {
  if (!open) return
  let active = true
  onCleanup(() => { active = false })
  items.value = []
  loading.value = true
  error.value = false
  try {
    const data = await listPublicReports({ topicId: props.topicId, page: selectedPage, pageSize })
    if (active) {
      items.value = data.items
      total.value = data.total
    }
  } catch {
    if (active) error.value = true
  } finally {
    if (active) loading.value = false
  }
})
</script>

<template>
  <button type="button" class="past-reports" @click="expanded = true">
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M12 7v5l4 2" />
    </svg>
    <span>往期公开复盘</span>
  </button>
  <Modal :visible="expanded" :title="`往期公开复盘 · ${topicTitle}`" modal-class="neon-report-modal"
    width="min(560px, calc(100vw - 24px))" :footer="false" @cancel="expanded = false">
    <div class="report-list">
      <p v-if="loading" class="report-state" role="status">正在读取公开复盘…</p>
      <p v-else-if="error" class="report-state" role="status">暂时无法读取。<button type="button" class="inline-action" @click="viewVersion++">重试</button></p>
      <p v-else-if="!items.length" class="report-state">暂无公开复盘。</p>
      <ul v-else>
        <li v-for="item in items" :key="item.id">
          <a class="report-entry" :href="publicReportLink(item.id)" :aria-label="`查看复盘 · ${item.title}`">
            <ProfileAvatar :profile="authorIdentity(item)" size="rank" :seed="item.author_id || item.id" />
            <div class="report-entry-body">
              <div class="report-entry-head">
                <strong class="report-entry-author">{{ item.author_name?.trim() || authorIdentity(item).nickname }}</strong>
                <span class="badge difficulty">{{ difficultyLabel(item) }}</span>
              </div>
              <p class="report-entry-title">{{ item.title }}</p>
              <div class="report-entry-tags">
                <span v-if="item.user_stance" class="tag stance">持{{ stanceLabel(item) }}</span>
                <span v-if="item.opponent_name" class="tag opponent">AI · {{ item.opponent_name }}</span>
                <span v-if="item.outcome" class="tag outcome" :data-outcome="item.outcome">{{ outcomeLabel(item) }}</span>
              </div>
              <time class="report-entry-time" :datetime="item.published_at">{{ publishedLabel(item.published_at) }}</time>
            </div>
            <span class="report-entry-cta" aria-hidden="true">查看复盘 →</span>
          </a>
        </li>
      </ul>
      <div v-if="(page > 1 || total > pageSize) && !error" class="report-pager">
        <button type="button" :disabled="page <= 1 || loading" @click="page--">上一页</button>
        <span>第 {{ page }} 页</span>
        <button type="button" :disabled="page * pageSize >= total || loading" @click="page++">下一页</button>
      </div>
    </div>
  </Modal>
</template>

<style scoped>
.past-reports { display: inline-flex; align-items: center; justify-content: center; gap: 6px; cursor: pointer; transition: color .15s, background-color .15s, border-color .15s; }
.past-reports svg { flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.report-list { display: grid; gap: 12px; }
.report-state { margin: 0; color: var(--df-stone-500); font-size: 12px; line-height: 1.6; }
.report-list ul { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
.report-list li { display: grid; }
.report-entry { display: flex; align-items: flex-start; gap: 12px; padding: 14px; border: 1px solid var(--df-stone-200); border-radius: 12px; color: var(--df-ink); background: var(--df-stone-50); text-decoration: none; transition: border-color .15s, background-color .15s, box-shadow .15s; }
.report-entry:hover { border-color: var(--df-stone-300); background: var(--df-surface); box-shadow: var(--df-shadow-sm); }
.report-entry-body { display: grid; flex: 1; gap: 4px; min-width: 0; }
.report-entry-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.report-entry-author { font: 700 13px/1.4 var(--df-font-body); overflow-wrap: anywhere; }
.badge { padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; line-height: 18px; }
.badge.difficulty { color: var(--df-con); background: var(--df-con-light); border: 1px solid var(--df-blue-200); }
.report-entry-title { margin: 0; color: var(--df-ink); font: 600 14px/1.55 var(--df-font-serif); overflow-wrap: anywhere; }
.report-entry-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.tag { padding: 1px 7px; border-radius: 6px; font-size: 11px; font-weight: 600; line-height: 18px; }
.tag.stance { color: var(--df-pro); background: var(--df-pro-light); }
.tag.opponent { color: var(--df-stone-600); background: var(--df-inset-bg); border: 1px solid var(--df-stone-200); }
.tag.outcome { color: var(--df-stone-600); background: var(--df-inset-bg); border: 1px solid var(--df-stone-200); }
.tag.outcome[data-outcome='win'] { color: var(--df-jade); background: var(--df-jade-light); border-color: var(--df-teal-200); }
.tag.outcome[data-outcome='loss'] { color: var(--df-pro); background: var(--df-pro-light); border-color: var(--df-red-200); }
.tag.outcome[data-outcome='draw'] { color: var(--df-amber-800); background: var(--df-gold-light); border-color: var(--df-amber-200); }
.report-entry-time { color: var(--df-stone-500); font-size: 11px; line-height: 1.5; font-variant-numeric: tabular-nums; }
.report-entry-cta { flex: none; align-self: center; color: var(--df-pro); font: 600 12px/1.4 var(--df-font-body); white-space: nowrap; }
.report-entry:hover .report-entry-cta { text-decoration: underline; }
.inline-action { padding: 0; border: 0; color: var(--df-pro); background: transparent; font: 600 12px/1.5 var(--df-font-body); }
.report-pager { display: flex; align-items: center; justify-content: flex-end; gap: 8px; color: var(--df-stone-500); font-size: 12px; }
.report-pager button { min-height: 32px; padding: 5px 12px; border: 1px solid var(--df-stone-200); border-radius: 9px; color: var(--df-stone-700); background: var(--df-surface); font: 600 12px/16px var(--df-font-body); }
.report-pager button:hover:not(:disabled) { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-pro-light); }
.report-pager button:disabled { opacity: .45; }
:global(.neon-report-modal .arco-modal) { border-radius: var(--df-card-radius); border: 1px solid var(--df-card-border); background: var(--df-card-bg); box-shadow: var(--df-shadow-xl); }
:global(.neon-report-modal .arco-modal-header) { padding: 18px 20px 12px; border-bottom: 1px solid var(--df-stone-100); }
:global(.neon-report-modal .arco-modal-content) { padding: 16px 20px 22px; }
</style>
