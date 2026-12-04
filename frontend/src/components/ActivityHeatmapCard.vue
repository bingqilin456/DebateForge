<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import type { ActivityDay, ActivityLevel, ActivitySummary, UsageSceneItem } from '../api/profile'

export interface ActivityHeatmapCardProps {
  summary: ActivitySummary
  days: ActivityDay[]
  /** 本人视角的按场景账本；传入后额外出现「Token 用量」页签。 */
  usage?: UsageSceneItem[] | null
  /** 公开主页只展示公开成就与热力，绝不接收或渲染 Token 账本。 */
  publicOnly?: boolean
  heading?: string
}

const props = withDefaults(defineProps<ActivityHeatmapCardProps>(), {
  usage: null,
  publicOnly: false,
  heading: '辩手成就与全年活跃度',
})

type Mode = 'heat' | 'week' | 'token'
interface TrendWeek {
  start: string
  end: string
  debates: number
  rounds: number
  dojo: number
  chars: number
  tokens: number
}

const WEEK_COUNT = 53
const TREND_WEEKS = 12
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']
const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']
const CHART = { width: 720, height: 238, left: 48, right: 18, top: 18, bottom: 42 }

const uid = useId()
const headingId = `activity-heading-${uid}`
const gradientId = `activity-jade-${uid}`
const mode = ref<Mode>('heat')
const heatBody = ref<HTMLElement>()
const heatGrid = ref<HTMLElement>()
const rovingKey = ref('')

const today = (() => {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
})()

const tabs = computed(() => {
  const items: Array<{ id: Mode; label: string }> = [
    { id: 'heat', label: '每日热力' },
    { id: 'week', label: '每周趋势' },
  ]
  if (!props.publicOnly && props.usage !== null && props.usage !== undefined) {
    items.push({ id: 'token', label: 'Token 用量' })
  }
  return items
})

watch(tabs, list => {
  if (!list.some(item => item.id === mode.value)) mode.value = 'heat'
})

function dayKey(date: Date) {
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

function parseDay(key: string) {
  const [year = 0, month = 1, day = 1] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

function addDays(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount)
}

function mondayOf(date: Date) {
  return addDays(date, -((date.getDay() + 6) % 7))
}

function formatCount(value: number) {
  return value.toLocaleString('zh-CN')
}

function formatWords(value: number) {
  if (value >= 10_000) return `${(value / 10_000).toFixed(2).replace(/\.?0+$/, '')} 万字`
  return `${formatCount(value)} 字`
}

function formatScore(value: number) {
  return value.toLocaleString('zh-CN', { maximumFractionDigits: 1 })
}

function formatTokens(value: number) {
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(2).replace(/\.?0+$/, '')} 亿`
  if (value >= 10_000) return `${(value / 10_000).toFixed(1).replace(/\.0$/, '')} 万`
  return formatCount(value)
}

function dateLabel(key: string, withWeekday = true) {
  const date = parseDay(key)
  if (!Number.isFinite(date.getTime())) return key
  const year = date.getFullYear() === today.getFullYear() ? '' : `${date.getFullYear()}年`
  const weekday = withWeekday ? ` 周${WEEKDAYS[(date.getDay() + 6) % 7]}` : ''
  return `${year}${date.getMonth() + 1}月${date.getDate()}日${weekday}`
}

const byDate = computed(() => {
  const map = new Map<string, ActivityDay>()
  for (const day of props.days) {
    const current = map.get(day.date)
    if (!current) {
      map.set(day.date, { ...day })
      continue
    }
    map.set(day.date, {
      date: day.date,
      debates: current.debates + day.debates,
      rounds: current.rounds + day.rounds,
      dojo_count: current.dojo_count + day.dojo_count,
      chars: current.chars + day.chars,
      level: Math.max(current.level, day.level) as ActivityLevel,
      tokens: (current.tokens ?? 0) + (day.tokens ?? 0),
    })
  }
  return map
})

const achievements = computed(() => [
  { key: 'chars', label: '累计辩词字数', value: formatWords(props.summary.total_chars) },
  {
    key: 'best',
    label: '单场最高分',
    value: props.summary.best_score > 0 ? `${formatScore(props.summary.best_score)} 分` : '暂无',
  },
  { key: 'completed', label: '完赛场次', value: `${formatCount(props.summary.completed_debates)} 场` },
  { key: 'longest', label: '最长连续打卡', value: `${formatCount(props.summary.longest_streak)} 天` },
  { key: 'current', label: '当前连续打卡', value: `${formatCount(props.summary.current_streak)} 天` },
])

interface HeatCell {
  key: string
  column: number
  weekday: number
  future: boolean
  day?: ActivityDay
}

const gridStart = computed(() => addDays(mondayOf(today), -(WEEK_COUNT - 1) * 7))

const cells = computed<HeatCell[]>(() => {
  const start = gridStart.value
  const result: HeatCell[] = []
  for (let column = 0; column < WEEK_COUNT; column += 1) {
    for (let weekday = 0; weekday < 7; weekday += 1) {
      const date = addDays(start, column * 7 + weekday)
      const key = dayKey(date)
      result.push({
        key,
        column,
        weekday,
        future: date.getTime() > today.getTime(),
        day: byDate.value.get(key),
      })
    }
  }
  return result
})

const interactiveCells = computed(() => cells.value.filter(cell => !cell.future))
const todayKey = dayKey(today)
const focusKey = computed(() => {
  if (rovingKey.value && interactiveCells.value.some(cell => cell.key === rovingKey.value)) return rovingKey.value
  return todayKey
})

const monthLabels = computed(() => {
  const labels: Array<{ column: number; label: string }> = []
  let lastMonth = -1
  for (let column = 0; column < WEEK_COUNT; column += 1) {
    const month = addDays(gridStart.value, column * 7).getMonth()
    if (month === lastMonth) continue
    lastMonth = month
    const previous = labels.at(-1)
    if (previous && column - previous.column < 3) continue
    labels.push({ column, label: MONTHS[month]! })
  }
  return labels
})

const activeDays = computed(() => (
  Number.isFinite(props.summary.active_days)
    ? props.summary.active_days
    : interactiveCells.value.filter(cell => cell.day).length
))

function levelOf(day?: ActivityDay) {
  if (!day) return 0
  return Math.min(4, Math.max(0, Math.round(day.level)))
}

function cellLabel(key: string, day?: ActivityDay) {
  if (!day) return `${dateLabel(key)}：无记录`
  const token = !props.publicOnly && day.tokens !== undefined ? `，Token ${formatTokens(day.tokens)}` : ''
  return `${dateLabel(key)}：辩论 ${day.debates} 场、${day.rounds} 轮，道场 ${day.dojo_count} 题，产出 ${formatCount(day.chars)} 字${token}`
}

/* ------------------------------- 热力 Tooltip ------------------------------ */
const tip = ref<{ key: string; left: number; top: number } | null>(null)
const tipDay = computed(() => (tip.value ? byDate.value.get(tip.value.key) : undefined))

function showTip(event: Event) {
  const target = event.currentTarget as HTMLElement | null
  const host = heatBody.value
  if (!target || !host) return
  const cell = target.getBoundingClientRect()
  const box = host.getBoundingClientRect()
  if (!box.width) return
  const inset = Math.min(104, box.width / 2)
  const left = Math.min(
    Math.max(cell.left - box.left + cell.width / 2, inset),
    Math.max(inset, box.width - inset),
  )
  tip.value = {
    key: target.dataset.heatKey ?? '',
    left,
    top: Math.max(0, cell.top - box.top - 8),
  }
}

function hideTip() {
  tip.value = null
}

function moveFocus(cell: HeatCell, delta: number) {
  const list = interactiveCells.value
  const index = list.findIndex(item => item.key === cell.key)
  if (index < 0) return
  const next = list[Math.min(list.length - 1, Math.max(0, index + delta))]
  if (!next || next.key === cell.key) return
  rovingKey.value = next.key
  void nextTick(() => {
    heatGrid.value?.querySelector<HTMLElement>(`[data-heat-key="${next.key}"]`)?.focus()
  })
}

function onCellKeydown(event: KeyboardEvent, cell: HeatCell) {
  const delta = event.key === 'ArrowRight' ? 7
    : event.key === 'ArrowLeft' ? -7
      : event.key === 'ArrowDown' ? 1
        : event.key === 'ArrowUp' ? -1 : 0
  if (!delta) return
  event.preventDefault()
  moveFocus(cell, delta)
}

/* ------------------------------- 每周趋势图 ------------------------------- */
const trendWeeks = computed<TrendWeek[]>(() => {
  const currentMonday = mondayOf(today)
  return Array.from({ length: TREND_WEEKS }, (_, offset) => {
    const start = addDays(currentMonday, -(TREND_WEEKS - 1 - offset) * 7)
    const aggregate: TrendWeek = {
      start: dayKey(start),
      end: dayKey(addDays(start, 6)),
      debates: 0,
      rounds: 0,
      dojo: 0,
      chars: 0,
      tokens: 0,
    }
    for (let index = 0; index < 7; index += 1) {
      const day = byDate.value.get(dayKey(addDays(start, index)))
      if (!day) continue
      aggregate.debates += day.debates
      aggregate.rounds += day.rounds
      aggregate.dojo += day.dojo_count
      aggregate.chars += day.chars
      aggregate.tokens += day.tokens ?? 0
    }
    return aggregate
  })
})

const tokenMode = computed(() => mode.value === 'token')
const chartValues = computed(() => trendWeeks.value.map(week => (tokenMode.value ? week.tokens : week.debates)))
const chartMax = computed(() => Math.max(1, ...chartValues.value))
const plot = computed(() => ({
  width: CHART.width - CHART.left - CHART.right,
  height: CHART.height - CHART.top - CHART.bottom,
}))
const barStep = computed(() => plot.value.width / TREND_WEEKS)
const barWidth = computed(() => Math.max(10, Math.min(34, barStep.value * 0.54)))
const bars = computed(() => chartValues.value.map((value, index) => {
  const height = value / chartMax.value * plot.value.height
  return {
    index,
    value,
    x: CHART.left + index * barStep.value + (barStep.value - barWidth.value) / 2,
    y: CHART.top + plot.value.height - height,
    height: value > 0 ? Math.max(3, height) : 0,
  }
}))

const yTicks = computed(() => {
  const values = [...new Set([chartMax.value, Math.round(chartMax.value / 2), 0])]
  return values.map(value => ({
    value,
    y: CHART.top + plot.value.height * (1 - value / chartMax.value),
    label: tokenMode.value ? formatTokens(value) : formatCount(value),
  }))
})

const hoverBar = ref<number | null>(null)
watch(mode, () => {
  tip.value = null
  hoverBar.value = null
})
const barTip = computed(() => {
  const index = hoverBar.value
  if (index === null) return null
  const week = trendWeeks.value[index]
  const bar = bars.value[index]
  if (!week || !bar) return null
  return {
    left: `${Math.min(92, Math.max(8, (bar.x + barWidth.value / 2) / CHART.width * 100))}%`,
    title: `${dateLabel(week.start, false)} – ${dateLabel(week.end, false)}`,
    primary: tokenMode.value ? `${formatTokens(bar.value)} Token` : `${bar.value} 场辩论`,
    detail: `辩论 ${week.rounds} 轮 · 道场 ${week.dojo} 题 · 产出 ${formatCount(week.chars)} 字`,
  }
})

function weekAria(index: number) {
  const week = trendWeeks.value[index]
  if (!week) return ''
  const value = chartValues.value[index] ?? 0
  return `${dateLabel(week.start, false)}至${dateLabel(week.end, false)}，${tokenMode.value ? `Token ${formatTokens(value)}` : `辩论 ${value} 场`}`
}

function axisDate(key: string) {
  const date = parseDay(key)
  return `${date.getMonth() + 1}/${date.getDate()}`
}

const chartLabel = computed(() => (
  tokenMode.value ? '近 12 周每周 Token 用量柱状图' : '近 12 周每周辩论场次柱状图'
))
</script>

<template>
  <section class="activity-card" :aria-labelledby="headingId">
    <header class="card-head">
      <div class="head-copy">
        <h3 :id="headingId">{{ heading }}</h3>
        <p>
          近 53 周共 {{ activeDays }} 天留下记录<template v-if="!publicOnly">，悬停或聚焦格子查看当日明细</template>。
        </p>
      </div>
      <div class="segmented" role="group" aria-label="活跃度视图切换">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          :data-mode="tab.id"
          :aria-pressed="mode === tab.id"
          @click="mode = tab.id"
        >{{ tab.label }}</button>
      </div>
    </header>

    <div class="achievements" role="list" aria-label="辩手五项成就">
      <div
        v-for="item in achievements"
        :key="item.key"
        class="achievement"
        role="listitem"
        :data-achievement="item.key"
      >
        <span class="achievement-label">{{ item.label }}</span>
        <strong class="achievement-value">{{ item.value }}</strong>
      </div>
    </div>

    <div v-if="mode === 'heat'" ref="heatBody" class="heat-body">
      <div class="weekday-axis" aria-hidden="true">
        <span v-for="(day, index) in WEEKDAYS" :key="day" :class="{ 'is-odd': index % 2 === 1 }">{{ day }}</span>
      </div>
      <div class="heat-scroll">
        <div class="month-axis" aria-hidden="true">
          <span
            v-for="label in monthLabels"
            :key="`${label.column}-${label.label}`"
            :style="{ gridColumn: `${label.column + 1} / span 4` }"
          >{{ label.label }}</span>
        </div>
        <div ref="heatGrid" class="heat-grid" role="group" aria-label="近 53 周每日思辨活跃度">
          <template v-for="cell in cells" :key="cell.key">
            <span
              v-if="cell.future"
              class="heat-cell is-future"
              data-level="0"
              aria-hidden="true"
            ></span>
            <button
              v-else
              type="button"
              class="heat-cell"
              :class="{ 'has-data': !!cell.day }"
              :data-level="levelOf(cell.day)"
              :data-heat-key="cell.key"
              :tabindex="cell.key === focusKey ? 0 : -1"
              :aria-label="cellLabel(cell.key, cell.day)"
              @mouseenter="showTip"
              @mouseleave="hideTip"
              @focus="showTip"
              @blur="hideTip"
              @keydown="onCellKeydown($event, cell)"
            ></button>
          </template>
        </div>
        <div class="heat-legend" aria-hidden="true">
          <span>少</span>
          <i v-for="level in 5" :key="level" class="legend-swatch" :data-level="level - 1"></i>
          <span>多</span>
        </div>
      </div>
      <div
        v-if="tip"
        class="heat-tooltip"
        role="tooltip"
        :style="{ left: `${tip.left}px`, top: `${tip.top}px` }"
      >
        <strong>{{ dateLabel(tip.key) }}</strong>
        <dl v-if="tipDay">
          <div><dt>辩论</dt><dd>{{ tipDay.debates }} 场 · {{ tipDay.rounds }} 轮</dd></div>
          <div><dt>道场</dt><dd>{{ tipDay.dojo_count }} 题</dd></div>
          <div><dt>产出</dt><dd>{{ formatCount(tipDay.chars) }} 字</dd></div>
          <div v-if="!publicOnly && tipDay.tokens !== undefined"><dt>Token</dt><dd>{{ formatTokens(tipDay.tokens) }}</dd></div>
        </dl>
        <p v-else>这一天没有留下记录。</p>
      </div>
    </div>
    <p v-if="mode === 'heat'" class="heat-scroll-hint">左右滑动查看全年热力</p>

    <div v-else class="trend">
      <div class="trend-figure">
        <svg class="trend-svg" :viewBox="`0 0 ${CHART.width} ${CHART.height}`" role="img" :aria-label="chartLabel">
          <defs>
            <linearGradient :id="gradientId" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" style="stop-color: var(--jade-bar-top)" />
              <stop offset="100%" style="stop-color: var(--jade-bar-bottom)" />
            </linearGradient>
          </defs>
          <g class="trend-grid" aria-hidden="true">
            <line
              v-for="tick in yTicks"
              :key="tick.y"
              :x1="CHART.left"
              :y1="tick.y"
              :x2="CHART.width - CHART.right"
              :y2="tick.y"
            />
            <text
              v-for="tick in yTicks"
              :key="`label-${tick.y}`"
              class="trend-axis"
              :x="CHART.left - 8"
              :y="tick.y"
              text-anchor="end"
              dominant-baseline="middle"
            >{{ tick.label }}</text>
          </g>
          <g
            v-for="bar in bars"
            :key="bar.index"
            class="trend-bar"
            :class="{ 'is-active': hoverBar === bar.index }"
            tabindex="0"
            role="img"
            :aria-label="weekAria(bar.index)"
            @mouseenter="hoverBar = bar.index"
            @mouseleave="hoverBar = null"
            @focus="hoverBar = bar.index"
            @blur="hoverBar = null"
          >
            <rect
              class="bar-hit"
              :x="bar.x - (barStep - barWidth) / 2"
              :y="CHART.top"
              :width="barStep"
              :height="plot.height + 6"
            />
            <rect
              class="bar-fill"
              :x="bar.x"
              :y="bar.y"
              :width="barWidth"
              :height="bar.height"
              rx="3"
              :fill="`url(#${gradientId})`"
            />
          </g>
          <text
            v-for="(week, index) in trendWeeks"
            :key="week.start"
            class="trend-axis trend-week"
            :x="(bars[index]?.x ?? 0) + barWidth / 2"
            :y="CHART.height - 12"
            text-anchor="middle"
          >{{ index % 2 === 0 ? axisDate(week.start) : '' }}</text>
        </svg>
        <div v-if="barTip" class="trend-tooltip" role="tooltip" :style="{ left: barTip.left }">
          <strong>{{ barTip.title }}</strong>
          <span>{{ barTip.primary }}</span>
          <small>{{ barTip.detail }}</small>
        </div>
      </div>
      <p class="trend-foot">
        近 12 周每{{ tokenMode ? '周 Token 消耗' : '周辩论场次' }}，柱高按当周{{ tokenMode ? 'Token' : '场次' }}计。
      </p>
    </div>
  </section>
</template>

<style scoped>
.activity-card {
  min-width: 0;
  padding: 20px;
  border: 1px solid var(--df-card-border);
  border-radius: var(--df-card-radius);
  background: var(--df-card-bg);
  box-shadow: var(--df-card-shadow);
  font-family: var(--df-font-body);
  font-variant-numeric: tabular-nums;
  container-type: inline-size;
}
.activity-card :is(h3, p, dl, dd) { margin: 0; }
.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px 14px; flex-wrap: wrap; }
.head-copy { min-width: 0; }
.head-copy h3 { color: var(--df-ink); font: 700 15px/1.4 var(--df-font-serif); }
.head-copy p { margin-top: 4px; color: var(--df-stone-500); font-size: 12px; line-height: 1.6; }
.segmented {
  display: inline-flex;
  flex: none;
  flex-wrap: wrap;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--df-inset-border);
  border-radius: var(--df-radius-pill);
  background: var(--df-inset-bg);
}
.segmented button {
  min-height: 30px;
  padding: 5px 12px;
  border: 0;
  border-radius: var(--df-radius-pill);
  color: var(--df-stone-500);
  background: transparent;
  font: 600 12px/1.5 var(--df-font-body);
  white-space: nowrap;
  cursor: pointer;
  transition: background-color .15s, color .15s, box-shadow .15s;
}
.segmented button:hover { color: var(--df-ink); }
.segmented button[aria-pressed='true'] {
  color: var(--df-ink);
  background: var(--df-card-bg);
  box-shadow: 0 1px 2px rgb(24 24 27 / .1);
}
.segmented button:focus-visible { outline: 2px solid var(--df-jade); outline-offset: 1px; }
.achievements {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(108px, 1fr));
  gap: 1px;
  margin-top: 14px;
  border: 1px solid var(--df-inset-border);
  border-radius: var(--df-inset-radius);
  background: var(--df-inset-border);
  box-shadow: var(--df-shadow-inner);
  overflow: hidden;
}
.achievement {
  display: grid;
  gap: 5px;
  align-content: center;
  min-width: 0;
  padding: 11px 13px;
  background: var(--df-inset-bg);
}
.achievement-label { color: var(--df-stone-500); font-size: 11px; line-height: 1.45; letter-spacing: .02em; }
.achievement-value {
  color: var(--df-ink);
  font: 700 17px/1.3 var(--df-font-serif);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.heat-body {
  position: relative;
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  gap: 6px;
  margin-top: 16px;
  /* 100cqi 为卡片内容宽；扣除星期轴 18px、列间距 6px 与 52 个格间距。 */
  --cell: 11px;
  --cell: clamp(11px, calc((100cqi - 180px) / 53), 17px);
  --cell-gap: 3px;
}
.weekday-axis {
  display: grid;
  grid-template-rows: repeat(7, var(--cell));
  row-gap: var(--cell-gap);
  padding-top: 18px;
  color: var(--df-stone-400);
  font-size: 11px;
  line-height: 1;
}
.weekday-axis span { display: flex; align-items: center; }
.weekday-axis .is-odd { color: transparent; }
.heat-scroll {
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  padding: 1px 1px 4px;
  overscroll-behavior-x: contain;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  scrollbar-color: var(--df-scroll-thumb) transparent;
}
.heat-scroll::-webkit-scrollbar { height: 5px; }
.heat-scroll::-webkit-scrollbar-thumb { border-radius: 999px; background: var(--df-scroll-thumb); }
.month-axis {
  display: grid;
  grid-template-columns: repeat(53, var(--cell));
  column-gap: var(--cell-gap);
  width: max-content;
  min-width: 100%;
  height: 18px;
  align-items: start;
}
.month-axis span { color: var(--df-stone-400); font-size: 11px; line-height: 1; white-space: nowrap; }
.heat-grid {
  display: grid;
  grid-template-columns: repeat(53, var(--cell));
  grid-template-rows: repeat(7, var(--cell));
  grid-auto-flow: column;
  gap: var(--cell-gap);
  width: max-content;
}
.heat-cell {
  width: var(--cell);
  height: var(--cell);
  padding: 0;
  border: 0;
  border-radius: 2.5px;
  background: #efece6;
  cursor: pointer;
  transition: transform .12s ease, box-shadow .12s ease;
}
.heat-cell[data-level='1'] { background: #ccfbf1; }
.heat-cell[data-level='2'] { background: #5eead4; }
.heat-cell[data-level='3'] { background: #14b8a6; }
.heat-cell[data-level='4'] { background: #0f766e; }
.heat-cell.is-future { background: transparent; box-shadow: inset 0 0 0 1px var(--df-stone-100); cursor: default; }
.heat-cell:hover,
.heat-cell:focus-visible {
  position: relative;
  z-index: 2;
  outline: none;
  transform: scale(1.35);
  box-shadow: 0 0 0 1.5px var(--df-card-bg), 0 0 0 2.5px var(--df-jade);
}
.heat-cell:focus-visible { box-shadow: 0 0 0 1.5px var(--df-card-bg), 0 0 0 3px var(--df-jade); }
.heat-legend {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 3px;
  width: 100%;
  margin-top: 6px;
  color: var(--df-stone-400);
  font-size: 11px;
}
.legend-swatch { width: var(--cell); height: var(--cell); border-radius: 2.5px; background: #efece6; }
.legend-swatch[data-level='1'] { background: #ccfbf1; }
.legend-swatch[data-level='2'] { background: #5eead4; }
.legend-swatch[data-level='3'] { background: #14b8a6; }
.legend-swatch[data-level='4'] { background: #0f766e; }
.heat-legend span:first-child { margin-inline-end: 2px; }
.heat-legend span:last-child { margin-inline-start: 2px; }
.heat-tooltip {
  position: absolute;
  z-index: 5;
  min-width: 146px;
  max-width: 218px;
  padding: 8px 10px 9px;
  border: 1px solid var(--df-card-border);
  border-radius: 10px;
  background: var(--df-card-bg);
  box-shadow: var(--df-shadow-lg);
  transform: translate(-50%, -100%);
  pointer-events: none;
}
.heat-tooltip strong { display: block; margin-bottom: 5px; color: var(--df-ink); font: 700 12px/1.4 var(--df-font-body); }
.heat-tooltip p { color: var(--df-stone-500); font-size: 11px; line-height: 1.5; }
.heat-tooltip dl { display: grid; gap: 3px; }
.heat-tooltip dl > div { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.heat-tooltip dt { color: var(--df-stone-500); font-size: 11px; }
.heat-tooltip dd { color: var(--df-ink); font: 600 11px/1.5 var(--df-font-mono); font-variant-numeric: tabular-nums; }
.heat-scroll-hint { display: none; margin-top: 7px; color: var(--df-stone-400); font-size: 11px; line-height: 1.5; text-align: right; }
.trend { margin-top: 16px; }
.trend-figure { position: relative; }
.trend-svg {
  display: block;
  width: 100%;
  height: auto;
  --jade-bar-top: #14b8a6;
  --jade-bar-bottom: #0f766e;
}
.trend-grid line { stroke: var(--df-trend-grid); stroke-width: 1; }
.trend-axis { fill: var(--df-stone-400); font: 11px var(--df-font-mono); font-variant-numeric: tabular-nums; }
.trend-week { fill: var(--df-stone-400); }
.trend-bar { cursor: pointer; outline: none; }
.bar-hit { fill: transparent; }
.bar-fill { transition: opacity .15s, filter .15s, stroke .15s; }
.trend-bar:hover .bar-fill,
.trend-bar.is-active .bar-fill { filter: brightness(1.12); }
.trend-bar:focus-visible .bar-fill,
.trend-bar.is-active .bar-fill { stroke: var(--df-ink); stroke-width: 1.2; }
.trend-tooltip {
  position: absolute;
  top: 2px;
  z-index: 5;
  display: grid;
  gap: 2px;
  min-width: 124px;
  max-width: 230px;
  padding: 7px 10px;
  border: 1px solid var(--df-card-border);
  border-radius: 8px;
  background: var(--df-card-bg);
  box-shadow: var(--df-shadow-lg);
  transform: translateX(-50%);
  pointer-events: none;
}
.trend-tooltip strong { color: var(--df-stone-500); font: 500 11px/1.4 var(--df-font-body); white-space: nowrap; font-variant-numeric: tabular-nums; }
.trend-tooltip span { color: var(--df-ink); font: 700 12px/1.4 var(--df-font-serif); white-space: nowrap; }
.trend-tooltip small { color: var(--df-stone-500); font-size: 11px; line-height: 1.5; white-space: nowrap; }
.trend-foot { margin-top: 6px; color: var(--df-stone-400); font-size: 11px; line-height: 1.5; }
:global(:root[data-theme='dark']) .heat-cell[data-level='0'],
:global(:root[data-theme='dark']) .legend-swatch[data-level='0'] { background: #2c2925; }
:global(:root[data-theme='dark']) .heat-cell[data-level='1'],
:global(:root[data-theme='dark']) .legend-swatch[data-level='1'] { background: #164e46; }
:global(:root[data-theme='dark']) .heat-cell[data-level='2'],
:global(:root[data-theme='dark']) .legend-swatch[data-level='2'] { background: #0f766e; }
:global(:root[data-theme='dark']) .heat-cell[data-level='3'],
:global(:root[data-theme='dark']) .legend-swatch[data-level='3'] { background: #14b8a6; }
:global(:root[data-theme='dark']) .heat-cell[data-level='4'],
:global(:root[data-theme='dark']) .legend-swatch[data-level='4'] { background: #2dd4bf; }
:global(:root[data-theme='dark']) .heat-cell.is-future {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--df-stone-200);
}
:global(:root[data-theme='dark']) .trend-svg {
  --jade-bar-top: #2dd4bf;
  --jade-bar-bottom: #0d9488;
}
@media (max-width: 720px) {
  .activity-card { padding: 16px; }
  .heat-body { --cell: 10px; --cell-gap: 2.5px; }
  .heat-scroll { padding-bottom: 8px; }
  .heat-scroll-hint { display: block; }
  .segmented button { padding: 5px 10px; font-size: 11px; }
  .achievements { grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); }
}
@media (max-width: 520px) {
  .card-head { display: grid; }
  .segmented { justify-self: start; }
}
@media (prefers-reduced-motion: reduce) {
  .heat-cell, .bar-fill, .segmented button { transition: none; }
  .heat-cell:hover, .heat-cell:focus-visible { transform: none; }
}
</style>
