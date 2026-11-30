<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { ApiClient } from '../../api/client'
import { changeReviewSharing, getReviewSharing, ownReportMarkdownURL, publicReportLink } from '../../api/publicReports'
import ArenaIcon from './ArenaIcon.vue'

const props = defineProps<{ client: ApiClient; debateId: string; compact?: boolean }>()
const shareId = ref<string | null>(null)
const busy = ref(false)
const ready = ref(false)
const note = ref('')
const dialogError = ref('')
const confirmOpen = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
let active = true

function ask() {
  confirmOpen.value = true
}

async function change(action: 'prompt' | 'publish' | 'withdraw', manual = false) {
  if (busy.value) return
  busy.value = true
  note.value = ''
  dialogError.value = ''
  try {
    const state = await changeReviewSharing(props.client, props.debateId, action)
    if (!active) return
    shareId.value = state.share_id
    if (state.show_prompt || (manual && !state.share_id)) ask()
    if (action !== 'prompt') {
      clearTimeout(timer)
      confirmOpen.value = false
      note.value = action === 'publish' ? '复盘已公开，可在热门榜查看。' : '已撤回公开，原链接已失效。'
    }
  } catch {
    if (active) {
      const message = action === 'prompt' ? '暂时无法读取公开状态，可稍后手动重试。' : '操作未确认，请重新打开复盘查看公开状态。'
      if (confirmOpen.value) dialogError.value = message
      else note.value = message
    }
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  try {
    const state = await getReviewSharing(props.client, props.debateId)
    if (!active) return
    shareId.value = state.share_id
    ready.value = true
    if (!state.prompt_handled) timer = setTimeout(() => { void change('prompt') }, 12_000)
  } catch {
    if (active) {
      ready.value = true
      note.value = '暂时无法读取公开状态。'
    }
  }
})

onBeforeUnmount(() => {
  active = false
  clearTimeout(timer)
})
</script>

<template>
  <section class="sharing" :class="{ 'sharing-compact': compact }" aria-label="复盘分享">
    <template v-if="ready">
      <a v-if="shareId && !compact" class="public-link" :href="publicReportLink(shareId)" target="_blank" rel="noopener">查看公开复盘</a>
      <button v-if="shareId" type="button" class="sharing-button action-jade" :disabled="busy" data-report-withdraw @click="change('withdraw')">
        <ArenaIcon name="globe" :size="14" />撤回公开
      </button>
      <button v-else type="button" class="sharing-button action-jade" :disabled="busy" data-report-publish @click="change('prompt', true)">
        <ArenaIcon name="globe" :size="14" />公开复盘到热门榜
      </button>
    </template>
    <button v-else type="button" class="sharing-button action-jade" disabled data-report-publish>
      <ArenaIcon name="globe" :size="14" />公开复盘到热门榜
    </button>
    <a class="sharing-button action-ink" :href="ownReportMarkdownURL(debateId)" data-report-export download="siyige-review.md">
      <ArenaIcon name="download" :size="14" />导出复盘报告 (.md)
    </a>
    <p v-if="note" class="sharing-note" role="status">{{ note }}</p>
  </section>

  <div v-if="confirmOpen" class="sharing-backdrop" data-share-confirm role="dialog" aria-modal="true" aria-labelledby="share-confirm-title">
    <section class="sharing-dialog">
      <div class="dialog-icon"><ArenaIcon name="globe" :size="20" /></div>
      <div class="dialog-copy">
        <span>公开复盘</span>
        <h3 id="share-confirm-title">公开这场复盘？</h3>
        <p>公开后，其他人可以阅读并导出这场的辩题、辩词、已保存的裁决、评语和批注。你随时可以撤回公开。</p>
      </div>
      <p v-if="dialogError" class="dialog-error" role="alert">{{ dialogError }}</p>
      <div class="dialog-actions">
        <button type="button" class="dialog-cancel" :disabled="busy" @click="confirmOpen = false">保留私密</button>
        <button type="button" class="dialog-publish" :disabled="busy" @click="change('publish')">
          <ArenaIcon name="globe" :size="13" />{{ busy ? '正在公开…' : '确认公开' }}
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.sharing { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 16px 0; padding: 12px 14px; border: 1px solid var(--app-border); border-radius: var(--app-radius-panel); background: var(--app-surface); }
.sharing-compact { display: contents; margin: 0; padding: 0; border: 0; background: transparent; }
.sharing-button, .public-link { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; height: 36px; padding: 0 14px; border-radius: 12px; font-size: 12px; font-weight: 600; text-decoration: none; white-space: nowrap; }
.sharing-button.action-jade { border: 1px solid var(--df-teal-200); color: var(--df-jade); background: var(--df-jade-light); }
.sharing-button.action-ink { border: 1px solid var(--df-ink); color: var(--df-surface); background: var(--df-ink); box-shadow: var(--df-shadow-sm); }
.sharing-button.action-ink:hover { background: var(--df-stone-800); }
.sharing-note { flex: 1 1 100%; margin: 0; color: var(--df-stone-500); font-size: 11px; }
.sharing-compact .sharing-note { order: 10; flex-basis: 100%; }
.public-link { order: -1; color: var(--df-jade); background: transparent; }
.sharing-backdrop { position: fixed; inset: 0; z-index: var(--df-z-overlay); display: grid; place-items: center; padding: 16px; background: rgb(0 0 0 / .45); backdrop-filter: blur(3px); }
.sharing-dialog { position: relative; width: min(448px, calc(100vw - 32px)); padding: 22px; border: 1px solid var(--df-stone-200); border-radius: var(--df-radius-2xl); background: var(--df-surface); box-shadow: var(--df-shadow-xl); }
.dialog-icon { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 11px; color: var(--df-jade); background: var(--df-jade-light); }
.dialog-copy { margin-top: 12px; }
.dialog-copy > span { color: var(--df-jade); font-size: 10px; font-weight: 700; letter-spacing: .08em; }
.dialog-copy h3 { margin: 3px 0 7px; color: var(--df-ink); font: 700 19px/1.4 var(--df-font-serif); }
.dialog-copy p { margin: 0; color: var(--df-stone-600); font-size: 13px; line-height: 1.75; }
.dialog-error { margin: 10px 0 0; padding: 8px 10px; border-radius: 9px; color: var(--df-pro); background: var(--df-pro-light); font-size: 11px; }
.dialog-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
.dialog-actions button { min-height: 34px; padding: 7px 13px; border-radius: 10px; font-size: 12px; font-weight: 600; }
.dialog-cancel { border: 1px solid var(--df-stone-200); color: var(--df-stone-600); background: var(--df-surface); }
.dialog-publish { display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--df-jade); color: var(--df-surface); background: var(--df-jade); }

@media (max-width: 767px) {
  .report-action, .sharing-compact .sharing-button { flex: 1 1 100%; }
}
</style>
