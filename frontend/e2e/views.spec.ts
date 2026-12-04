import { expect, test, type Page, type Route } from '@playwright/test'
import type { Debate, Topic } from '../src/types/api'

const topics: Topic[] = Array.from({ length: 5 }, (_, i) => ({ id: String(i + 1), title: `浏览器辩题 ${i + 1}`, description: '讨论这项主张的利弊。' }))
const session = { user: { id: '42', username: 'browser_user' }, csrf_token: 'synthetic-csrf' }
function debate(id = '11', status: Debate['status'] = 'active'): Debate {
  return { id, topic: topics[0]!, user_stance: 'pro', ai_stance: 'con', mode: 'standard_4', total_rounds: 4, ai_style: 'logical', status, completed_rounds: status === 'completed' ? 4 : 0, created_at: '2026-11-14T00:00:00Z', updated_at: '2026-11-14T00:00:00Z' }
}
async function json(route: Route, data: unknown, status = 200) {
  await route.fulfill({ status, contentType: 'application/json', headers: { 'X-Request-ID': 'browser-request' }, body: JSON.stringify({ data, request_id: 'browser-request' }) })
}
async function failure(route: Route, status = 503, code = 'dependency_unavailable') {
  await route.fulfill({ status, contentType: 'application/json', headers: { 'X-Request-ID': 'browser-request' }, body: JSON.stringify({ error: { code, message: 'controlled mock failure' }, request_id: 'browser-request' }) })
}
async function api(page: Page, handler: (route: Route, url: URL) => Promise<void>) {
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/me') return json(route, session)
    if (url.pathname.startsWith('/api/v1/neon-catalog/') || url.pathname === '/api/v1/cup') return failure(route, 404, 'not_found')
    await handler(route, url)
  })
}

for (const stance of ['pro', 'con'] as const) {
  test(`T08 五题、${stance} 立场创建并交接竞技场`, async ({ page }) => {
    let creates = 0
    const result = { ...debate(), user_stance: stance, ai_stance: stance === 'pro' ? 'con' as const : 'pro' as const }
    await api(page, async (route, url) => {
      if (url.pathname === '/api/v1/topics') return json(route, { items: topics })
      if (url.pathname === '/api/v1/debates' && route.request().method() === 'POST') {
        creates++
        expect(route.request().postDataJSON()).toEqual({ topic_id: '2', user_stance: stance, ai_style: 'logical', pro_speaks_first: true })
        return json(route, result, 201)
      }
      if (url.pathname === '/api/v1/debates/11') return json(route, { debate: result, turns: [], summary_status: { status: 'not_started', attempt_version: null } })
      return failure(route, 404, 'not_found')
    })
    await page.goto('/#topics')
    await expect(page.locator('[data-topic-id]')).toHaveCount(5)
    await page.getByRole('button', { name: stance === 'pro' ? '我持正方' : '我持反方', exact: true }).click()
    await page.locator('[data-topic-id="2"] input').check()
    await page.locator('[data-topic-id="2"] .start-debate').click()
    await expect(page).toHaveURL(/#debate=11$/)
    await expect(page.getByText('已完成 0 / 4 轮')).toBeVisible()
    expect(creates).toBe(1)
  })
}

test('T11 历史分页、刷新与打开详情', async ({ page }) => {
  const items = Array.from({ length: 11 }, (_, i) => debate(String(i + 1), i === 10 ? 'active' : 'completed'))
  const pages: number[] = []
  await api(page, async (route, url) => {
    if (url.pathname === '/api/v1/debates') {
      const pageNo = Number(url.searchParams.get('page'))
      pages.push(pageNo)
      return json(route, { items: items.slice((pageNo - 1) * 10, pageNo * 10), total: 11, page: pageNo, page_size: 10 })
    }
    if (url.pathname === '/api/v1/debates/11') return json(route, { debate: { ...items[10]!, status: 'active', completed_rounds: 0 }, turns: [], summary_status: { status: 'not_started', attempt_version: null } })
    return failure(route, 404, 'not_found')
  })
  await page.goto('/#history')
  await expect(page.locator('[data-history-id]')).toHaveCount(10)
  await page.getByRole('button', { name: '下一页', exact: true }).click()
  await expect(page.locator('[data-history-id]')).toHaveCount(1)
  await page.getByRole('button', { name: '刷新历史', exact: true }).click()
  await expect.poll(() => pages.length).toBe(3)
  await page.locator('[data-profile-open="11"]').click()
  await expect(page).toHaveURL(/#debate=11$/)
  await expect(page.getByText('已完成 0 / 4 轮')).toBeVisible()
})

test('移动端空题库可切换导航且无横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await api(page, async (route, url) => {
    if (url.pathname === '/api/v1/topics') return json(route, { items: [] })
    if (url.pathname === '/api/v1/debates') return json(route, { items: [], total: 0, page: 1, page_size: 10 })
    return failure(route, 404, 'not_found')
  })
  await page.goto('/#topics')
  await expect(page.getByText('暂无可用辩题，请稍后刷新。')).toBeVisible()
  await expect(page.locator('.start-debate')).toHaveCount(0)
  await page.getByRole('button', { name: '菜单', exact: true }).click()
  await page.locator('[data-view-tab="history"]').click()
  await expect(page.getByText('暂无历史会话，前往辩题列表开始一次练习吧。')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('创建结果不明时锁定开辩并允许切换到历史核实', async ({ page }) => {
  let creates = 0
  await api(page, async (route, url) => {
    if (url.pathname === '/api/v1/topics') return json(route, { items: topics })
    if (url.pathname === '/api/v1/debates' && route.request().method() === 'POST') {
      creates++
      return route.abort('failed')
    }
    if (url.pathname === '/api/v1/debates') return json(route, { items: [debate()], total: 1, page: 1, page_size: 10 })
    return failure(route, 404, 'not_found')
  })
  await page.goto('/#topics')
  await page.locator('[data-topic-id="1"] input').check()
  await page.locator('[data-topic-id="1"] .start-debate').click()
  await expect(page.getByText('创建结果尚未确认。', { exact: false })).toBeVisible()
  await expect(page.locator('[data-topic-id="1"] .start-debate')).toBeDisabled()
  await page.locator('[data-view-tab="history"]').click()
  await expect(page.locator('[data-history-id]')).toHaveCount(1)
  expect(creates).toBe(1)
})
