// @vitest-environment jsdom
import { createApp, h, type App } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ModelUsageCard from './ModelUsageCard.vue'
import type { ApiClient } from '../api/client'
import type { OwnActivity, UsageSceneItem } from '../api/profile'

const mounted: Array<{ app: App; host: HTMLDivElement }> = []
const checkedAt = '2026-12-01T05:30:00Z'
const balance = {
  supported: true,
  provider: 'deepseek',
  configured: true,
  currency: 'CNY',
  total_balance: '18.42',
  granted_balance: '0.00',
  topped_up_balance: '18.42',
  is_available: true,
  checked_at: checkedAt,
  cached: false,
  console_url: 'https://platform.deepseek.com/usage',
  message: '',
}
const monthPrefix = (() => {
  const now = new Date()
  return `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, '0')}`
})()
const usage: UsageSceneItem[] = [
  { scene: 'debate', label: '对辩交锋', calls: 12, input_tokens: 900_000, output_tokens: 600_000, estimated_cost_cny: 3.15 },
  { scene: 'verdict', label: '裁判团打分', calls: 2, input_tokens: 200_000, output_tokens: 100_000, estimated_cost_cny: 0.7 },
  { scene: 'annotation', label: '行内批注', calls: 0, input_tokens: 0, output_tokens: 0, estimated_cost_cny: 0 },
]
const activity: OwnActivity = {
  summary: {
    total_chars: 18_400,
    best_score: 88.5,
    completed_debates: 12,
    longest_streak: 9,
    current_streak: 4,
    active_days: 37,
    total_tokens: 2_000_000,
    estimated_cost_cny: 4.2,
  },
  days: [{
    date: `${monthPrefix}-01`,
    debates: 2,
    rounds: 8,
    dojo_count: 3,
    chars: 1_240,
    level: 3,
    tokens: 1_500_000,
  }],
  usage_by_scene: usage,
}

function mount(balanceData: unknown = balance) {
  const requests: string[] = []
  const request = vi.fn(async (path: string) => {
    requests.push(path)
    if (path.includes('/balance')) {
      return path.includes('?refresh=1')
        ? { ...(balanceData as Record<string, unknown>), total_balance: '20.00' }
        : balanceData
    }
    throw new Error(`Unexpected request ${path}`)
  })
  const client = { request } as unknown as ApiClient
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(h(ModelUsageCard, { client, activity }))
  app.mount(host)
  mounted.push({ app, host })
  return { host, requests }
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
})

it('展示余额、场景占比与本地月度预算提醒', async () => {
  const { host, requests } = mount()
  await vi.waitFor(() => expect(host.textContent).toContain('¥18.42'))
  expect(host.textContent).toContain('DeepSeek')
  expect(host.textContent).toContain('累计消耗 Token')
  expect(host.textContent).toContain('¥4.20')
  expect(host.textContent).toContain('对辩交锋')
  expect(host.textContent).toContain('裁判团打分')
  expect(host.querySelectorAll('.scene-row').length).toBe(2)
  expect(requests[0]).toBe('/api/v1/settings/model/balance')

  host.querySelector<HTMLButtonElement>('.pane-actions .mini-button')!.click()
  await vi.waitFor(() => expect(host.textContent).toContain('¥20.00'))
  expect(requests).toContain('/api/v1/settings/model/balance?refresh=1')

  const input = host.querySelector<HTMLInputElement>('.budget-row input')!
  input.value = '1'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  host.querySelector<HTMLButtonElement>('.budget-row .mini-button')!.click()
  await vi.waitFor(() => expect(host.textContent).toContain('已超月度提醒线'))
  expect(window.localStorage.getItem('siyige.usageBudgetCny')).toBe('1')

  const clear = [...host.querySelectorAll<HTMLButtonElement>('.budget-row .mini-button')]
    .find(button => button.textContent?.includes('清除'))
  clear!.click()
  await vi.waitFor(() => expect(host.textContent).not.toContain('已超月度提醒线'))
  expect(window.localStorage.getItem('siyige.usageBudgetCny')).toBeNull()
})

it('非 DeepSeek 服务商展示官方控制台入口', async () => {
  const { host } = mount({
    ...balance,
    supported: false,
    provider: 'openai',
    total_balance: '',
    granted_balance: '',
    topped_up_balance: '',
    is_available: false,
    console_url: 'https://platform.openai.com/usage',
    message: '该服务商暂不支持用 API Key 直查余额。',
  })
  await vi.waitFor(() => expect(host.textContent).toContain('暂不支持 Key 直查余额'))
  const link = host.querySelector<HTMLAnchorElement>('.text-link')!
  expect(link.href).toBe('https://platform.openai.com/usage')
  expect(link.target).toBe('_blank')
})

it('未配置主模型时给出清晰引导', async () => {
  const { host } = mount({
    ...balance,
    supported: false,
    provider: '',
    configured: false,
    total_balance: '',
    granted_balance: '',
    topped_up_balance: '',
    console_url: '',
    message: '尚未配置个人模型。',
  })
  await vi.waitFor(() => expect(host.textContent).toContain('还没有配置主模型'))
  expect(host.textContent).toContain('接入真实模型')
})
