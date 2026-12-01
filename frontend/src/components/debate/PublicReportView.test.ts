// @vitest-environment jsdom
import { createApp, h, type App } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import PublicReportView from './PublicReportView.vue'

const shareId = '550e8400-e29b-41d4-a716-446655440000'
const fetcher = vi.fn<typeof fetch>()
let app: App | undefined
let host: HTMLDivElement

function json(data: unknown) {
  return new Response(JSON.stringify({ data, request_id: 'ui' }), {
    status: 200, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'ui' },
  })
}

const report = {
  title: '开放考核是否值得推广',
  user_stance: 'pro',
  ai_stance: 'con',
  pro_speaks_first: true,
  opening_content: '正方开篇：先核对证据来源。',
  rounds: [{
    number: 1,
    speeches: [
      { side: 'user', content: '我们要先核对证据来源再判断。' },
      { side: 'assistant', content: '对方忽略了执行成本。' },
    ],
  }],
  annotations: [{
    round: 1, side: 'user', label: '有效论据', quote: '核对证据来源',
    reason: '这一步把 **举证责任** 落到了可检验的材料上，assistant 也需要补充执行成本。',
    suggestion: '**assistant** 应补上一组可复核的数据。',
    category: 'ai_threat',
  }],
  feedback: ['旧版反馈仍应可见'],
  judge_comments: [],
  judge_seats: [{
    name: '评委甲', role: '主评', user_total: 86, assistant_total: 81,
    outcome: 'win', reason: 'user 在证据核验环节更完整，assistant 仍需补充执行成本。',
  }],
  summary_groups: {
    strengths: [{ title: '证据意识', detail: 'user 主动要求核对来源。' }],
    issues: [{ title: '成本比较不足', detail: '缺少执行成本的对照。' }],
    suggestions: [{ title: '补量化对照', detail: '加入两组可比数据。' }],
  },
}

beforeEach(() => {
  fetcher.mockReset()
  fetcher.mockResolvedValue(json(report))
  vi.stubGlobal('fetch', fetcher)
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(h(PublicReportView, { shareId }))
  app.mount(host)
})

afterEach(() => {
  app?.unmount()
  host.remove()
  vi.unstubAllGlobals()
})

it('优先使用五类 category，并渲染结构化裁判与摘要', async () => {
  await vi.waitFor(() => expect(host.textContent).toContain('开放考核是否值得推广'))
  const highlight = host.querySelector<HTMLButtonElement>('.public-highlight')!
  expect(highlight.classList.contains('category-ai_threat')).toBe(true)
  expect(host.querySelector('.judge-seat-card')?.textContent).toContain('评委甲')
  expect(host.querySelector('.judge-seat-card')?.textContent).toContain('86')
  expect(host.querySelector('.summary-group.is-strength')?.textContent).toContain('证据意识')
  expect(host.querySelector('.summary-group.is-issue')?.textContent).toContain('成本比较不足')
  expect(host.querySelector('.summary-group.is-suggestion')?.textContent).toContain('补量化对照')
  expect(host.querySelector('[data-public-opening]')?.textContent).toContain('正方开篇：先核对证据来源。')
  expect(host.textContent).not.toMatch(/\b(user|assistant)\b/i)
  expect(host.querySelector('.inspector-detail strong')?.textContent).toBe('举证责任')
  expect(host.textContent).not.toContain('**')
})

it('点击诊断卡片定位并脉冲左侧发言段落', async () => {
  await vi.waitFor(() => expect(host.querySelector('.inspector-detail')).not.toBeNull())
  host.querySelector<HTMLElement>('.inspector-detail')!.click()
  await vi.waitFor(() => expect(host.querySelector('[data-public-speech="1-user"]')?.classList.contains('is-located')).toBe(true))
})

it('裁判评议与复盘摘要各自独立通栏，内部按三列网格组织', async () => {
  await vi.waitFor(() => expect(host.querySelector('section[aria-label="裁判评议"]')).not.toBeNull())
  const judgeBand = host.querySelector<HTMLElement>('section[aria-label="裁判评议"]')!
  const summaryBand = host.querySelector<HTMLElement>('section[aria-label="复盘摘要"]')!
  expect(judgeBand.parentElement?.classList.contains('public-report')).toBe(true)
  expect(summaryBand.parentElement?.classList.contains('public-report')).toBe(true)
  expect(judgeBand.querySelector('.judge-seat-grid')?.children).toHaveLength(1)
  expect(judgeBand.querySelector('.card-heading h2')?.textContent).toBe('裁判评议')
  const summaryColumns = [...summaryBand.querySelectorAll<HTMLElement>('.summary-groups > .summary-group')]
  expect(summaryColumns).toHaveLength(3)
  expect(summaryColumns.map(column => column.querySelector('h3')?.textContent)).toEqual(['论证亮点', '核心问题', '改进建议'])
  expect(summaryBand.querySelector('.card-heading h2')?.textContent).toBe('复盘摘要')
  const inspector = host.querySelector<HTMLElement>('.inspector-card')
  expect(inspector?.getAttribute('style') ?? '').not.toContain('sticky')
})
