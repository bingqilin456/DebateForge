<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { Button, Modal } from '@arco-design/web-vue'
import { createRepracticeApi } from '../../api/repractice'
import { ApiError, type ApiClient } from '../../api/client'
import type { RepracticeRequest, RepracticeVersion } from '../../types/api'
import ReportAnnotationText, { type ReportAnnotation } from './ReportAnnotationText.vue'
import { USER_CONTENT_MAX_CHARS } from '../../shared/limits'
import ArenaIcon from './ArenaIcon.vue'

const props = defineProps<{ client: ApiClient; debateId: string }>()
const api = createRepracticeApi(props.client, props.debateId)
const items = ref<RepracticeVersion[]>([])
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
const canSubmit = computed(() => draft.value.trim() && [...draft.value].length <= USER_CONTENT_MAX_CHARS)
const revisionItems = computed(() => items.value)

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
  try {
    if (previous) {
      await api.retry(previous)
    } else if (target.value) {
      pending.value ??= { ...target.value, client_request_id: crypto.randomUUID(), rewrite: draft.value }
      await api.submit(pending.value)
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

onMounted(load)
defineExpose({ prepare })
</script>

<template>
  <section class="training-repractice" aria-label="局部重练">
    <div v-if="notice && !target" class="revision-notice" role="status">{{ notice }}</div>

    <div v-if="revisionItems.length" class="revision-history">
      <div class="revision-history-heading">
        <h4><ArenaIcon name="history" :size="15" />修订对比记录</h4>
        <span>{{ revisionItems.length }} 次改写</span>
      </div>
      <article v-for="item in revisionItems" :key="item.id" class="revision-card" data-training-repractice-item>
        <header>
          <div>
            <strong>改写版本 {{ item.id }}</strong>
            <span class="revision-status" :class="`is-${item.status}`">{{ statusLabel(item.status) }}</span>
          </div>
          <span class="score-badge">{{ scoreBadge(item) }}</span>
        </header>
        <div class="compare-grid">
          <div class="compare-panel original">
            <span>原话</span>
            <p>{{ item.quote || '原始原话未保存' }}</p>
          </div>
          <div class="compare-panel rewrite">
            <span>改写</span>
            <p>{{ item.rewrite }}</p>
          </div>
        </div>
        <template v-if="item.status === 'completed'">
          <div class="revision-feedback">
            <p><strong>变化</strong>{{ item.feedback.change }}</p>
            <p><strong>理由</strong>{{ item.feedback.reason }}</p>
            <p v-if="item.feedback.new_problem"><strong>仍需留意</strong>{{ item.feedback.new_problem }}</p>
          </div>
        </template>
        <template v-else-if="item.status === 'failed'">
          <p class="revision-failed">反馈生成失败，改写已保存。</p>
          <Button size="small" :disabled="busy" @click="save(item)">重试反馈</Button>
        </template>
        <template v-else>
          <Button size="small" :disabled="busy" @click="load">查询反馈</Button>
        </template>
      </article>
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
.training-repractice { display: grid; gap: 14px; margin-top: 4px; }
.revision-history { display: grid; gap: 10px; padding-top: 12px; border-top: 1px solid var(--df-stone-100); }
.revision-history-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.revision-history-heading h4 { display: inline-flex; align-items: center; gap: 6px; margin: 0; color: var(--df-ink); font-size: 13px; }
.revision-history-heading h4 .arena-icon { color: var(--df-jade); }
.revision-history-heading span { color: var(--df-stone-400); font-size: 11px; }
.revision-card { display: grid; gap: 10px; padding: 13px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-xl); background: var(--df-paper); }
.revision-card > header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.revision-card > header > div { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.revision-card > header strong { color: var(--df-ink); font-size: 12px; }
.revision-status, .score-badge { padding: 2px 8px; border-radius: var(--df-radius-pill); font-size: 10px; font-weight: 600; }
.revision-status { color: var(--df-stone-600); background: var(--df-stone-100); }
.revision-status.is-completed { color: var(--df-jade); background: var(--df-jade-light); }
.revision-status.is-failed { color: var(--df-pro); background: var(--df-pro-light); }
.score-badge { color: var(--df-jade); background: var(--df-jade-light); }
.compare-grid { display: grid; gap: 8px; }
.compare-panel { padding: 10px; border: 1px solid var(--df-stone-200); border-radius: 9px; background: var(--df-surface); }
.compare-panel span { color: var(--df-stone-500); font-size: 10px; font-weight: 600; }
.compare-panel p { margin: 4px 0 0; color: var(--df-ink); font-size: 12px; line-height: 1.7; white-space: pre-wrap; overflow-wrap: anywhere; }
.compare-panel.rewrite { border-color: var(--df-teal-200); background: color-mix(in srgb, var(--df-jade-light) 70%, transparent); }
.compare-panel.rewrite span { color: var(--df-jade); }
.revision-feedback { display: grid; gap: 4px; padding: 10px; border-radius: 9px; background: var(--df-surface); }
.revision-feedback p { margin: 0; color: var(--df-stone-600); font-size: 11px; line-height: 1.65; }
.revision-feedback strong { margin-right: 7px; color: var(--df-ink); font-size: 10px; }
.revision-failed, .revision-notice { margin: 0; color: var(--df-pro); font-size: 12px; }
.revision-notice { padding: 8px 10px; border-radius: 9px; background: var(--df-pro-light); }
.revision-modal-title { display: inline-flex; align-items: center; gap: 7px; color: var(--df-ink); font: 700 18px/1.4 var(--df-font-serif); }
.revision-modal-title .arena-icon { color: var(--df-pro); }
.revision-modal { display: grid; gap: 13px; }
.revision-context { padding: 13px; border: 1px solid var(--df-stone-200); border-radius: 12px; background: var(--df-paper); }
.context-label { color: var(--df-stone-500); font-size: 10px; font-weight: 600; letter-spacing: .06em; }
.revision-context blockquote { margin: 7px 0 0; color: var(--df-ink); font-size: 13px; line-height: 1.8; }
.revision-note { padding: 11px; border: 1px solid var(--df-teal-200); border-radius: 10px; color: var(--df-jade); background: var(--df-jade-light); }
.revision-note > div { display: flex; align-items: center; gap: 7px; }
.revision-note strong { font-size: 12px; }
.revision-note span { color: inherit; font-size: 10px; opacity: .75; }
.revision-note p { margin: 5px 0 0; color: inherit; font-size: 11px; line-height: 1.6; }
.revision-goal { display: grid; grid-template-columns: auto auto minmax(0, 1fr); align-items: start; gap: 6px; padding: 10px 11px; border: 1px solid var(--df-amber-200); border-radius: 10px; color: var(--df-amber-900); background: var(--df-gold-light); }
.revision-goal span { font-size: 11px; font-weight: 600; }
.revision-goal p { margin: 0; color: inherit; font-size: 11px; line-height: 1.6; overflow-wrap: anywhere; }
.revision-editor { display: grid; gap: 6px; color: var(--df-stone-700); font-size: 12px; font-weight: 600; }
.revision-editor small { float: right; color: var(--df-stone-400); font-size: 10px; font-weight: 400; }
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
</style>

<style>
.neon-repractice-modal { border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-2xl); box-shadow: var(--df-shadow-xl); }
.neon-repractice-modal .arco-modal-header { border-bottom: 1px solid var(--df-stone-100); }
.neon-repractice-modal .arco-modal-content { padding: 18px 20px 20px; }
</style>
