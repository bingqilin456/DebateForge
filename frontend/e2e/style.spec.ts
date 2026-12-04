import { expect, test, type Page, type Route } from '@playwright/test'
import type { Debate, Topic } from '../src/types/api'

const topics: Topic[] = [{ id: '1', title: '浏览器流派辩题', description: '比较条件与证据。' }]
const session = { user: { id: '42', username: 'style_browser_mock' }, csrf_token: 'synthetic-style-csrf' }
const debate: Debate = {
  id: '11', topic: topics[0]!, user_stance: 'pro', ai_stance: 'con', ai_style: 'data', mode: 'standard_4', total_rounds: 4,
  status: 'active', completed_rounds: 0, created_at: '2026-11-15T00:00:00Z', updated_at: '2026-11-15T00:00:00Z',
}

async function json(route: Route, data: unknown, status = 200) {
  await route.fulfill({ status, contentType: 'application/json', headers: { 'X-Request-ID': 'style-browser-mock' }, body: JSON.stringify({ data, request_id: 'style-browser-mock' }) })
}

async function failure(route: Route, status = 404, code = 'not_found') {
  await route.fulfill({ status, contentType: 'application/json', headers: { 'X-Request-ID': 'style-browser-mock' }, body: JSON.stringify({ error: { code, message: 'controlled mock failure' }, request_id: 'style-browser-mock' }) })
}

async function api(page: Page, handler: (route: Route, url: URL) => Promise<void>) {
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/api/v1/auth/me') return json(route, session)
    if (url.pathname === '/api/v1/topics') return json(route, { items: topics })
    if (url.pathname.startsWith('/api/v1/neon-catalog/') || url.pathname === '/api/v1/cup') return failure(route)
    await handler(route, url)
  })
}

test('T14 浏览器 Mock：从 AI 辩手卡选择流派并保存服务端流派', async ({ page }) => {
  const bodies: unknown[] = []
  await api(page, async (route, url) => {
    if (url.pathname === '/api/v1/debates' && route.request().method() === 'POST') {
      bodies.push(route.request().postDataJSON())
      return json(route, debate, 201)
    }
    if (url.pathname === '/api/v1/debates/11') return json(route, { debate, turns: [], summary_status: { status: 'not_started', attempt_version: null } })
    return failure(route)
  })
  await page.goto('/#topics')
  await expect(page.locator('[data-topic-id="1"] input')).toBeVisible()
  await page.locator('[data-opponent-id="data"] .persona-select').click()
  await page.locator('[data-topic-id="1"] input').check()
  await page.locator('[data-topic-id="1"] .start-debate').click()
  await expect(page).toHaveURL(/#debate=11$/)
  await expect(page.locator('[data-ai-style="data"]')).toBeVisible()
  expect(bodies).toEqual([{ topic_id: '1', user_stance: 'pro', ai_style: 'data', pro_speaks_first: true }])
})

test('T14 浏览器 Mock：反方持方可关闭正方先手并按当前选择创建', async ({ page }) => {
  const bodies: unknown[] = []
  const result = { ...debate, user_stance: 'con' as const, ai_stance: 'pro' as const }
  await api(page, async (route, url) => {
    if (url.pathname === '/api/v1/debates' && route.request().method() === 'POST') {
      bodies.push(route.request().postDataJSON())
      return json(route, result, 201)
    }
    if (url.pathname === '/api/v1/debates/11') return json(route, { debate: result, turns: [], summary_status: { status: 'not_started', attempt_version: null } })
    return failure(route)
  })
  await page.goto('/#topics')
  await expect(page.locator('[data-topic-id="1"] input')).toBeVisible()
  await page.getByRole('button', { name: '我持反方', exact: true }).click()
  await page.getByLabel('默认正方先发言').uncheck({ force: true })
  await page.locator('[data-topic-id="1"] input').check()
  await page.locator('[data-topic-id="1"] .start-debate').click()
  await expect(page).toHaveURL(/#debate=11$/)
  expect(bodies).toEqual([{ topic_id: '1', user_stance: 'con', ai_style: 'logical', pro_speaks_first: false }])
})
