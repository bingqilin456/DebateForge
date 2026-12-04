<script setup lang="ts">
import { computed } from 'vue'
import type { AnnotationItem } from '../../types/api'
import { ANNOTATION_STYLES, annotationEntryKey, buildAnnotationView, type AnnotatedSegment } from '../../debate/annotations'
import SafeMarkdown from '../SafeMarkdown.vue'

/**
 * 在正式消息原文上渲染批注标记。
 *
 * - 先按码点回读校验坐标，再判定字素端点；不可信的条目只进入"原文待核对"。
 * - 重叠区间由纯函数切分成无重叠文本段，同段多条批注共用一个入口。
 * - 颜色与线型总是与文字标签同时出现，颜色不单独承载语义。
 * - 这里只渲染这一条消息自己的原文，绝不复制第二份内容到侧栏。
 */

const props = defineProps<{
  content: string
  items: AnnotationItem[]
  /** 关闭场中展示时仍渲染完整原文，只是不产生标记入口。 */
  showMarkers: boolean
  selectedKey?: string | null
}>()

const emit = defineEmits<{
  /** 回传该段全部条目键与元素自身，供父组件做精确定位（不拼 CSS 选择器）。 */
  select: [keys: string[], element: HTMLElement]
}>()

const view = computed(() => buildAnnotationView(props.content, props.items))

function styleOf(item: AnnotationItem) {
  return ANNOTATION_STYLES[item.category]
}

function classes(segment: AnnotatedSegment) {
  const selected = segment.items.find(item => annotationEntryKey(item) === props.selectedKey)
  const style = styleOf(selected ?? segment.items[0]!)
  return [`marker-${style.className}`, { 'is-selected': Boolean(selected) }]
}

/** 可访问名称：类别标签是语义载体，颜色与线型只是辅助。 */
function entryLabel(segment: AnnotatedSegment) {
  return `批注：${segment.items.map(item => item.label.trim() || styleOf(item).label).join('、')}`
}

/** 该段全部条目键；仅用于比较与查找，不进入选择器。 */
function entryKeys(segment: AnnotatedSegment) {
  return segment.items.map(item => annotationEntryKey(item))
}

/**
 * 首尾独立换行不进入标记背景，避免上一段末尾出现小色块。
 * 只拆分展示文本，不修改原文与锚点坐标。
 */
function markerTextParts(segment: AnnotatedSegment) {
  const text = segment.text
  const lead = /^\n+/.exec(text)?.[0] ?? ''
  const rest = text.slice(lead.length)
  const trail = /\n+$/.exec(rest)?.[0] ?? ''
  return { lead, core: rest.slice(0, rest.length - trail.length), trail }
}

function select(segment: AnnotatedSegment, event: Event) {
  const element = event.currentTarget as HTMLElement | null
  if (!element) return
  emit('select', entryKeys(segment), element)
}
</script>

<template>
  <span class="annotated-text" :data-annotation-markers="showMarkers ? 'on' : 'off'">
    <template v-for="segment in view.segments" :key="segment.key">
      <template v-if="showMarkers && segment.items.length && markerTextParts(segment).core">
        <span v-if="markerTextParts(segment).lead"><SafeMarkdown :content="markerTextParts(segment).lead" inline /></span>
        <span
          role="button" tabindex="0"
          class="marker"
          :class="classes(segment)"
          :aria-label="entryLabel(segment)"
          :aria-pressed="Boolean(selectedKey && entryKeys(segment).includes(selectedKey))"
          :data-annotation-markers-entry="segment.key"
          :data-annotation-keys="entryKeys(segment).join('\u0001')"
          @click="select(segment, $event)"
          @keydown.enter.prevent="select(segment, $event)"
          @keydown.space.prevent
          @keyup.space.prevent="select(segment, $event)"
        ><SafeMarkdown :content="markerTextParts(segment).core" inline /></span>
        <span v-if="markerTextParts(segment).trail"><SafeMarkdown :content="markerTextParts(segment).trail" inline /></span>
      </template>
      <span v-else><SafeMarkdown :content="segment.text" inline /></span>
    </template>
  </span>
  <span v-if="showMarkers && view.pending.length" class="pending" role="status">
    原文待核对：{{ view.pending.map(item => item.anchor.quote).join('、') }}（位置不唯一或与保存坐标不一致，因此不高亮）
  </span>
</template>

<style scoped>
.annotated-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.marker {
  position: relative;
  padding: 1px 2px;
  border-bottom: 2px var(--mark-line, solid) var(--mark-color);
  border-radius: 3px;
  background: rgb(var(--mark-rgb) / var(--mark-opacity, .12));
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
  cursor: pointer;
  transition: background-color .18s ease;
}
.marker:hover { background: rgb(var(--mark-rgb) / var(--mark-hover, .24)); }
.marker.is-selected {
  padding: 1px 3px;
  border-radius: 3px;
  background: var(--mark-color);
  color: #fff;
  border-bottom-color: var(--mark-dark);
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
  font-weight: 600;
}
.marker:focus-visible { outline: 2px solid var(--df-ink); outline-offset: 2px; }
.marker-strength { --mark-rgb: 15 118 110; --mark-color: var(--df-jade); --mark-dark: #064e3b; }
.marker-fallacy { --mark-rgb: 201 59 43; --mark-color: var(--df-pro); --mark-dark: var(--df-red-900); --mark-line: dashed; }
.marker-evidence { --mark-rgb: 180 138 62; --mark-color: var(--df-gold); --mark-dark: var(--df-amber-900); --mark-line: dotted; --mark-opacity: .16; --mark-hover: .28; --mark-ring: .32; }
.marker-ai-weakness { --mark-rgb: 124 58 237; --mark-color: var(--df-violet-600); --mark-dark: var(--df-violet-900); --mark-line: dashed; --mark-ring: .3; }
.marker-ai-threat { --mark-rgb: 29 78 216; --mark-color: var(--df-con); --mark-dark: var(--df-blue-900); --mark-ring: .3; }
@media (prefers-reduced-motion: reduce) { .marker { transition: none; } }
.pending { display: block; margin: 6px 0 0; font-size: 13px; color: var(--app-warning-text, #a86b00); }
</style>
