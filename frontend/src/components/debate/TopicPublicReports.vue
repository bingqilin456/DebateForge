<script setup lang="ts">
import { ref, watch } from 'vue'
import { Modal } from '@arco-design/web-vue'
import { listPublicReports, publicReportLink, type PublicReportSummary } from '../../api/publicReports'

const props = defineProps<{ topicId: string; topicTitle: string }>()
const expanded = ref(false)
const items = ref<PublicReportSummary[]>([])
const page = ref(1)
const total = ref(0)
const loading = ref(false)
const error = ref(false)
const pageSize = 10
const viewVersion = ref(0)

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
          <a :href="publicReportLink(item.id)">{{ item.title }}</a>
          <small>{{ new Date(item.published_at).toLocaleString() }}</small>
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
.report-list ul { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.report-list li { display: grid; gap: 3px; padding: 10px 12px; border: 1px solid var(--df-stone-200); border-radius: 12px; background: var(--df-stone-50); }
.report-list li a { color: var(--df-ink); font: 600 13px/1.5 var(--df-font-serif); text-decoration: none; overflow-wrap: anywhere; }
.report-list li a:hover { color: var(--df-pro); text-decoration: underline; }
.report-list li small { color: var(--df-stone-500); font-size: 11px; }
.inline-action { padding: 0; border: 0; color: var(--df-pro); background: transparent; font: 600 12px/1.5 var(--df-font-body); }
.report-pager { display: flex; align-items: center; justify-content: flex-end; gap: 8px; color: var(--df-stone-500); font-size: 12px; }
.report-pager button { min-height: 32px; padding: 5px 12px; border: 1px solid var(--df-stone-200); border-radius: 9px; color: var(--df-stone-700); background: white; font: 600 12px/16px var(--df-font-body); }
.report-pager button:hover:not(:disabled) { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-pro-light); }
.report-pager button:disabled { opacity: .45; }
:global(.neon-report-modal .arco-modal) { border-radius: 16px; border: 1px solid var(--df-stone-200); box-shadow: var(--df-shadow-xl); }
:global(.neon-report-modal .arco-modal-header) { padding: 18px 20px 8px; }
:global(.neon-report-modal .arco-modal-content) { padding: 12px 20px 20px; }
</style>
