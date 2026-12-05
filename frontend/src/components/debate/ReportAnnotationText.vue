<script setup lang="ts">
import { computed } from 'vue'
import type { AnnotationCategory, AnnotationItem } from '../../types/api'
import { ANNOTATION_STYLES, buildAnnotationView } from '../../debate/annotations'
import SafeMarkdown from '../SafeMarkdown.vue'

export type ReportAnnotationCategory = 'strength' | 'fallacy' | 'evidence' | 'ai_weakness' | 'ai_threat' | 'possible_logic_gap' | 'insufficient_support' | 'unclear_scope'

export interface ReportAnnotation {
  id: string
  message_id?: string
  category: ReportAnnotationCategory
  label: string
  quote: string
  start_cp: number | null
  end_cp: number | null
  reason: string
  improvement: string
}

const props = withDefaults(defineProps<{ content: string; items?: ReportAnnotation[]; showMarkers?: boolean; selectedId?: string | null }>(), {
  items: () => [],
  showMarkers: true,
  selectedId: null,
})
const emit = defineEmits<{ select: [annotation: ReportAnnotation] }>()

function toItem(item: ReportAnnotation): AnnotationItem {
  return {
    category: item.category,
    label: item.label,
    reason: item.reason,
    improvement: item.improvement,
    anchor: {
      message_id: item.id,
      quote: item.quote,
      start_cp: item.start_cp,
      end_cp: item.end_cp,
      resolved: item.start_cp !== null && item.end_cp !== null,
    },
    turn_no: 1,
    role: 'user',
  }
}

const sourceItems = computed(() => (props.items ?? []).map(toItem))
const originals = computed(() => new Map((props.items ?? []).map(item => [item.id, item])))
const view = computed(() => buildAnnotationView(props.content, sourceItems.value))

function styleClass(category: AnnotationCategory) {
  return ANNOTATION_STYLES[category]?.className ?? 'unknown'
}

function originalFor(item: AnnotationItem) {
  return originals.value.get(item.anchor.message_id) ?? props.items?.[0]
}

function isSelectedSegment(items: AnnotationItem[]) {
  if (!props.selectedId) return false
  return items.some(item => originalFor(item)?.id === props.selectedId)
}

/** 首尾独立换行不进入标记背景；原文与锚点坐标保持不变。 */
function markerTextParts(text: string) {
  const lead = /^\n+/.exec(text)?.[0] ?? ''
  const rest = text.slice(lead.length)
  const trail = /\n+$/.exec(rest)?.[0] ?? ''
  return { lead, core: rest.slice(0, rest.length - trail.length), trail }
}
</script>

<template>
  <span class="report-annotated-text" :data-markers="showMarkers === false ? 'off' : 'on'">
    <template v-for="segment in view.segments" :key="segment.key">
      <template v-if="showMarkers !== false && segment.items.length && markerTextParts(segment.text).core">
        <span v-if="markerTextParts(segment.text).lead"><SafeMarkdown :content="markerTextParts(segment.text).lead" inline /></span>
        <span
          class="annotation-mark"
          :class="[...segment.items.map(item => `annotation-${styleClass(item.category)}`), { 'is-selected': isSelectedSegment(segment.items) }]"
          :data-annotation-id="originalFor(segment.items[0]!)?.id"
          :aria-current="isSelectedSegment(segment.items) ? 'true' : undefined"
          role="button"
          tabindex="0"
          :aria-label="`批注：${segment.items.map(item => ANNOTATION_STYLES[item.category]?.label ?? item.label).join('、')}`"
          @click="emit('select', originalFor(segment.items[0]!)!)"
          @keydown.enter.prevent="emit('select', originalFor(segment.items[0]!)!)"
        ><SafeMarkdown :content="markerTextParts(segment.text).core" inline /></span>
        <span v-if="markerTextParts(segment.text).trail"><SafeMarkdown :content="markerTextParts(segment.text).trail" inline /></span>
      </template>
      <span v-else><SafeMarkdown :content="segment.text" inline /></span>
    </template>
    <span v-if="showMarkers !== false && view.pending.length" class="annotation-pending" role="status">
      原文待核对：{{ view.pending.map(item => item.anchor.quote).join('、') }}
    </span>
  </span>
</template>

<style scoped>
.report-annotated-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.annotation-mark {
  padding: 1px 2px;
  border-radius: 3px;
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
  cursor: pointer;
  text-decoration-thickness: 2px;
  text-underline-offset: 2px;
}
.annotation-mark:focus { outline: 3px solid rgb(201 59 43 / 0.35); outline-offset: 2px; }
.annotation-mark.is-selected {
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--df-ink) 32%, transparent);
  font-weight: 600;
}
.annotation-strength { background: rgb(15 118 110 / 0.12); text-decoration: underline; text-decoration-color: #0f766e; }
.annotation-strength.is-selected { background: rgb(15 118 110 / 0.24); box-shadow: 0 0 0 2px rgb(15 118 110 / 0.45); }
.annotation-fallacy { background: rgb(201 59 43 / 0.12); text-decoration: underline dashed #c93b2b; }
.annotation-fallacy.is-selected { background: rgb(201 59 43 / 0.22); box-shadow: 0 0 0 2px rgb(201 59 43 / 0.45); }
.annotation-evidence { background: rgb(180 138 62 / 0.16); text-decoration: underline dotted #b48a3e; }
.annotation-evidence.is-selected { background: rgb(180 138 62 / 0.28); box-shadow: 0 0 0 2px rgb(180 138 62 / 0.5); }
.annotation-ai-weakness { background: rgb(124 58 237 / 0.12); text-decoration: underline dashed #7c3aed; }
.annotation-ai-weakness.is-selected { background: rgb(124 58 237 / 0.24); box-shadow: 0 0 0 2px rgb(124 58 237 / 0.45); }
.annotation-ai-threat { background: rgb(29 78 216 / 0.12); text-decoration: underline #1d4ed8; }
.annotation-ai-threat.is-selected { background: rgb(29 78 216 / 0.22); box-shadow: 0 0 0 2px rgb(29 78 216 / 0.45); }
.annotation-logic-gap, .annotation-support, .annotation-scope { text-decoration: underline dashed #c93b2b; }
.annotation-pending { display: block; margin-top: 6px; color: #a86b00; font-size: 12px; }
</style>
