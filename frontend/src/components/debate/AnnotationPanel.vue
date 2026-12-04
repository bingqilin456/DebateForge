<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { Alert, Button } from '@arco-design/web-vue'
import { ApiError } from '../../api/client'
import type { AnnotationApi } from '../../api/annotations'
import type { AnnotationBatch, AnnotationItem, DebateDetail } from '../../types/api'
import { ANNOTATION_STYLES, annotationEntryKey, projectAnnotations, type AnnotationStyle } from '../../debate/annotations'
import ArenaIcon from './ArenaIcon.vue'
import SafeMarkdown from '../SafeMarkdown.vue'
import { GENERATION_POLL_BUDGET_MS, GENERATION_POLL_INTERVAL_MS } from '../../shared/limits'

/**
 * 竞技场 AI 教练的批注详情与索引。
 *
 * 职责边界：
 * - 正式发言由消息流渲染，侧栏只展示选中的引用、诊断和索引。
 * - 工作台控制显示；隐藏面板时仍读取批注并追踪新批次。
 * - 有新一轮完成或仍有批次在生成时做有限 GET 轮询；切换会话或卸载立即清理定时器与版本，
 *   绝不自动 POST、不自动补做。
 * - 选中状态与正文定位由工作台协调。
 */

const props = defineProps<{
  detail: DebateDetail
  api: AnnotationApi
  disabled?: boolean
  /**
   * Neon 竞技场的受控选中态。
   *
   * 省略时保留旧的独立面板协议：条目可展开、`messageItems` 可被消息流读取，
   * 便于训练赛之外的既有调用方继续工作。显式传入 null/key 时使用竞技场的
   * “正文选中 -> 单条检查器”交互。
   */
  selectedKey?: string | null
  /** 兼容旧调用方的只读开关；该面板本身不复制正文，因此值不影响请求。 */
  showMarkers?: boolean
}>()

const emit = defineEmits<{
  locate: [key: string]
  'select-key': [key: string]
  'items-change': [items: Map<string, AnnotationItem[]>]
}>()

const batches = ref<AnnotationBatch[]>([])
const loading = ref(false)
const loadError = ref('')
const notice = ref('')
const retrying = ref<string | null>(null)
const detailElement = ref<HTMLElement | null>(null)
const expanded = ref<Set<string>>(new Set())
const focusedKey = ref<string | null>(null)
const collapsedInspector = ref(false)
const entryElements = new Map<string, HTMLElement>()
let active = true
let versionToken = 0
let pollTimer: ReturnType<typeof setTimeout> | undefined
let pollSince = 0
let observedRounds = props.detail.debate.completed_rounds
let awaitingFreshBatch = false

const completedBatches = computed(() => batches.value.filter(batch => batch.status === 'completed'))
const generatingBatches = computed(() => batches.value.filter(batch => batch.status === 'generating'))
const retryableBatches = computed(() => batches.value.filter(batch => batch.status === 'not_started' || batch.status === 'failed'))
const hasAnyBatch = computed(() => batches.value.length > 0)

/** 已完成的条目按引用消息聚合，供正式消息流取用。 */
const itemsByMessage = computed(() => {
  const map = new Map<string, AnnotationItem[]>()
  for (const batch of completedBatches.value) {
    for (const item of batch.items) {
      const list = map.get(item.anchor.message_id) ?? []
      list.push(item)
      map.set(item.anchor.message_id, list)
    }
  }
  return map
})

const entries = computed(() => completedBatches.value.flatMap(batch => batch.items))
const legacyMode = computed(() => props.selectedKey === undefined)
const currentItem = computed(() => entries.value.find(item => annotationEntryKey(item) === props.selectedKey) ?? entries.value.at(-1))
const canLocate = computed(() => {
  const item = currentItem.value
  if (!item) return false
  const message = props.detail.turns.flatMap(turn => turn.messages).find(message => message.id === item.anchor.message_id)
  return Boolean(message && projectAnnotations(message.content, [item]).resolved.length)
})
const actionTitles: Record<string, string> = {
  strength: '进阶升华示范',
  fallacy: '修复改写示范',
  evidence: '论据补充建议',
  'ai-weakness': '精准反击话术',
  'ai-threat': '防守拆招策略',
}

function styleOf(item: AnnotationItem): AnnotationStyle {
  return ANNOTATION_STYLES[item.category]
}

/** 仅影响展示文案，不改动锚点坐标与回读校验。 */
function displayQuote(quote: string) {
  return quote.trim()
}

function messageItems(messageId: string): AnnotationItem[] {
  return itemsByMessage.value.get(messageId) ?? []
}

function isExpanded(key: string) {
  return expanded.value.has(key)
}

function toggle(item: AnnotationItem) {
  const key = annotationEntryKey(item)
  const next = new Set(expanded.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expanded.value = next
}

function activateItem(item: AnnotationItem) {
  const key = annotationEntryKey(item)
  collapsedInspector.value = currentItem.value === item && !collapsedInspector.value
  emit('select-key', key)
}

function registerEntry(key: string, element: Element | null) {
  if (!element) {
    entryElements.delete(key)
    return
  }
  entryElements.set(key, element as HTMLElement)
}

function onDetailFocus(key: string) {
  focusedKey.value = key
}

function onDetailBlur(key: string) {
  if (focusedKey.value === key) focusedKey.value = null
}

/**
 * 兼容两种调用方式。
 *
 * 旧面板用条目键在组件内展开并聚焦解释；Neon 竞技场已经由父组件维护
 * selectedKey，只需把焦点移到当前检查器。条件分支只存在于这条兼容边界。
 */
async function focusFromMarker(keys: string[] = []) {
  if (legacyMode.value && keys.length) {
    const next = new Set(expanded.value)
    for (const key of keys) next.add(key)
    expanded.value = next
    await nextTick()
    for (const key of keys) {
      const element = entryElements.get(key)
      if (!element) continue
      element.scrollIntoView?.({ block: 'nearest' })
      element.focus?.()
      return
    }
    return
  }
  await nextTick()
  detailElement.value?.scrollIntoView?.({ block: 'nearest' })
  detailElement.value?.focus({ preventScroll: true })
}

function stopPolling() {
  clearTimeout(pollTimer)
  pollTimer = undefined
}

/**
 * 新轮次已提交但后台尚未认领时也短期查询，到达预算即停止。
 * 只发 GET，不触发任何写操作。
 */
function schedulePolling() {
  stopPolling()
  if (!active || (!awaitingFreshBatch && !generatingBatches.value.length)) return
  if (Date.now() - pollSince >= GENERATION_POLL_BUDGET_MS) return
  pollTimer = setTimeout(() => { void load() }, GENERATION_POLL_INTERVAL_MS)
}

async function load() {
  if (!active) return
  const token = ++versionToken
  loading.value = true
  loadError.value = ''
  if (!pollSince) pollSince = Date.now()
  try {
    const result = await props.api.list(props.detail.debate.id)
    if (!active || token !== versionToken) return
    batches.value = result.items
    emit('items-change', new Map(itemsByMessage.value))
    if (awaitingFreshBatch && result.items.some(batch =>
      batch.round_no === observedRounds && batch.status !== 'not_started',
    )) awaitingFreshBatch = false
    schedulePolling()
  } catch (error) {
    if (!active || token !== versionToken) return
    loadError.value = error instanceof ApiError ? error.message : '批注读取失败，请手动重试。'
  } finally {
    if (active && token === versionToken) loading.value = false
  }
}

/**
 * 手动补做：唯一允许的写入口。
 * 服务端约束"最多一次"，成功后再次点击只读回已存结果。
 */
async function retry(batch: AnnotationBatch) {
  if (props.disabled || retrying.value) return
  retrying.value = batch.turn_id
  notice.value = ''
  let failureNotice = ''
  try {
    const updated = await props.api.retry(props.detail.debate.id, batch.turn_id, batch.attempt_version)
    if (!active) return
    batches.value = batches.value.map(current => current.turn_id === updated.turn_id ? updated : current)
    if (updated.status === 'generating') {
      notice.value = '批注正在生成，可以继续发言。'
      pollSince = Date.now()
      schedulePolling()
    } else if (updated.status === 'failed') {
      notice.value = '批注仍未完成，本场辩论不受影响。'
    }
  } catch (error) {
    if (!active) return
    // 版本冲突等失败只重新读取，不自行换版本重发。
    failureNotice = error instanceof ApiError ? error.message : '补做失败，请稍后手动重试。'
    notice.value = failureNotice
    await load()
    if (active && failureNotice) notice.value = failureNotice
  } finally {
    if (active) retrying.value = null
  }
}

// 会话切换：清空状态、定时器与版本，随后重读。
watch(() => props.detail.debate.id, () => {
  versionToken++
  stopPolling()
  batches.value = []
  notice.value = ''
  expanded.value = new Set()
  focusedKey.value = null
  collapsedInspector.value = false
  entryElements.clear()
  pollSince = 0
  observedRounds = props.detail.debate.completed_rounds
  awaitingFreshBatch = false
  void load()
}, { immediate: true })

// 完成轮数增加（新一轮提交成功）时立即重读，让场中批注跟上来。
watch(() => props.detail.debate.completed_rounds, rounds => {
  if (rounds === observedRounds) return
  awaitingFreshBatch = rounds > observedRounds
  observedRounds = rounds
  pollSince = 0
  void load()
})

watch(() => props.selectedKey, () => {
  collapsedInspector.value = false
})

onUnmounted(() => {
  active = false
  versionToken++
  stopPolling()
  entryElements.clear()
})

defineExpose({ load, messageItems, focusFromMarker })
</script>

<template>
  <div class="annotation-panel" data-annotation-panel :aria-busy="loading">
    <section class="annotation-card" aria-label="原文批注解释">
      <div class="annotation-heading">
        <h3><ArenaIcon name="highlighter" :size="14" />行内精准批注</h3>
        <span>{{ entries.length }} 条批注</span>
      </div>
      <p v-if="loading && !hasAnyBatch" role="status">正在读取批注…</p>
      <Alert v-else-if="loadError" type="error" :title="loadError" role="alert">
        <Button size="small" data-annotation-reload :disabled="disabled" @click="load">重试读取</Button>
      </Alert>
      <p v-else-if="notice" role="status">{{ notice }}</p>
      <p v-if="!loadError && generatingBatches.length" role="status">批注分析中，不阻塞发言。</p>
      <p v-if="!loading && !loadError && !entries.length">发送发言后，系统会自动对双方辩词进行逐句逻辑扫描。点击带下划线的片段可查看诊断。</p>

      <!-- not_started / failed 都给出可执行的手动补做入口。 -->
      <div v-for="batch in loadError ? [] : retryableBatches" :key="`pending-${batch.turn_id}`" class="pending-block" :data-annotation-pending="batch.round_no">
        <p v-if="batch.status === 'not_started'">第 {{ batch.round_no }} 轮批注尚未开始，可手动补做。</p>
        <p v-else>第 {{ batch.round_no }} 轮批注未完成（错误码：{{ batch.error_code ?? 'unknown' }}）。辩论与保存不受影响。</p>
        <Button
          size="small"
          data-annotation-retry
          :disabled="disabled || Boolean(retrying)"
          :loading="retrying === batch.turn_id"
          @click="retry(batch)"
        >
          手动补做批注
        </Button>
      </div>

      <template v-if="legacyMode">
        <div v-for="batch in completedBatches" :key="`legacy-${batch.turn_id}`" class="round-block" :data-annotation-round="batch.round_no">
          <h4>第 {{ batch.round_no }} 轮<span class="count">批注 {{ batch.items.length }} 条</span></h4>
          <p v-if="batch.items.length === 0" class="empty" role="status">本次没有批注，这不代表没有问题。</p>
          <ul v-else class="legacy-annotation-list">
            <li v-for="item in batch.items" :key="annotationEntryKey(item)">
              <button
                type="button"
                class="annotation-entry"
                :class="`tone-${styleOf(item).className}`"
                :data-annotation-entry="annotationEntryKey(item)"
                :aria-expanded="isExpanded(annotationEntryKey(item))"
                @click="toggle(item)"
              >
                <span class="annotation-badge">{{ styleOf(item).label }} · {{ item.label }}</span>
                <span class="entry-label">{{ item.anchor.quote }}</span>
                <span>{{ isExpanded(annotationEntryKey(item)) ? '收起' : '展开' }}</span>
              </button>
              <div
                v-if="isExpanded(annotationEntryKey(item))"
                :ref="element => registerEntry(annotationEntryKey(item), element as Element | null)"
                class="annotation-detail legacy-detail"
                :class="{ 'is-focused': focusedKey === annotationEntryKey(item) }"
                :data-annotation-detail="annotationEntryKey(item)"
                tabindex="-1"
                @focus="onDetailFocus(annotationEntryKey(item))"
                @blur="onDetailBlur(annotationEntryKey(item))"
              >
                <section class="annotation-section quote-section">
                  <div class="quote-heading">
                    <h5>原文定位</h5>
                    <button v-if="item.anchor.resolved" type="button" class="quote-locate-link" title="定位原文" @click="emit('locate', annotationEntryKey(item))">
                      定位原文 ↗
                    </button>
                  </div>
                  <blockquote>
                    <button v-if="item.anchor.resolved" type="button" class="quote-locate-button" title="定位原文" @click="emit('locate', annotationEntryKey(item))">
                      <SafeMarkdown :content="`“${displayQuote(item.anchor.quote)}”`" inline />
                    </button>
                    <template v-else>“{{ displayQuote(item.anchor.quote) }}”</template>
                  </blockquote>
                </section>
                <section class="annotation-section diagnosis-section">
                  <h5>诊断分析</h5>
                  <div class="annotation-copy"><SafeMarkdown :content="item.reason" /></div>
                </section>
                <section class="annotation-section action-section">
                  <h5>{{ actionTitles[styleOf(item).className] ?? '策略建议' }}</h5>
                  <div class="annotation-copy"><SafeMarkdown :content="item.improvement" /></div>
                </section>
                <p v-if="!item.anchor.resolved" class="pending" role="status">
                  原文待核对：该引用在原文中不唯一、位置与保存坐标不一致，或当前浏览器无法判定字素边界，因此不高亮。
                </p>
              </div>
            </li>
          </ul>
        </div>
        <p v-if="!loading && !loadError && !hasAnyBatch" class="empty" role="status">本场暂无批注记录。</p>
      </template>

      <div
        v-else-if="currentItem"
        ref="detailElement"
        class="annotation-detail"
        :class="`tone-${styleOf(currentItem).className}`"
        :data-annotation-detail="annotationEntryKey(currentItem)"
        tabindex="-1"
      >
        <div class="annotation-meta">
          <span class="annotation-badge">[{{ styleOf(currentItem).label }}] {{ currentItem.label }}</span>
          <span>第 {{ currentItem.turn_no }} 轮 · {{ currentItem.role === 'user' ? '我方' : 'AI 对手' }}</span>
        </div>
        <section class="annotation-section quote-section">
          <div class="quote-heading">
            <h5>原文定位</h5>
            <button v-if="currentItem.anchor.resolved" type="button" class="quote-locate-link" title="定位原文" @click="emit('locate', annotationEntryKey(currentItem))">
              定位原文 ↗
            </button>
          </div>
          <blockquote>
            <button v-if="currentItem.anchor.resolved" type="button" class="quote-locate-button" title="定位原文" @click="emit('locate', annotationEntryKey(currentItem))">
              <SafeMarkdown :content="`“${displayQuote(currentItem.anchor.quote)}”`" inline />
            </button>
            <template v-else>“{{ displayQuote(currentItem.anchor.quote) }}”</template>
          </blockquote>
        </section>
        <section class="annotation-section diagnosis-section">
          <h5>诊断分析</h5>
          <div class="annotation-copy"><SafeMarkdown :content="currentItem.reason" /></div>
        </section>
        <section class="annotation-section action-section">
          <h5>{{ actionTitles[styleOf(currentItem).className] ?? '策略建议' }}</h5>
          <div class="annotation-copy"><SafeMarkdown :content="currentItem.improvement" /></div>
        </section>
        <p v-if="!canLocate" class="pending" role="status">原文待核对，暂时无法定位。</p>
      </div>
    </section>

    <slot />

    <section v-if="!legacyMode" class="coach-index">
      <h3>本场批注索引</h3>
      <p v-if="!entries.length">暂无批注记录</p>
      <ul v-for="batch in completedBatches" :key="batch.turn_id" :data-annotation-round="batch.round_no">
        <li v-for="item in batch.items" :key="annotationEntryKey(item)">
          <button
            type="button"
            class="annotation-entry"
            :class="`tone-${styleOf(item).className}`"
            :data-annotation-entry="annotationEntryKey(item)"
            :aria-pressed="currentItem === item"
            :aria-expanded="currentItem === item && !collapsedInspector"
            @click="activateItem(item)"
          >
            <i aria-hidden="true"></i>
            <span class="annotation-badge">{{ styleOf(item).label }}</span>
            <span class="entry-label" :title="item.label">[R{{ batch.round_no }}] {{ item.label }}</span>
          </button>
        </li>
        <li v-if="!batch.items.length" class="empty-round">第 {{ batch.round_no }} 轮暂无批注</li>
      </ul>
    </section>
  </div>
</template>

<style scoped src="./arena-annotation-colors.css"></style>
<style scoped>
.annotation-panel { display: grid; gap: 16px; font-size: 12px; }
.annotation-card { display: grid; gap: 10px; padding: 16px; border: 1px solid var(--df-stone-200); border-radius: 12px; background: var(--df-inset-bg); }
.annotation-heading, .annotation-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--df-stone-500); font-size: 11px; line-height: 16px; }
.annotation-heading h3, .coach-index h3 { margin: 0; color: var(--df-ink); font-size: 12px; line-height: 16px; font-weight: 600; }
.annotation-heading h3 { display: flex; align-items: center; gap: 6px; color: var(--df-stone-700); }
.annotation-heading svg { color: var(--df-gold); }
.annotation-card p { margin: 0; color: var(--df-stone-500); font-size: 12px; line-height: 1.625; overflow-wrap: anywhere; }
.annotation-detail { display: grid; gap: 8px; min-width: 0; padding: 10px; border: 1px solid color-mix(in srgb, var(--tone-dot, var(--df-stone-400)) 32%, var(--df-stone-200)); border-radius: 12px; background: var(--df-surface); box-shadow: 0 0 0 2px color-mix(in srgb, var(--tone-bg, var(--df-stone-100)) 45%, transparent); }
.annotation-meta > :last-child { flex: none; }
.annotation-badge { font-weight: 600; }
.annotation-section { display: grid; gap: 5px; min-width: 0; padding: 10px 12px; border: 1px solid var(--df-stone-200); border-radius: 10px; }
.annotation-section h5 { margin: 0; color: var(--df-stone-500); font-size: 11px; line-height: 1.45; font-weight: 700; letter-spacing: .04em; }
.annotation-section p, .annotation-copy { margin: 0; color: var(--df-stone-700); font-size: 12px; line-height: 1.7; overflow-wrap: anywhere; }
.annotation-copy :deep(.safe-markdown) { color: inherit; font: inherit; }
.quote-section { border-left: 3px solid var(--tone-dot, var(--df-gold)); background: var(--df-inset-bg); }
.quote-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.quote-heading h5 { margin: 0; }
.quote-section blockquote { margin: 0; color: var(--df-ink); font-size: 12px; line-height: 1.7; font-style: italic; overflow-wrap: anywhere; }
.diagnosis-section { background: var(--df-surface); }
.action-section { border-color: var(--tone-border, var(--df-stone-200)); background: color-mix(in srgb, var(--tone-bg, var(--df-inset-bg)) var(--tone-action-alpha, 70%), transparent); }
.action-section h5 { color: var(--tone-action, var(--df-ink)); }
.quote-locate-button { display: block; width: 100%; min-height: 36px; padding: 8px 10px; border: 1px solid transparent; border-radius: 8px; color: inherit; background: transparent; font: inherit; text-align: left; transition: border-color .15s, background-color .15s; }
.quote-locate-button:hover, .quote-locate-button:focus-visible { border-color: var(--tone-border, var(--df-stone-200)); outline: 0; background: color-mix(in srgb, var(--tone-bg, var(--df-paper)) 46%, transparent); }
.quote-locate-button:focus-visible { outline: 2px solid var(--tone-dot, var(--df-pro)); outline-offset: 2px; }
.quote-locate-link { flex: none; padding: 2px 8px; border: 1px solid var(--tone-border, var(--df-stone-200)); border-radius: 999px; color: var(--tone-action, var(--df-stone-500)); background: color-mix(in srgb, var(--tone-bg, var(--df-stone-100)) 80%, transparent); font: 700 11px/1.5 var(--df-font-body); white-space: nowrap; transition: border-color .15s, background-color .15s; }
.quote-locate-link:hover { border-color: var(--tone-dot, var(--df-stone-400)); color: var(--tone-action, var(--df-ink)); background: var(--df-surface); }
.quote-locate-link:focus-visible { outline: 2px solid var(--tone-dot, var(--df-pro)); outline-offset: 2px; }
.annotation-detail .pending { color: var(--df-amber-800); }
.coach-index { display: grid; gap: 8px; padding-top: 8px; border-top: 1px solid var(--df-stone-100); }
.coach-index ul { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.coach-index p { margin: 0; color: var(--df-stone-500); font-style: italic; }
.empty-round { color: var(--df-stone-500); }
.annotation-entry { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 32px; padding: 7px 10px; border: 0; border-radius: 8px; color: var(--df-stone-600); background: transparent; font: 400 12px/16px var(--df-font-body); text-align: left; }
.annotation-entry:hover { background: var(--df-stone-50); }
.annotation-entry:focus-visible { outline: 2px solid var(--tone-dot, var(--df-pro)); outline-offset: -2px; }
.annotation-entry[aria-pressed='true'] { color: var(--df-ink); background: var(--df-stone-100); font-weight: 600; }
.annotation-entry i { flex: 0 0 8px; height: 8px; border-radius: 50%; background: var(--tone-dot); }
.annotation-entry .annotation-badge { flex: none; padding-inline: 6px; font-size: 11px; font-weight: 400; }
.entry-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pending-block { display: grid; justify-items: start; gap: 8px; }
.pending-block :deep([data-annotation-retry]) { height: 30px; padding: 0 12px; border-radius: 999px; border-color: var(--df-stone-200); color: var(--df-stone-700); background: var(--df-surface); font-size: 12px; font-weight: 600; }
.pending-block :deep([data-annotation-retry]:hover) { border-color: var(--df-pro); color: var(--df-pro); background: var(--df-pro-light); }
.round-block { display: grid; gap: 8px; }
.round-block h4 { display: flex; justify-content: space-between; gap: 8px; margin: 0; color: var(--df-ink); font-size: 12px; }
.round-block .count, .round-block .empty { color: var(--df-stone-500); font-size: 11px; font-weight: 400; }
.legacy-annotation-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.legacy-detail p { margin: 0; color: var(--df-stone-600); line-height: 1.625; }
.legacy-detail.is-focused { border-color: color-mix(in srgb, var(--tone-dot, var(--df-pro)) 48%, var(--df-stone-200)); box-shadow: 0 0 0 2px color-mix(in srgb, var(--tone-bg, var(--df-pro-light)) 60%, transparent); }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
</style>
