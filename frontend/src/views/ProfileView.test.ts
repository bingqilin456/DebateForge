// @vitest-environment jsdom
import { createApp, h, type App } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ProfileView from './ProfileView.vue'
import { createAuthState } from '../auth/state'

const fetcher = vi.fn<typeof fetch>()
const mounted: Array<{ app: App; host: HTMLDivElement }> = []
const time = '2026-11-28T00:00:00Z'
function reply(data: unknown) {
  return new Response(JSON.stringify({ data, request_id: 'req-profile' }), { status: 200, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'req-profile' } })
}
function debate(id = '123') {
  return { id, topic: { id: '1', title: '开放考核', description: '讨论说明' }, user_stance: 'pro', ai_stance: 'con', mode: 'standard_4', total_rounds: 4, ai_style: 'logical', status: 'completed', completed_rounds: 4, created_at: time, updated_at: time }
}
async function mountProfile(data: unknown) {
  fetcher.mockImplementation(async input => String(input).endsWith('/auth/login')
    ? reply({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf-profile' })
    : reply(data))
  const auth = createAuthState()
  await auth.login({ username: 'alice', password: 'example-password' })
  fetcher.mockReset().mockResolvedValue(reply(data))
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(h(ProfileView, { auth }))
  app.mount(host)
  mounted.push({ app, host })
  return { host, auth }
}
beforeEach(() => { fetcher.mockReset(); vi.stubGlobal('fetch', fetcher) })
afterEach(() => { for (const { app, host } of mounted.splice(0)) { app.unmount(); host.remove() }; vi.unstubAllGlobals() })

it('个人中心展示真实身份、本人历史与明确的能力占位', async () => {
  const { host } = await mountProfile({ items: [debate()], total: 1, page: 1, page_size: 20 })
  await vi.waitFor(() => expect(host.querySelector('[data-profile-history-id="123"]')).not.toBeNull())
  expect(host.querySelector('[data-profile-view]')).not.toBeNull()
  expect(host.querySelector('#profileDisplayName')?.textContent).toBe('alice')
  expect(Array.from(host.querySelectorAll('.metric dd'), metric => metric.textContent)).toEqual(['待接入', '待接入', '待接入'])
  expect(host.querySelector('[data-elo-trend-placeholder]')?.textContent).toContain('暂无 ELO 成长数据')
  expect(host.querySelector('[data-leaderboard-placeholder]')?.textContent).toContain('排行榜暂未接入')
  expect(host.querySelector<HTMLButtonElement>('[data-edit-profile]')?.disabled).toBe(true)
  const record = host.querySelector('[data-profile-history-id="123"]')!
  expect(record.textContent).toContain('开放考核')
  expect(record.textContent).toContain('已完成')
  expect(record.textContent).toContain('我方正方 · AI 反方 · 逻辑型')
  expect(record.textContent).toContain('4 / 4')
  expect(record.querySelector('time')?.dateTime).toBe(time)
})

it('个人中心历史空态保留新训练入口', async () => {
  const { host } = await mountProfile({ items: [], total: 0, page: 1, page_size: 20 })
  await vi.waitFor(() => expect(host.textContent).toContain('暂无历史会话'))
  expect(host.querySelector('[data-profile-start]')).not.toBeNull()
})
