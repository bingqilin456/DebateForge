<script setup lang="ts">
import { computed, ref } from 'vue'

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

const hoverIndex = ref<number | null>(null)
const hoverInfo = computed(() => {
  const index = hoverIndex.value
  if (index === null || props.empty) return null
  const dimension = props.dimensions[index]
  const opponent = props.opponentScores[index]
  if (!dimension || opponent === undefined) return null
  return {
    title: dimension.title,
    user: dimension.score,
    opponent,
    diff: Math.round((dimension.score - opponent) * 10) / 10,
    index,
  }
})
const CARD = { x: 424, y: 8, width: 166, height: 62 }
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
    <g v-if="!empty" class="radar-plot">
      <polygon :points="polygon(props.opponentScores)" class="radar-opponent" />
      <polygon :points="polygon(props.dimensions.map(item => item.score))" class="radar-scores" />
      <g class="radar-points">
        <template v-for="(_, index) in props.dimensions" :key="index">
          <circle
            :cx="point(index, props.dimensions[index].score).x"
            :cy="point(index, props.dimensions[index].score).y"
            :r="hoverIndex === index ? 6.5 : 4.5"
            class="radar-user-point"
            :class="{ 'is-hot': hoverIndex === index }"
            tabindex="0"
            @mouseenter="hoverIndex = index"
            @mouseleave="hoverIndex = null"
            @focus="hoverIndex = index"
            @blur="hoverIndex = null"
          />
          <circle :cx="point(index, props.opponentScores[index]).x" :cy="point(index, props.opponentScores[index]).y" :r="hoverIndex === index ? 5.5 : 4" class="radar-ai-point" :class="{ 'is-hot': hoverIndex === index }" />
        </template>
      </g>
    </g>
    <g v-else class="radar-empty" aria-hidden="true">
      <circle :cx="center.x" :cy="center.y" r="34" />
      <path d="M288 178l9 9 15-18M300 196v18" />
      <text :x="center.x" :y="center.y + 58" text-anchor="middle">等待裁判团完成五维评议</text>
    </g>
    <g v-for="(axis, index) in axes" :key="axis.title" class="radar-axis-label-group" :class="{ 'is-hot': hoverIndex === index }"
      @mouseenter="hoverIndex = index" @mouseleave="hoverIndex = null">
      <text :x="axis.x" :y="axis.y" :text-anchor="axis.anchor" class="radar-label">{{ axis.title }}</text>
      <text v-if="!empty" :x="axis.x" :y="axis.y + 17" :text-anchor="axis.anchor" class="radar-value">{{ axis.score }}</text>
    </g>
    <g v-if="hoverInfo" class="radar-tooltip" :transform="`translate(${CARD.x} ${CARD.y})`" aria-hidden="true">
      <rect :width="CARD.width" :height="CARD.height" rx="9" />
      <text x="12" y="19" class="tooltip-title">{{ hoverInfo.title }}</text>
      <text x="12" y="39" class="tooltip-line">我方 {{ hoverInfo.user }} <tspan class="tooltip-sep">·</tspan> AI {{ hoverInfo.opponent }}</text>
      <text x="12" y="54" class="tooltip-diff" :class="{ down: hoverInfo.diff < 0 }">分差 {{ hoverInfo.diff > 0 ? '+' : '' }}{{ hoverInfo.diff }}</text>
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

.radar-plot {
  transform-box: view-box;
  transform-origin: 300px 184px;
  animation: radar-grow .65s cubic-bezier(.2, .8, .3, 1) both;
}

@keyframes radar-grow {
  from { transform: scale(.12); opacity: 0; }
  to { transform: scale(1); opacity: 1; }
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
  cursor: pointer;
  transition: r .15s ease, filter .15s ease;
}

.radar-ai-point {
  fill: var(--df-surface);
  stroke: var(--df-con);
  stroke-width: 2.5;
  transition: r .15s ease;
}

.radar-user-point.is-hot { filter: drop-shadow(0 0 7px rgb(201 59 43 / .55)); }
.radar-ai-point.is-hot { filter: drop-shadow(0 0 7px rgb(29 78 216 / .5)); }

.radar-axis-label-group { cursor: default; }
.radar-axis-label-group.is-hot .radar-label { fill: var(--df-pro); }
.radar-axis-label-group.is-hot .radar-value { fill: var(--df-pro); }
.radar-label { transition: fill .15s ease; }

.radar-tooltip { pointer-events: none; }
.radar-tooltip rect { fill: var(--df-surface); stroke: var(--df-stone-200); filter: drop-shadow(0 8px 18px rgb(58 42 30 / .16)); }
.tooltip-title { fill: var(--df-ink); font: 700 12px var(--df-font-body); }
.tooltip-line { fill: var(--df-stone-700); font: 600 11px var(--df-font-mono); }
.tooltip-sep { fill: var(--df-stone-400); }
.tooltip-diff { fill: var(--df-jade); font: 700 10px var(--df-font-mono); }
.tooltip-diff.down { fill: var(--df-pro); }

.radar-legend {
  fill: var(--df-stone-600);
  font: 11px var(--df-font-body);
}

.legend-user { fill: var(--df-pro); }
.legend-ai { fill: var(--df-con); }

.radar-empty circle {
  fill: var(--df-surface);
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

@media (prefers-reduced-motion: reduce) {
  .radar-plot { animation: none; }
  .radar-user-point, .radar-ai-point, .radar-label { transition: none; }
}
</style>
