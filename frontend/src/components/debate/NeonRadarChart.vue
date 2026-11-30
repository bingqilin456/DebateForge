<script setup lang="ts">
import { computed } from 'vue'

type Dimension = { title: string; score: number }

const props = withDefaults(defineProps<{
  dimensions: Dimension[]
  opponentScores: number[]
  min?: number
  empty?: boolean
}>(), { min: 50, empty: false })

const center = { x: 300, y: 184 }
const radius = 126
const angles = computed(() => props.dimensions.map((_, index) => index * (2 * Math.PI / props.dimensions.length) - Math.PI / 2))

function point(index: number, score: number) {
  const ratio = Math.max(0, Math.min(1, (score - props.min) / (100 - props.min)))
  return { x: center.x + Math.cos(angles.value[index]) * radius * ratio, y: center.y + Math.sin(angles.value[index]) * radius * ratio }
}

function polygon(scores: number[]) {
  return scores.map((score, index) => {
    const p = point(index, score)
    return `${p.x},${p.y}`
  }).join(' ')
}

const rings = computed(() => props.min === 0 ? [20, 40, 60, 80, 100] : [60, 70, 80, 90, 100])
const axes = computed(() => props.dimensions.map((dimension, index) => {
  const x = center.x + Math.cos(angles.value[index]) * (radius + 34)
  const y = center.y + Math.sin(angles.value[index]) * (radius + 32)
  const anchor = x < center.x - 10 ? 'end' : x > center.x + 10 ? 'start' : 'middle'
  return { ...dimension, x, y, anchor }
}))
const ariaLabel = computed(() => props.empty ? '五维思辨能力雷达图，等待裁决' : '五维思辨能力雷达图')
</script>

<template>
  <svg class="neon-radar" :class="{ 'is-empty': empty }" viewBox="0 0 600 372" preserveAspectRatio="xMidYMid meet" role="img" :aria-label="ariaLabel">
    <g class="radar-grid">
      <polygon v-for="value in rings" :key="value" :points="polygon(props.dimensions.map(() => value))" class="radar-ring" :class="{ outer: value === 100 }" />
      <line
        v-for="(angle, index) in angles"
        :key="index"
        :x1="center.x"
        :y1="center.y"
        :x2="center.x + Math.cos(angle) * radius"
        :y2="center.y + Math.sin(angle) * radius"
        class="radar-axis"
      />
      <text v-for="value in rings" :key="`scale-${value}`" :x="center.x + 6" :y="center.y - radius * (value - props.min) / (100 - props.min) + 4" class="radar-scale">{{ value }}</text>
    </g>
    <g v-if="!empty">
      <polygon :points="polygon(props.opponentScores)" class="radar-opponent" />
      <polygon :points="polygon(props.dimensions.map(item => item.score))" class="radar-scores" />
      <g class="radar-points">
        <template v-for="(_, index) in props.dimensions" :key="index">
          <circle :cx="point(index, props.dimensions[index].score).x" :cy="point(index, props.dimensions[index].score).y" r="4.5" class="radar-user-point" />
          <circle :cx="point(index, props.opponentScores[index]).x" :cy="point(index, props.opponentScores[index]).y" r="4" class="radar-ai-point" />
        </template>
      </g>
    </g>
    <g v-else class="radar-empty" aria-hidden="true">
      <circle :cx="center.x" :cy="center.y" r="34" />
      <path d="M288 178l9 9 15-18M300 196v18" />
      <text :x="center.x" :y="center.y + 58" text-anchor="middle">等待裁判团完成五维评议</text>
    </g>
    <g v-for="axis in axes" :key="axis.title">
      <text :x="axis.x" :y="axis.y" :text-anchor="axis.anchor" class="radar-label">{{ axis.title }}</text>
      <text v-if="!empty" :x="axis.x" :y="axis.y + 17" :text-anchor="axis.anchor" class="radar-value">{{ axis.score }}</text>
    </g>
    <g v-if="!empty" class="radar-legend" transform="translate(235 354)">
      <rect width="12" height="12" rx="2" class="legend-user" />
      <text x="18" y="11">我方表现</text>
      <rect x="94" width="12" height="12" rx="2" class="legend-ai" />
      <text x="112" y="11">AI 对手</text>
    </g>
  </svg>
</template>

<style scoped>
.neon-radar {
  display: block;
  width: 100%;
  height: 280px;
  margin-inline: auto;
  overflow: visible;
}

.radar-ring,
.radar-axis {
  fill: none;
  stroke: var(--df-stone-200);
  stroke-width: 1;
}

.radar-ring.outer { stroke: var(--df-stone-300); }

.radar-scale,
.radar-value {
  fill: var(--df-stone-500);
  font: 10px var(--df-font-body);
}

.radar-label {
  fill: var(--df-ink);
  font: 600 12px var(--df-font-body);
}

.radar-scores {
  fill: rgb(201 59 43 / 0.16);
  stroke: var(--df-pro);
  stroke-width: 2;
}

.radar-opponent {
  fill: rgb(29 78 216 / 0.12);
  stroke: var(--df-con);
  stroke-width: 2;
}

.radar-user-point {
  fill: var(--df-surface);
  stroke: var(--df-pro);
  stroke-width: 2.5;
}

.radar-ai-point {
  fill: var(--df-surface);
  stroke: var(--df-con);
  stroke-width: 2.5;
}

.radar-legend {
  fill: var(--df-stone-600);
  font: 11px var(--df-font-body);
}

.legend-user { fill: var(--df-pro); }
.legend-ai { fill: var(--df-con); }

.radar-empty circle {
  fill: rgb(255 255 255 / 0.72);
  stroke: var(--df-stone-200);
}

.radar-empty path {
  fill: none;
  stroke: var(--df-stone-400);
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}

.radar-empty text {
  fill: var(--df-stone-500);
  font: 12px var(--df-font-body);
}

@media (max-width: 640px) {
  .neon-radar { height: 252px; }
}
</style>
