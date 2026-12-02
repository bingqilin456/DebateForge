// @vitest-environment jsdom
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import FirstTurnPanel from './FirstTurnPanel.vue'
import { createAuthState } from '../../auth/state'
import type { Debate, DebateDetail } from '../../types/api'

const fetcher = vi.fn<typeof fetch>()
const time = '2026-12-01T00:00:00Z'
let app: App | undefined
let host: HTMLDivElement

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ data, request_id: 'ui' }), {
    status, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'ui' },
  })
}

function failure(status: number) {
  return new Response(JSON.stringify({ error: { code: 'dependency_unavailable', message: 'unavailable' }, request_id: 'ui' }), {
    status, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'ui' },
  })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function debate(overrides: Partial<Debate> = {}): Debate {
  return {
    id: '123',
    topic: { id: '1', title: '反方如何接续反击', description: '说明' },
    user_stance: 'con',
    ai_stance: 'pro',
    mode: 'standard_4',
    ai_style: 'logical',
    total_rounds: 4,
    status: 'active',
    completed_rounds: 0,
    pro_speaks_first: true,
    opening_status: 'pending',
    created_at: time,
    updated_at: time,
    ...overrides,
  }
}

function detail(value: Debate): DebateDetail {
  return {
    debate: value,
    turns: [],
    summary_status: { status: 'not_started', attempt_version: null },
  }
}

function mockBase(openOpening: (init?: RequestInit) => Promise<Response>, current: () => DebateDetail) {
  fetcher.mockImplementation(async (input, init) => {
    const url = String(input)
    if (url.endsWith('/auth/login')) return json({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf' })
    if (url.endsWith('/debates/123/opening')) return openOpening(init)
    if (url.endsWith('/debates/123')) return json(current())
    if (url.endsWith('/annotations')) return json({ items: [] })
    if (url.endsWith('/arena')) return json({ rounds: [], hints: [] })
    if (url.endsWith('/strategy')) return json({ status: 'not_started', attempt_version: null })
    throw new Error(`不允许的测试请求: ${url}`)
  })
}

async function mount() {
  const auth = createAuthState()
  await auth.login({ username: 'alice', password: 'example-password' })
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(h(FirstTurnPanel, { auth, route: '#debate=123' }))
  app.mount(host)
}

beforeEach(() => {
  fetcher.mockReset()
  vi.stubGlobal('fetch', fetcher)
  sessionStorage.clear()
  localStorage.clear()
  history.replaceState(null, '', '/#debate=123')
})

afterEach(() => {
  app?.unmount()
  host?.remove()
  vi.unstubAllGlobals()
})

it('反方持方自动请求一次正方开篇，生成中禁用首轮发送，完成后展示开篇原文', async () => {
  const opening = deferred<Response>()
  let openingCalls = 0
  let completed = false
  mockBase(init => {
    openingCalls++
    expect(init?.method).toBe('POST')
    return opening.promise
  }, () => detail(completed
    ? debate({ opening_status: 'completed', opening_content: '正方开篇 **核心判准** 原文' })
    : debate()))

  await mount()
  await vi.waitFor(() => expect(host.querySelector('[data-opening-loading]')).not.toBeNull())
  expect(openingCalls).toBe(1)
  expect(host.textContent).toContain('正方一辩（AI）')
  expect(host.textContent).toContain('正在立论')
  const progressLog = host.querySelector('[data-progress-log]')?.textContent ?? ''
  const readyAt = progressLog.indexOf('会话已就绪')
  const openingAt = progressLog.indexOf('正方一辩（AI）开始开篇立论')
  expect(readyAt).toBeGreaterThanOrEqual(0)
  expect(openingAt).toBeGreaterThanOrEqual(0)
  // 最新在前：开篇日志应出现在“会话已就绪”之前。
  expect(openingAt).toBeLessThan(readyAt)

  const textarea = host.querySelector<HTMLTextAreaElement>('#first-content')!
  textarea.value = '我的反击'
  textarea.dispatchEvent(new Event('input'))
  await nextTick()
  const send = host.querySelector<HTMLButtonElement>('.composer-send')!
  expect(send.disabled).toBe(true)
  expect(send.textContent).toContain('等待正方立论')

  completed = true
  opening.resolve(json(debate({ opening_status: 'completed', opening_content: '正方开篇 **核心判准** 原文' })))
  await vi.waitFor(() => expect(host.querySelector('[data-opening-content]')?.textContent).toContain('正方开篇'))
  expect(host.querySelector('[data-opening-body] strong')?.textContent).toBe('核心判准')
  await vi.waitFor(() => expect(send.disabled).toBe(false))
  expect(openingCalls).toBe(1)
})

it('开篇失败时提供重试入口，重试成功后恢复可直接反击', async () => {
  let attempts = 0
  let completed = false
  mockBase(async () => {
    attempts++
    if (attempts === 1) return failure(503)
    completed = true
    return json(debate({ opening_status: 'completed', opening_content: '重试后的正方立论' }))
  }, () => detail(completed
    ? debate({ opening_status: 'completed', opening_content: '重试后的正方立论' })
    : debate()))

  await mount()
  const retry = await vi.waitFor(() => {
    const value = host.querySelector<HTMLButtonElement>('[data-retry-opening]')
    expect(value).not.toBeNull()
    return value!
  })
  expect(host.querySelector('[data-opening-loading]')).toBeNull()
  retry.click()
  await vi.waitFor(() => expect(host.querySelector('[data-opening-content]')?.textContent).toContain('重试后的正方立论'))
  expect(attempts).toBe(2)
})

it('反方先手局 AI 回复显示正方二辩与攻辩环节，不重复开篇立论', async () => {
  const current: DebateDetail = {
    debate: debate({ opening_status: 'completed', opening_content: '正方开篇原文', completed_rounds: 1 }),
    turns: [{
      id: '9', round_no: 1, client_request_id: '550e8400-e29b-41d4-a716-446655440009',
      status: 'completed', attempt_version: 1, error_code: null,
      messages: [
        { id: '10', role: 'user', content: '反方一辩立论', created_at: time },
        { id: '11', role: 'assistant', content: '正方二辩攻辩回应', created_at: time },
      ],
    }],
    summary_status: { status: 'not_started', attempt_version: null },
  }
  mockBase(async () => { throw new Error('本局开篇已完成，不应再次请求') }, () => current)

  await mount()
  await vi.waitFor(() => expect(host.querySelector('[data-opening-content]')).not.toBeNull())
  const user = host.querySelector('[data-message-id="10"] .message-label')!
  const assistant = host.querySelector('[data-message-id="11"] .message-label')!
  const assistantStage = host.querySelector('[data-message-id="11"] .message-stage')!
  expect(user.textContent).toContain('反方一辩')
  expect(assistant.textContent).toContain('正方二辩')
  expect(assistantStage.textContent).toContain('攻辩')
  expect(assistantStage.textContent).not.toContain('立论')
})
