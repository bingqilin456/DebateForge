// @vitest-environment jsdom
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ActivityHeatmapCard from './ActivityHeatmapCard.vue'
import type { ActivitySummary, UsageSceneItem } from '../api/profile'

const mounted: Array<{ app: App; host: HTMLDivElement }> = []
const today = (() => {
  const date = new Date()
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}-${`${date.getDate()}`.padStart(2, '0')}`
})()
const summary: ActivitySummary = {
  total_chars: 18_400,
  best_score: 88.5,
  completed_debates: 12,
  longest_streak: 9,
  current_streak: 4,
  active_days: 37,
}
const day = {
  date: today,
  debates: 2,
  rounds: 8,
  dojo_count: 3,
  chars: 1_240,
  level: 3 as const,
  tokens: 4_560,
}
const usage: UsageSceneItem[] = [
  { scene: 'debate', label: '对辩交锋', calls: 4, input_tokens: 1_200, output_tokens: 2_400, estimated_cost_cny: 0.03 },
]

function mount(publicOnly = false) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(h(ActivityHeatmapCard, {
    summary,
    days: [day],
    usage: publicOnly ? null : usage,
    publicOnly,
  }))
  app.mount(host)
  mounted.push({ app, host })
  return host
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 100, y: 100, width: 10, height: 10, top: 100, left: 100, right: 110, bottom: 110,
    toJSON: () => ({}),
  } as DOMRect)
})

afterEach(() => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  vi.restoreAllMocks()
})

it('展示五格成就、53×7 热力点阵和本人 Token Tooltip', async () => {
  const host = mount()
  await nextTick()

  expect([...host.querySelectorAll('.achievement-value')].map(node => node.textContent)).toEqual([
    '1.84 万字', '88.5 分', '12 场', '9 天', '4 天',
  ])
  expect(host.querySelectorAll('.heat-cell').length).toBe(371)
  expect(host.querySelectorAll('[data-mode]').length).toBe(3)
  expect(host.querySelectorAll('.month-axis span').length).toBeGreaterThan(0)
  const legend = host.querySelector('.heat-legend')!
  expect(legend.children).toHaveLength(7)
  expect(legend.querySelectorAll('.legend-swatch')).toHaveLength(5)
  expect(legend.lastElementChild?.textContent).toBe('多')
  expect(host.querySelector('.heat-scroll .heat-grid')).not.toBeNull()

  const cell = host.querySelector<HTMLButtonElement>(`[data-heat-key="${today}"]`)!
  expect(cell.dataset.level).toBe('3')
  cell.dispatchEvent(new MouseEvent('mouseenter'))
  await nextTick()
  const tooltip = host.querySelector('.heat-tooltip')!
  expect([...tooltip.querySelectorAll('dd')].map(node => node.textContent)).toEqual([
    '2 场 · 8 轮', '3 题', '1,240 字', '4,560',
  ])

  host.querySelector<HTMLButtonElement>('[data-mode="week"]')!.click()
  await nextTick()
  expect(host.querySelectorAll('.trend-bar').length).toBe(12)
  expect(host.querySelector('.trend-foot')?.textContent).toContain('每周辩论场次')

  host.querySelector<HTMLButtonElement>('[data-mode="token"]')!.click()
  await nextTick()
  expect(host.querySelectorAll('.trend-bar').length).toBe(12)
  expect(host.querySelector('.trend-foot')?.textContent).toContain('Token')
})

it('公开主页只给两项视图，不渲染 Token 页签和 Token 明细', async () => {
  const host = mount(true)
  await nextTick()
  expect(host.querySelectorAll('[data-mode]').length).toBe(2)
  expect(host.querySelector('[data-mode="token"]')).toBeNull()

  const cell = host.querySelector<HTMLButtonElement>(`[data-heat-key="${today}"]`)!
  cell.dispatchEvent(new MouseEvent('mouseenter'))
  await nextTick()
  expect(host.querySelector('.heat-tooltip')?.textContent).not.toContain('Token')
})
