<script setup lang="ts">
import { Button } from '@arco-design/web-vue'
import type { SummaryStatus } from '../../api/debate'

defineProps<{
  summary: SummaryStatus
  busy?: boolean
  canRetry?: boolean
  canStart?: boolean
}>()

const emit = defineEmits<{
  retry: []
  start: []
}>()
</script>

<template>
  <section class="summary-panel" aria-label="结构化总结面板" data-summary-panel>
    <div class="summary-header">
      <h3>训练复盘总结</h3>
    </div>

    <div v-if="summary.status === 'not_started'" class="summary-state" role="status">
      <p>辩论已完成，正在准备生成结构化总结…</p>
      <Button v-if="canStart" type="outline" data-start-summary :disabled="busy" @click="emit('start')">
        生成结构化总结
      </Button>
    </div>

    <div v-else-if="summary.status === 'generating'" class="summary-state" role="status">
      <p>正在生成结构化总结（当前尝试 v{{ summary.attempt_version }}），请稍候…</p>
    </div>

    <div v-else-if="summary.status === 'failed'" class="summary-failed" role="alert">
      <p>
        总结生成失败（错误码：{{ summary.error_code }} · 当前版本 v{{ summary.attempt_version }}）。本场辩论记录已完整保存，你可以手动重试总结。
      </p>
      <Button
        type="primary"
        data-retry-summary
        :disabled="busy || !canRetry"
        :loading="busy"
        @click="emit('retry')"
      >
        重试生成总结（v{{ summary.attempt_version }}）
      </Button>
    </div>

    <div v-else-if="summary.status === 'completed'" class="summary-grid" data-summary-completed>
      <section class="summary-group" data-summary-group="strengths">
        <h4>论证优点</h4>
        <ul>
          <li v-for="(item, index) in summary.content.strengths" :key="`strength-${index}`">
            <span class="round-badge">第 {{ item.round_no }} 轮</span>
            <strong class="summary-point">{{ item.point }}</strong>
            <p class="summary-reason">{{ item.reason }}</p>
          </li>
        </ul>
      </section>

      <section class="summary-group" data-summary-group="issues">
        <h4>主要问题</h4>
        <ul>
          <li v-for="(item, index) in summary.content.issues" :key="`issue-${index}`">
            <span class="round-badge">第 {{ item.round_no }} 轮</span>
            <strong class="summary-point">{{ item.point }}</strong>
            <p class="summary-reason">{{ item.reason }}</p>
          </li>
        </ul>
      </section>

      <section class="summary-group" data-summary-group="suggestions">
        <h4>改进建议</h4>
        <ul>
          <li v-for="(item, index) in summary.content.suggestions" :key="`suggestion-${index}`">
            <span class="round-badge">第 {{ item.round_no }} 轮</span>
            <strong class="summary-point">{{ item.action }}</strong>
            <p class="summary-reason">{{ item.example }}</p>
          </li>
        </ul>
      </section>
    </div>
  </section>
</template>

<style scoped>
.summary-panel {
  margin-top: 28px;
  padding: 20px;
  border: 1px solid var(--df-card-border);
  border-radius: var(--df-card-radius);
  background: var(--df-card-bg);
  box-shadow: var(--df-card-shadow);
  font-variant-numeric: tabular-nums;
}
.summary-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--df-stone-100);
}
.summary-header h3 {
  margin: 0;
  color: var(--df-ink);
  font: 700 16px/1.4 var(--df-font-serif);
}
.summary-state p,
.summary-failed p {
  margin: 0 0 12px;
  color: var(--df-stone-600);
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.summary-failed {
  padding: 14px;
  border: 1px solid var(--df-red-200);
  border-radius: var(--df-inset-radius);
  background: var(--df-pro-light);
  color: var(--df-red-700);
}
.summary-grid {
  display: grid;
  gap: 12px;
  align-items: stretch;
}
.summary-group {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: 100%;
  padding: 14px;
  border: 1px solid var(--df-inset-border);
  border-left-width: 3px;
  border-radius: var(--df-inset-radius);
  background: var(--df-surface);
  box-shadow: none;
}
.summary-group h4 {
  margin: 0 0 10px;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: .04em;
  color: var(--df-ink);
}
.summary-group ul {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 10px;
}
.summary-group li {
  padding-top: 9px;
  border-top: 1px dashed var(--df-stone-200);
}
.summary-group li:first-child {
  padding-top: 0;
  border-top: none;
}
.round-badge {
  display: inline-flex;
  align-items: center;
  font-size: 11px;
  font-weight: 600;
  color: var(--df-stone-600);
  background: var(--df-stone-100);
  padding: 2px 8px;
  border-radius: 999px;
  margin-right: 8px;
  font-variant-numeric: tabular-nums;
  vertical-align: 1px;
}
.summary-point {
  color: var(--df-ink);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.summary-reason {
  margin: 6px 0 0;
  color: var(--df-stone-600);
  font-size: 12px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.summary-group[data-summary-group='strengths'] {
  border-left-color: var(--df-jade);
  background: color-mix(in srgb, var(--df-jade-light) 46%, var(--df-surface));
}
.summary-group[data-summary-group='strengths'] h4 { color: var(--df-jade); }
.summary-group[data-summary-group='strengths'] .round-badge { color: var(--df-jade); background: var(--df-jade-light); }
.summary-group[data-summary-group='issues'] {
  border-left-color: var(--df-pro);
  background: color-mix(in srgb, var(--df-pro-light) 46%, var(--df-surface));
}
.summary-group[data-summary-group='issues'] h4 { color: var(--df-pro); }
.summary-group[data-summary-group='issues'] .round-badge { color: var(--df-pro); background: var(--df-pro-light); }
.summary-group[data-summary-group='suggestions'] {
  border-left-color: var(--df-gold);
  background: color-mix(in srgb, var(--df-gold-light) 52%, var(--df-surface));
}
.summary-group[data-summary-group='suggestions'] h4 { color: var(--df-amber-800); }
.summary-group[data-summary-group='suggestions'] .round-badge { color: var(--df-amber-800); background: var(--df-gold-light); }
@media (min-width: 1024px) {
  .summary-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
