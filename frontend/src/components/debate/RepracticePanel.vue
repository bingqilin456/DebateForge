<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { Button, Modal } from '@arco-design/web-vue'
import { createRepracticeApi } from '../../api/repractice'
import { ApiError, type ApiClient } from '../../api/client'
import type { RepracticeRequest, RepracticeVersion } from '../../types/api'
import ReportAnnotationText, { type ReportAnnotation } from './ReportAnnotationText.vue'
import { USER_CONTENT_MAX_CHARS } from '../../shared/limits'
import ArenaIcon from './ArenaIcon.vue'
import SafeMarkdown from '../SafeMarkdown.vue'

const props = defineProps<{ client: ApiClient; debateId: string }>()
const api = createRepracticeApi(props.client, props.debateId)
const items = ref<RepracticeVersion[]>([])
const REVISIONS_PER_PAGE = 5
type Target = Omit<RepracticeRequest, 'client_request_id' | 'rewrite'>
const target = ref<Target | null>(null)
const notes = ref<ReportAnnotation[]>([])
const selectedNote = ref<ReportAnnotation | null>(null)
const pending = ref<RepracticeRequest | null>(null)
const draft = ref('')
const input = ref<HTMLTextAreaElement | null>(null)
const busy = ref(false)
const notice = ref('')
const modalOpen = ref(false)
const revisionPage = ref(1)
const expandedId = ref<string | null>(null)
let initialized = false
const canSubmit = computed(() => draft.value.trim() && [...draft.value].length <= USER_CONTENT_MAX_CHARS)
const revisionItems = computed(() => [...items.value].sort((left, right) =>
  right.attempt_version - left.attempt_version || right.id.localeCompare(left.id, undefined, { numeric: true }),
))
const revisionPageCount = computed(() => Math.max(1, Math.ceil(revisionItems.value.length / REVISIONS_PER_PAGE)))
const pagedRevisionItems = computed(() => {
  const start = (revisionPage.value - 1) * REVISIONS_PER_PAGE
  return revisionItems.value.slice(start, start + REVISIONS_PER_PAGE)
})

async function prepare(value: Target, annotations: ReportAnnotation[] = []) {
  if (busy.value) return
  target.value = value
  notes.value = annotations
  selectedNote.value = annotations[0] ?? null
  draft.value = value.quote
  notice.value = ''
  modalOpen.value = true
  await nextTick()
  input.value?.focus()
}

async function load() {
  try {
    items.value = await api.list()
    revisionPage.value = Math.min(Math.max(revisionPage.value, 1), revisionPageCount.value)
    if (!initialized) {
      expandedId.value = revisionItems.value[0]?.id ?? null
      initialized = true
    } else if (expandedId.value && !revisionItems.value.some(item => item.id === expandedId.value)) {
      expandedId.value = null
    }
  } catch (error) {
    notice.value = error instanceof ApiError ? error.message : '重练记录读取失败。'
  }
}

function closeEditor() {
  if (busy.value || pending.value) return
  modalOpen.value = false
  target.value = null
  draft.value = ''
  selectedNote.value = null
  notice.value = ''
}

async function save(previous?: RepracticeVersion) {
  if (busy.value || (!previous && (!target.value || !canSubmit.value))) return
  if (!previous && !pending.value && draft.value.trim() === target.value?.quote.trim()) {
    notice.value = '请先修改原句，再提交重评。'
    return
  }
  busy.value = true
  notice.value = ''
  let saved: RepracticeVersion | null = null
  try {
    if (previous) {
      saved = await api.retry(previous)
    } else if (target.value) {
      pending.value ??= { ...target.value, client_request_id: crypto.randomUUID(), rewrite: draft.value }
      saved = await api.submit(pending.value)
      pending.value = null
      draft.value = ''
      target.value = null
      modalOpen.value = false
    }
  } catch (error) {
    if (error instanceof ApiError && error.status && error.status < 500) pending.value = null
    notice.value = error instanceof ApiError ? error.message : '操作未确认，请查询记录或重新发送原请求。'
  } finally {
    await load()
    if (saved) {
      revisionPage.value = 1
      expandedId.value = saved.id
    }
    busy.value = false
  }
}

function scoreBadge(item: RepracticeVersion) {
  const before = item.feedback.before_score
  const after = item.feedback.after_score
  if (typeof before === 'number' && typeof after === 'number') {
    const delta = after - before
    return `${delta > 0 ? '+' : ''}${delta} 参考分`
  }
  if (typeof after === 'number') return `${after} 参考分`
  return '反馈已保存'
}

function statusLabel(status: RepracticeVersion['status']) {
  if (status === 'completed') return '已重评'
  if (status === 'failed') return '反馈失败'
  return '反馈生成中'
}

function toggleRevision(item: RepracticeVersion) {
  expandedId.value = expandedId.value === item.id ? null : item.id
}

function goToRevisionPage(page: number) {
  const next = Math.min(Math.max(page, 1), revisionPageCount.value)
  if (next === revisionPage.value) return
  revisionPage.value = next
  expandedId.value = null
}

onMounted(load)
defineExpose({ prepare })
</script>

<template>
  <section class="training-repractice" :class="{ 'has-history': revisionItems.length }" aria-label="局部重练" data-training-repractice>
    <div v-if="notice && !target" class="revision-notice" role="status">{{ notice }}</div>

    <div v-if="revisionItems.length" class="revision-history">
      <div class="revision-history-heading">
        <h4><ArenaIcon name="history" :size="15" />修订对比记录</h4>
        <span>{{ revisionItems.length }} 次改写 · 最新在前</span>
      </div>
      <article
        v-for="item in pagedRevisionItems"
        :key="item.id"
        class="revision-card"
        :class="{ 'is-expanded': expandedId === item.id }"
        :data-training-repractice-item="item.id"
        :data-repractice-version="item.attempt_version"
      >
        <button
          type="button"
          class="revision-summary"
          :aria-expanded="expandedId === item.id"
          :aria-controls="`revision-body-${item.id}`"
          data-repractice-toggle
          @click="toggleRevision(item)"
        >
          <span class="revision-summary-main">
            <strong>改写版本 {{ item.attempt_version }}</strong>
            <span class="revision-status" :class="`is-${item.status}`">{{ statusLabel(item.status) }}</span>
          </span>
          <span class="revision-summary-side">
            <span class="score-badge">{{ scoreBadge(item) }}</span>
            <ArenaIcon class="revision-chevron" name="chevron-down" :size="14" />
          </span>
        </button>
        <div v-if="expandedId === item.id" :id="`revision-body-${item.id}`" class="revision-body" data-repractice-body>
          <div class="compare-grid">
            <div class="compare-panel original">
              <span>原话</span>
              <SafeMarkdown :content="item.quote || '原始原话未保存'" />
            </div>
            <div class="compare-panel rewrite">
              <span>改写</span>
              <SafeMarkdown :content="item.rewrite" />
            </div>
          </div>
          <template v-if="item.status === 'completed'">
            <div class="revision-feedback">
              <div class="revision-feedback-row"><strong>变化</strong><SafeMarkdown :content="item.feedback.change" /></div>
              <div class="revision-feedback-row"><strong>理由</strong><SafeMarkdown :content="item.feedback.reason" /></div>
              <div v-if="item.feedback.new_problem" class="revision-feedback-row"><strong>仍需留意</strong><SafeMarkdown :content="item.feedback.new_problem" /></div>
            </div>
          </template>
          <template v-else-if="item.status === 'failed'">
            <p class="revision-failed">反馈生成失败，改写已保存。</p>
            <div><Button size="small" :disabled="busy" @click="save(item)">重试反馈</Button></div>
          </template>
          <template v-else>
            <div><Button size="small" :disabled="busy" @click="load">查询反馈</Button></div>
          </template>
        </div>
      </article>
      <nav v-if="revisionPageCount > 1" class="revision-pagination" aria-label="修订记录分页" data-repractice-pagination>
        <button type="button" :disabled="revisionPage === 1" aria-label="上一页修订" @click="goToRevisionPage(revisionPage - 1)">‹</button>
        <button
          v-for="page in revisionPageCount"
          :key="page"
          type="button"
          :class="{ active: revisionPage === page }"
          :aria-current="revisionPage === page ? 'page' : undefined"
          :data-repractice-page="page"
          @click="goToRevisionPage(page)"
        >{{ page }}</button>
        <button type="button" :disabled="revisionPage === revisionPageCount" aria-label="下一页修订" @click="goToRevisionPage(revisionPage + 1)">›</button>
      </nav>
    </div>

    <Modal
      :visible="modalOpen"
      :render-to-body="false"
      :footer="false"
      :closable="!busy && !pending"
      :mask-closable="!busy && !pending"
      align-center
      width="min(720px, calc(100vw - 24px))"
      modal-class="neon-repractice-modal"
      @cancel="closeEditor"
    >
      <template #title>
        <span class="revision-modal-title"><ArenaIcon name="pencil" :size="17" />修订并重评</span>
      </template>
      <form v-if="target" class="revision-modal" data-repractice-modal @submit.prevent="save()">
        <div class="revision-context">
          <span class="context-label">带批注的原话</span>
          <blockquote><ReportAnnotationText :content="target.quote" :items="notes" @select="selectedNote = $event" /></blockquote>
        </div>
        <div v-if="selectedNote" class="revision-note">
          <div><strong>{{ selectedNote.label }}</strong><span>选中批注</span></div>
          <p>{{ selectedNote.reason }}</p>
          <p v-if="selectedNote.improvement">{{ selectedNote.improvement }}</p>
        </div>
        <div class="revision-goal">
          <ArenaIcon name="wand-2" :size="14" />
          <span>改写目标</span>
          <p>{{ target.goal }}</p>
        </div>
        <label class="revision-editor">
          <span>改写原句 <small>{{ [...draft].length }} / {{ USER_CONTENT_MAX_CHARS }}</small></span>
          <textarea ref="input" v-model="draft" :readonly="busy || Boolean(pending)" rows="5" placeholder="保留原本主张，让论点和理由更清楚。" />
        </label>
        <p v-if="notice" class="revision-modal-notice" role="status">{{ notice }}</p>
        <div class="revision-actions">
          <button type="button" class="revision-cancel" :disabled="busy || Boolean(pending)" @click="closeEditor">取消</button>
          <button type="submit" class="revision-submit" :disabled="!canSubmit || busy">
            <ArenaIcon name="send" :size="13" />{{ busy ? '正在提交…' : pending ? '重发原请求' : '提交重评' }}
          </button>
        </div>
      </form>
    </Modal>
  </section>
</template>

<style scoped>
.training-repractice { display: grid; min-width: 0; gap: 14px; font-variant-numeric: tabular-nums; }
.training-repractice.has-history { padding: 20px; border: 1px solid var(--df-card-border); border-radius: var(--df-card-radius); background: var(--df-card-bg); box-shadow: var(--df-card-shadow); }
.revision-history { display: grid; min-width: 0; gap: 12px; }
.revision-history-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.revision-history-heading h4 { display: inline-flex; align-items: center; gap: 6px; margin: 0; color: var(--df-ink); font-size: 14px; }
.revision-history-heading h4 .arena-icon { color: var(--df-jade); }
.revision-history-heading span { color: var(--df-stone-400); font-size: 12px; font-variant-numeric: tabular-nums; }
.revision-card { min-width: 0; overflow: hidden; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); transition: border-color .15s, box-shadow .15s; }
.revision-card.is-expanded { border-color: var(--df-stone-300); background: var(--df-surface); box-shadow: var(--df-shadow-sm); }
.revision-summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; padding: 12px 14px; border: 0; color: inherit; background: transparent; text-align: left; cursor: pointer; }
.revision-summary:hover { background: color-mix(in srgb, var(--df-stone-50) 82%, transparent); }
.revision-summary-main, .revision-summary-side { display: flex; align-items: center; gap: 8px; min-width: 0; }
.revision-summary-main strong { color: var(--df-ink); font-size: 13px; white-space: nowrap; }
.revision-summary-side { flex: none; }
.revision-chevron { color: var(--df-stone-400); transition: transform .18s ease; }
.revision-card.is-expanded .revision-chevron { transform: rotate(180deg); }
.revision-body { display: grid; gap: 12px; padding: 14px; border-top: 1px solid var(--df-stone-100); }
.revision-status, .score-badge { padding: 2px 8px; border-radius: var(--df-radius-pill); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; }
.revision-status, .score-badge { white-space: nowrap; }
.revision-status { color: var(--df-stone-600); background: var(--df-stone-100); }
.revision-status.is-completed { color: var(--df-jade); background: var(--df-jade-light); }
.revision-status.is-failed { color: var(--df-pro); background: var(--df-pro-light); }
.score-badge { color: var(--df-jade); background: var(--df-jade-light); }
.compare-grid { display: grid; gap: 10px; }
.compare-panel { min-width: 0; max-height: 240px; padding: 12px; overflow-y: auto; scrollbar-gutter: stable; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-surface); }
.compare-panel > span { display: block; margin-bottom: 5px; color: var(--df-stone-500); font-size: 11px; font-weight: 700; letter-spacing: .04em; }
.compare-panel :deep(.safe-markdown) { color: var(--df-ink); font-size: 13px; line-height: 1.75; overflow-wrap: anywhere; }
.compare-panel.rewrite { border-color: var(--df-teal-200); background: color-mix(in srgb, var(--df-jade-light) 70%, transparent); }
.compare-panel.rewrite > span { color: var(--df-jade); }
.compare-panel::-webkit-scrollbar { width: 5px; }
.compare-panel::-webkit-scrollbar-thumb { border-radius: 999px; background: var(--df-scroll-thumb); }
.revision-feedback { display: grid; gap: 8px; padding: 12px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); }
.revision-feedback-row { display: grid; grid-template-columns: 64px minmax(0, 1fr); align-items: start; gap: 8px; }
.revision-feedback-row strong { color: var(--df-ink); font-size: 12px; line-height: 1.75; }
.revision-feedback-row :deep(.safe-markdown) { color: var(--df-stone-600); font-size: 12px; line-height: 1.7; }
.revision-failed, .revision-notice { margin: 0; color: var(--df-pro); font-size: 12px; }
.revision-notice { padding: 8px 10px; border-radius: var(--df-inset-radius); background: var(--df-pro-light); }
.revision-pagination { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; padding-top: 12px; border-top: 1px solid var(--df-stone-100); }
.revision-pagination button { display: grid; place-items: center; min-width: 30px; height: 30px; padding: 0 9px; border: 1px solid var(--df-stone-200); border-radius: 9px; color: var(--df-stone-600); background: var(--df-surface); font: 600 12px/1 var(--df-font-body); font-variant-numeric: tabular-nums; }
.revision-pagination button:hover:not(:disabled) { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-pro-light); }
.revision-pagination button.active { border-color: var(--df-ink); color: var(--df-surface); background: var(--df-ink); }
.revision-pagination button:disabled { cursor: not-allowed; opacity: .4; }
.revision-modal-title { display: inline-flex; align-items: center; gap: 7px; color: var(--df-ink); font: 700 18px/1.4 var(--df-font-serif); }
.revision-modal-title .arena-icon { color: var(--df-pro); }
.revision-modal { display: grid; gap: 13px; }
.revision-context { padding: 13px; border: 1px solid var(--df-inset-border); border-radius: var(--df-inset-radius); background: var(--df-inset-bg); }
.context-label { color: var(--df-stone-500); font-size: 11px; font-weight: 700; letter-spacing: .06em; }
.revision-context blockquote { margin: 7px 0 0; color: var(--df-ink); font-size: 13px; line-height: 1.8; }
.revision-note { padding: 11px; border: 1px solid var(--df-teal-200); border-radius: var(--df-inset-radius); color: var(--df-jade); background: var(--df-jade-light); }
.revision-note > div { display: flex; align-items: center; gap: 7px; }
.revision-note strong { font-size: 13px; }
.revision-note span { color: inherit; font-size: 11px; opacity: .78; }
.revision-note p { margin: 5px 0 0; color: inherit; font-size: 12px; line-height: 1.65; }
.revision-goal { display: grid; grid-template-columns: auto auto minmax(0, 1fr); align-items: start; gap: 6px; padding: 10px 11px; border: 1px solid var(--df-amber-200); border-radius: var(--df-inset-radius); color: var(--df-amber-900); background: var(--df-gold-light); }
.revision-goal span { font-size: 12px; font-weight: 600; }
.revision-goal p { margin: 0; color: inherit; font-size: 12px; line-height: 1.65; overflow-wrap: anywhere; }
.revision-editor { display: grid; gap: 6px; color: var(--df-stone-700); font-size: 12px; font-weight: 600; }
.revision-editor small { float: right; color: var(--df-stone-400); font-size: 11px; font-weight: 400; font-variant-numeric: tabular-nums; }
.revision-editor textarea { width: 100%; padding: 12px; border: 1px solid var(--df-stone-300); border-radius: 12px; color: var(--df-ink); background: var(--df-surface); font: 400 13px/1.75 var(--df-font-body); outline: 0; resize: vertical; }
.revision-editor textarea:focus { border-color: var(--df-pro); box-shadow: 0 0 0 2px rgb(201 59 43 / .14); }
.revision-modal-notice { margin: 0; color: var(--df-pro); font-size: 12px; }
.revision-actions { display: flex; justify-content: flex-end; gap: 8px; }
.revision-cancel, .revision-submit { min-height: 34px; padding: 7px 14px; border-radius: 10px; font-size: 12px; font-weight: 600; }
.revision-cancel { border: 1px solid var(--df-stone-200); color: var(--df-stone-600); background: var(--df-surface); }
.revision-submit { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--df-pro); color: var(--df-surface); background: var(--df-pro); }
.revision-submit:disabled { opacity: .55; }

@media (min-width: 640px) {
  .compare-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (prefers-reduced-motion: reduce) {
  .revision-chevron { transition: none; }
}

/* 暗夜模式：分页激活与展开态避免近白块。 */
:global(:root[data-theme='dark']) .revision-pagination button.active {
  border-color: #5a534d;
  color: var(--df-ink);
  background: #2c2925;
}
:global(:root[data-theme='dark']) .revision-card.is-expanded {
  border-color: #5a534d;
  background: var(--df-stone-100);
}
</style>

<style>
.neon-repractice-modal { border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-2xl); box-shadow: var(--df-shadow-xl); }
.neon-repractice-modal .arco-modal-header { border-bottom: 1px solid var(--df-stone-100); }
.neon-repractice-modal .arco-modal-content { padding: 18px 20px 20px; }
</style>
