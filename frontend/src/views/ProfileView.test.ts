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
const identity = { nickname: '青石', avatar_kind: 'seal', avatar_seal: '弈', avatar_image: '' }
const profile = {
  ...identity, elo: 1205, rank_label: '青铜', win_rate: 50, cup_stage: '复赛', games: 2, wins: 1,
  elo_history: [{ elo: 1200, created_at: time }, { elo: 1205, created_at: time }],
  vulnerabilities: [{ label: '草率归因', count: 2 }],
}
const updated = vi.fn()
const selectDebate = vi.fn()

async function mountProfile(items: unknown[] = [], total = items.length) {
  fetcher.mockImplementation(async (input, init) => {
    const url = new URL(String(input), location.origin)
    const page = Number(url.searchParams.get('page') ?? '1')
    if (url.pathname.endsWith('/auth/login')) {
      return reply({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf-profile' })
    }
    if (url.pathname === '/api/v1/profile') {
      return reply(init?.method === 'POST' ? { ...identity, ...JSON.parse(String(init.body)) } : profile)
    }
    if (url.pathname === '/api/v1/leaderboard') {
      const row = page === 1
        ? { ...profile, user_id: '9', rank: 1, nickname: '山风' }
        : { ...profile, user_id: '42', rank: 11 }
      return reply({ items: [row], total: 11, page, page_size: 10 })
    }
    if (url.pathname === '/api/v1/debates' && url.searchParams.get('page_size') === '10') {
      return reply({ items: page === 1 ? items : [debate('456')], page, total, page_size: 10 })
    }
    throw new Error('Unexpected request ' + url)
  })
  const auth = createAuthState()
  await auth.login({ username: 'alice', password: 'example-password' })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(h(ProfileView, { auth, onProfileUpdated: updated, onSelectDebate: selectDebate }))
  app.mount(host)
  mounted.push({ app, host })
  return host
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetcher)
})
afterEach(() => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
  vi.unstubAllGlobals()
})

it('展示真实资料、积分曲线和薄弱点，并保存编辑结果', async () => {
  const host = await mountProfile()
  await vi.waitFor(() => expect(host.querySelector('#profileDisplayName')?.textContent).toBe('青石'))
  expect(Array.from(host.querySelectorAll('.metric dd'), metric => metric.textContent)).toEqual(['1205', '50.0%', '复赛'])
  expect(host.querySelector('polyline.chart-trend')?.getAttribute('points')).toBe('52,150 456,16')
  expect(host.querySelector('path.chart-area')).not.toBeNull()
  expect(host.querySelectorAll('.chart-axis-label').length).toBeGreaterThanOrEqual(5)
  expect(host.textContent).toContain('草率归因')
  expect(host.textContent).toContain('暂无历史会话')
  host.querySelector<HTMLButtonElement>('[data-edit-profile]')!.click()
  await vi.waitFor(() => expect(document.querySelector('#profile-edit-form')).not.toBeNull())
  const form = document.querySelector<HTMLFormElement>('#profile-edit-form')!
  const nickname = form.querySelector<HTMLInputElement>('input')!
  nickname.value = '青松'
  nickname.dispatchEvent(new Event('input', { bubbles: true }))
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await vi.waitFor(() => expect(updated).toHaveBeenCalledWith(expect.objectContaining({ nickname: '青松', elo: 1205 })))
  expect(host.querySelector('#profileDisplayName')?.textContent).toBe('青松')
})

it('排行榜取回跨页的本人排名，并保留公开主页和分页入口', async () => {
  const host = await mountProfile()
  const details = host.querySelector<HTMLDetailsElement>('#eloLeaderboardDetails')!
  expect(details.open).toBe(true)
  await vi.waitFor(() => expect(details.textContent).toContain('我的排名 #11'))
  expect(details.querySelector('.rank-1')).not.toBeNull()
  expect(details.querySelector('a[href="#profile=9"]')?.textContent).toBe('山风')
  details.querySelectorAll<HTMLButtonElement>('nav button')[1]!.click()
  await vi.waitFor(() => expect(details.querySelector('a[href="#profile=42"]')?.textContent).toBe('青石'))
  expect(details.querySelector('.rank-entry.own')?.textContent).toContain('青石')
})

it('历史每页十条，完赛直达复盘，未完赛返回竞技场', async () => {
  const host = await mountProfile([
    debate(), { ...debate('124'), review_status: 'failed' }, { ...debate('125'), status: 'active', completed_rounds: 2 },
  ], 11)
  await vi.waitFor(() => expect(host.querySelector('a[href="#review=123"]')).not.toBeNull())
  expect(host.querySelector('[data-history-id="124"]')?.textContent).toContain('复盘失败')
  expect(host.querySelector('[data-history-id="125"]')?.textContent).toContain('未完赛')
  host.querySelectorAll<HTMLButtonElement>('#historyPager button')[1]!.click()
  await vi.waitFor(() => expect(host.querySelector('a[href="#review=456"]')).not.toBeNull())
  host.querySelectorAll<HTMLButtonElement>('#historyPager button')[0]!.click()
  await vi.waitFor(() => expect(host.querySelector('[data-profile-open="125"]')).not.toBeNull())
  host.querySelector<HTMLButtonElement>('[data-profile-open="125"]')!.click()
  expect(selectDebate).toHaveBeenCalledWith('125', undefined)
})
