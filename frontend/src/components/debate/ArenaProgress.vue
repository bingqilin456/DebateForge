<script setup lang="ts">
import { computed } from 'vue'
import ArenaIcon from './ArenaIcon.vue'

const props = defineProps<{
  ttft?: number | null
  outputRate?: number | null
  alignment?: number | null
  logs?: string[]
  engineLabel?: string
}>()
const timeline = computed(() => [...(props.logs ?? [])].reverse())
</script>

<template>
  <div class="progress-card">
    <div class="progress-heading">
      <strong><ArenaIcon name="sparkles" :size="14" />AI 思辨动态</strong>
      <span class="engine-badge" :title="engineLabel">{{ engineLabel || '本地演示引擎' }}</span>
    </div>
    <div class="progress-log"><i aria-hidden="true"></i><div><slot /></div></div>
  </div>
  <details class="telemetry-card">
    <summary><span><ArenaIcon name="terminal" :size="14" />开发者模式（Eino / SSE 遥测）</span><ArenaIcon name="chevron-down" /></summary>
    <div class="telemetry-data">
      <dl>
        <div><dt>生成速率</dt><dd>{{ outputRate == null ? '暂无计量' : outputRate.toFixed(1) + ' tok/s' }}</dd></div>
        <div><dt>首段延迟 (TTFT)</dt><dd>{{ ttft == null ? '暂无片段' : Math.round(ttft) + ' ms' }}</dd></div>
        <div><dt>当前编排链路</dt><dd>Go → 对辩模型 → SSE → 事务保存</dd></div>
        <div><dt>原文对齐命中率</dt><dd>{{ alignment == null ? '暂无批注' : alignment + '%' }}</dd></div>
      </dl>
      <p>本场完整轨迹（最新在前）</p>
      <ul v-if="timeline.length"><li v-for="(log, index) in timeline" :key="index">{{ log }}</li></ul>
      <p v-else>尚未产生可展示的会话轨迹。</p>
    </div>
  </details>
</template>

<style scoped>
.progress-card, .telemetry-card { border: 1px solid var(--df-stone-200); border-radius: 12px; font-size: 12px; }
.progress-card { display: grid; gap: 12px; padding: 14px; background: rgb(247 246 242 / .7); }
.progress-heading, .progress-heading strong, .telemetry-card summary, .telemetry-card summary span { display: flex; align-items: center; gap: 6px; }
.progress-heading, .telemetry-card summary { justify-content: space-between; }
.progress-heading svg { color: var(--df-pro); }
.progress-heading > span { padding: 2px 8px; border-radius: 999px; color: var(--df-stone-600); background: var(--df-stone-200); font-size: 10px; font-weight: 600; }
.progress-heading > .engine-badge { max-width: 15ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--df-jade); background: var(--df-jade-light); }
.progress-log { display: flex; gap: 8px; max-height: var(--df-progress-max); overflow-y: auto; padding: 8px; border: 1px solid var(--df-stone-100); border-radius: 8px; color: var(--df-stone-600); background: white; }
.progress-log i { flex: 0 0 6px; height: 6px; margin-top: 6px; border-radius: 50%; background: var(--df-emerald-500); }
.telemetry-card { margin-top: 14px; }
.telemetry-card summary { padding: 10px 14px; color: var(--df-stone-600); font-weight: 600; list-style: none; cursor: pointer; }
.telemetry-card summary:hover { background: var(--df-stone-50); }
.telemetry-card summary > svg { color: var(--df-stone-400); }
.telemetry-card[open] summary > svg { transform: rotate(180deg); }
.telemetry-data { margin: 0 12px 12px; padding: 12px; border-radius: 12px; color: var(--df-stone-100); background: var(--df-stone-900); font: 11px/1.5 var(--df-font-mono); }
.telemetry-data dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 0; }
.telemetry-data dl > div { padding: 8px; border-radius: 8px; background: var(--df-stone-800); }
.telemetry-data dt, .telemetry-data p { color: var(--df-stone-400); font-size: 10px; }
.telemetry-data dd { margin: 0; }
.telemetry-data p { margin: 8px 0 0; }
.telemetry-data ul { display: grid; gap: 4px; margin: 6px 0 0; padding: 0; list-style: none; }
.telemetry-data li { padding: 3px 6px; border-radius: 5px; color: var(--df-stone-300); background: rgb(255 255 255 / .04); overflow-wrap: anywhere; }
</style>
