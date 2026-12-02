// @vitest-environment jsdom
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import FirstTurnPanel from './FirstTurnPanel.vue'
import { createAuthState } from '../../auth/state'
import type { DebateDetail, Turn } from '../../types/api'

const fetcher = vi.fn<typeof fetch>()
const time = '2026-11-19T00:00:00Z'
let app: App | undefined
let host: HTMLDivElement

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ data, request_id: 'ui' }), {
    status, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'ui' },
  })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

// 完赛四轮：isDetail 要求 completed_rounds 与实际 completed 轮数一致，否则详情被拒。
function turn(roundNo: number): Turn {
  return {
    id: String(100 + roundNo),
    round_no: roundNo,
    client_request_id: `550e8400-e29b-41d4-a716-44665544000${roundNo}`,
    status: 'completed',
    attempt_version: 1,
    error_code: null,
    messages: [
      { id: String(200 + roundNo * 2), role: 'user', content: `第 ${roundNo} 轮用户原文`, created_at: time },
      { id: String(201 + roundNo * 2), role: 'assistant', content: `第 ${roundNo} 轮 AI 回复`, created_at: time },
    ],
  }
}

function detail(): DebateDetail {
  return {
    debate: {
      id: '123', topic: { id: '1', title: '开放考核', description: '说明' },
      user_stance: 'pro', ai_stance: 'con', ai_style: 'logical', mode: 'standard_4',
      total_rounds: 4, status: 'completed', completed_rounds: 4, created_at: time, updated_at: time,
    },
    turns: [turn(1), turn(2), turn(3), turn(4)],
    summary_status: { status: 'not_started', attempt_version: null },
  }
}

async function mount(customDetail?: () => DebateDetail, annotationBatches: unknown[] = []) {
  fetcher.mockImplementation(async input => {
    const url = String(input)
    if (url.endsWith('/strategy')) return json({ status: 'not_started', attempt_version: null })
    if (url.endsWith('/annotations')) return json({ items: annotationBatches })
    if (url.endsWith('/debates/123')) return json(customDetail ? customDetail() : detail())
    throw new Error(`不允许的测试请求: ${url}`)
  })
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(h(FirstTurnPanel, { auth: createAuthState(), route: '#debate=123' }))
  app.mount(host)
  await vi.waitFor(() => expect(host.querySelector('.finish-banner')).not.toBeNull())
  await nextTick()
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

it('完赛收口保留原文与复盘入口', async () => {
  await mount()
  expect(host.querySelector('a[href="#review=123"]')).not.toBeNull()
  expect(host.querySelector('[data-first-turn]')).toBeNull()
  expect(host.querySelector('[data-summary-panel], [data-review-panel]')).toBeNull()
  expect(host.textContent).toContain('第 1 轮用户原文')
  expect(fetcher.mock.calls.some(([input]) => /\/(review|repractice)$/.test(String(input)))).toBe(false)
})

it('完赛局隐藏赛中锦囊，侧栏改为赛后状态卡与复盘入口', async () => {
  await mount()
  expect(host.querySelector('.tactical-hints')).toBeNull()
  expect(host.textContent).not.toContain('点击锦囊可填入输入框')
  const card = host.querySelector<HTMLElement>('[data-post-match]')!
  expect(card).not.toBeNull()
  expect(card.textContent).toContain('本场已收官')
  expect(card.querySelector('a[href="#review=123"]')).not.toBeNull()
})

it('历史完赛局遥测只说明实时采集，不误报为异常', async () => {
  await mount()
  const telemetry = host.querySelector('.telemetry-data')!
  expect(telemetry.textContent).toContain('仅实时流式采集')
  expect(telemetry.textContent).not.toContain('暂无计量')
  expect(telemetry.textContent).not.toContain('暂无片段')
  expect(telemetry.textContent).not.toContain('本场完整轨迹')
})

it('AI 工具箱默认收进 52px 停靠栏，可由入口展开并记忆状态', async () => {
  await mount()
  const toolbox = host.querySelector<HTMLElement>('[data-arena-toolbox]')!
  expect(toolbox.dataset.drawerOpen).toBe('false')
  expect(host.querySelector('[data-arena-dock-tab="coach"]')?.textContent).toContain('批注')
  expect(host.querySelector('[data-arena-dock-tab="clash"]')?.textContent).toContain('图谱')
  expect(host.querySelector('[data-arena-dock-tab="stream"]')?.textContent).toContain('动态')

  host.querySelector<HTMLButtonElement>('[data-arena-dock-tab="clash"]')!.click()
  await nextTick()
  expect(toolbox.dataset.drawerOpen).toBe('true')
  expect(host.querySelector('[data-arena-tab="clash"]')?.getAttribute('aria-selected')).toBe('true')
  expect(localStorage.getItem('siyige.arena.drawer')).toBe('open')

  host.querySelector<HTMLButtonElement>('[data-drawer-close]')!.click()
  await nextTick()
  expect(toolbox.dataset.drawerOpen).toBe('false')
  expect(localStorage.getItem('siyige.arena.drawer')).toBe('closed')

  host.querySelector<HTMLButtonElement>('[data-arena-toolbox-toggle]')!.click()
  await nextTick()
  expect(toolbox.dataset.drawerOpen).toBe('true')

  app?.unmount()
  host.remove()
  await mount()
  expect(host.querySelector<HTMLElement>('[data-arena-toolbox]')?.dataset.drawerOpen).toBe('true')
})

it('收起状态下点击行内高亮批注会自动展开并聚焦行内批注', async () => {
  const batch = [{
    turn_id: '10',
    round_no: 1,
    status: 'completed',
    attempt_version: 1,
    items: [{
      category: 'fallacy',
      label: '因果倒置',
      reason: '**诊断**说明',
      improvement: '**改写**建议',
      anchor: { message_id: '202', quote: '第 1 轮用户原文', start_cp: 0, end_cp: 9, resolved: true },
      turn_no: 1,
      role: 'user',
    }],
  }]
  await mount(undefined, batch)
  const toolbox = host.querySelector<HTMLElement>('[data-arena-toolbox]')!
  const marker = await vi.waitFor(() => {
    const value = host.querySelector<HTMLElement>('[data-annotation-keys]')
    expect(value).not.toBeNull()
    return value!
  })
  expect(toolbox.dataset.drawerOpen).toBe('false')

  marker.click()
  await vi.waitFor(() => expect(toolbox.dataset.drawerOpen).toBe('true'))
  expect(host.querySelector('[data-arena-tab="coach"]')?.getAttribute('aria-selected')).toBe('true')
  expect(localStorage.getItem('siyige.arena.drawer')).toBe('open')
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('data-annotation-detail')).not.toBeNull())
})

it('对话气泡按安全 Markdown 渲染，不出现裸露的星号', async () => {
  const withMarkdown = detail()
  withMarkdown.turns[0]!.messages[0]!.content = '这是**重点**句子，另有 *强调* 与 `代码`。'
  withMarkdown.turns[0]!.messages[1]!.content = '- 第一条\n- 第二条'
  await mount(() => withMarkdown)
  const userBody = host.querySelector('[data-message-id="202"] [data-message-content]')!
  expect(userBody.querySelector('strong')?.textContent).toBe('重点')
  expect(userBody.querySelector('em')?.textContent).toBe('强调')
  expect(userBody.querySelector('code')?.textContent).toBe('代码')
  expect(userBody.textContent).not.toContain('**')
  const assistantBody = host.querySelector('[data-message-id="203"] [data-message-content]')!
  expect(assistantBody.querySelectorAll('ul li')).toHaveLength(2)
})

it('重开保留目录辩题、辩手、持方和难度', async () => {
  const original = detail()
  Object.assign(original.debate, { neon_topic_id: '20', neon_opponent_id: '21', difficulty: 'varsity', practice: true })
  const replacement = { ...original.debate, id: '124', status: 'active', completed_rounds: 0 }
  fetcher.mockImplementation(async input => {
    const url = String(input)
    if (url.endsWith('/auth/login')) return json({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf' })
    if (url.endsWith('/debates/123')) return json(original)
    if (url.endsWith('/debates')) return json(replacement, 201)
    return json({ items: [] })
  })
  const auth = createAuthState()
  await auth.login({ username: 'alice', password: 'example-password' })
  const restarted = vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(h(FirstTurnPanel, { auth, route: '#debate=123', onRestarted: restarted }))
  app.mount(host)
  await vi.waitFor(() => expect(host.querySelector('.finish-banner')).not.toBeNull())
  const restart = [...host.querySelectorAll('button')].find(button => button.textContent?.includes('重开本局'))
  expect(restart).toBeDefined()
  restart!.click()
  await vi.waitFor(() => expect(restarted).toHaveBeenCalledWith(replacement))
  const request = fetcher.mock.calls.find(([url]) => url === '/api/v1/debates')!
  expect(JSON.parse(String(request[1]?.body))).toEqual({
    neon_topic_id: '20', neon_opponent_id: '21', user_stance: 'pro', ai_style: 'logical', difficulty: 'varsity', practice: true,
  })
})

it('429 建轮拒绝后保留输入框文字并立即恢复发送按钮', async () => {
  const active: DebateDetail = {
    debate: {
      id: '123', topic: { id: '1', title: '开放考核', description: '说明' },
      user_stance: 'pro', ai_stance: 'con', ai_style: 'logical', mode: 'standard_4',
      total_rounds: 4, status: 'active', completed_rounds: 0, created_at: time, updated_at: time,
    },
    turns: [],
    summary_status: { status: 'not_started', attempt_version: null },
  }
  fetcher.mockImplementation(async input => {
    const url = String(input)
    if (url.endsWith('/auth/login')) return json({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf' })
    if (url.endsWith('/turns/stream')) {
      return new Response(JSON.stringify({ error: { code: 'rate_limited', message: 'too many' }, request_id: 'ui' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'ui', 'Retry-After': '60' },
      })
    }
    if (url.endsWith('/debates/123')) return json(active)
    if (url.endsWith('/annotations')) return json({ items: [] })
    if (url.endsWith('/arena')) return json({ rounds: [], hints: [] })
    throw new Error(`不允许的测试请求: ${url}`)
  })
  const auth = createAuthState()
  await auth.login({ username: 'alice', password: 'example-password' })
  history.replaceState(null, '', '/#debate=123')
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(h(FirstTurnPanel, { auth, route: '#debate=123' }))
  app.mount(host)
  const textarea = await vi.waitFor(() => {
    const value = host.querySelector<HTMLTextAreaElement>('#first-content')
    expect(value).not.toBeNull()
    return value!
  })
  textarea.value = '原文必须保留'
  textarea.dispatchEvent(new Event('input'))
  await nextTick()
  const send = host.querySelector<HTMLButtonElement>('.composer-send')!
  expect(send.disabled).toBe(false)
  send.click()
  await vi.waitFor(() => expect(host.querySelector('.notice-inline')?.textContent).toContain('60 秒'))
  expect(textarea.value).toBe('原文必须保留')
  expect(textarea.disabled).toBe(false)
  expect(send.disabled).toBe(false)
  const detailGets = fetcher.mock.calls.filter(([input, init]) => String(input) === '/api/v1/debates/123' && init?.method === 'GET')
  expect(detailGets).toHaveLength(1)
  expect(sessionStorage.getItem('siyige.arena.draft.123.1')).toBe('原文必须保留')
})

it('发送即刻上屏乐观气泡，明确失败后恢复草稿且不丢字', async () => {
  const active: DebateDetail = {
    debate: {
      id: '123', topic: { id: '1', title: '开放考核', description: '说明' },
      user_stance: 'pro', ai_stance: 'con', ai_style: 'logical', mode: 'standard_4',
      total_rounds: 4, status: 'active', completed_rounds: 0, created_at: time, updated_at: time,
    },
    turns: [],
    summary_status: { status: 'not_started', attempt_version: null },
  }
  const stream = deferred<Response>()
  fetcher.mockImplementation(async input => {
    const url = String(input)
    if (url.endsWith('/auth/login')) return json({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf' })
    if (url.endsWith('/turns/stream')) return stream.promise
    if (url.endsWith('/debates/123')) return json(active)
    if (url.endsWith('/annotations')) return json({ items: [] })
    if (url.endsWith('/arena')) return json({ rounds: [], hints: [] })
    throw new Error(`不允许的测试请求: ${url}`)
  })
  const auth = createAuthState()
  await auth.login({ username: 'alice', password: 'example-password' })
  history.replaceState(null, '', '/#debate=123')
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(h(FirstTurnPanel, { auth, route: '#debate=123' }))
  app.mount(host)
  const textarea = await vi.waitFor(() => {
    const value = host.querySelector<HTMLTextAreaElement>('#first-content')
    expect(value).not.toBeNull()
    return value!
  })
  textarea.value = '立即上屏原文'
  textarea.dispatchEvent(new Event('input'))
  await nextTick()
  host.querySelector<HTMLButtonElement>('.composer-send')!.click()
  await nextTick()
  await nextTick()

  expect(textarea.value).toBe('')
  expect(host.querySelector('[data-optimistic-round="1"]')?.textContent).toContain('立即上屏原文')

  stream.resolve(new Response(JSON.stringify({ error: { code: 'rate_limited', message: 'too many' }, request_id: 'ui' }), {
    status: 429,
    headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'ui', 'Retry-After': '60' },
  }))
  await vi.waitFor(() => expect(host.querySelector('.notice-inline')?.textContent).toContain('60 秒'))
  expect(textarea.value).toBe('立即上屏原文')
  expect(host.querySelector('[data-optimistic-round="1"]')).toBeNull()
})

it('未发送草稿按会话与轮次跨组件卸载恢复', async () => {
  const active: DebateDetail = {
    debate: {
      id: '123', topic: { id: '1', title: '开放考核', description: '说明' },
      user_stance: 'pro', ai_stance: 'con', ai_style: 'logical', mode: 'standard_4',
      total_rounds: 4, status: 'active', completed_rounds: 0, created_at: time, updated_at: time,
    },
    turns: [],
    summary_status: { status: 'not_started', attempt_version: null },
  }
  fetcher.mockImplementation(async input => {
    const url = String(input)
    if (url.endsWith('/debates/123')) return json(active)
    if (url.endsWith('/annotations')) return json({ items: [] })
    if (url.endsWith('/arena')) return json({ rounds: [], hints: [] })
    throw new Error(`不允许的测试请求: ${url}`)
  })
  history.replaceState(null, '', '/#debate=123')
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(h(FirstTurnPanel, { auth: createAuthState(), route: '#debate=123' }))
  app.mount(host)
  const textarea = await vi.waitFor(() => {
    const value = host.querySelector<HTMLTextAreaElement>('#first-content')
    expect(value).not.toBeNull()
    return value!
  })
  textarea.value = '跨页保留的草稿'
  textarea.dispatchEvent(new Event('input'))
  await nextTick()
  expect(sessionStorage.getItem('siyige.arena.draft.123.1')).toBe('跨页保留的草稿')

  app.unmount()
  host.remove()
  app = undefined

  host = document.createElement('div')
  document.body.append(host)
  app = createApp(h(FirstTurnPanel, { auth: createAuthState(), route: '#debate=123' }))
  app.mount(host)
  const restored = await vi.waitFor(() => {
    const value = host.querySelector<HTMLTextAreaElement>('#first-content')
    expect(value?.value).toBe('跨页保留的草稿')
    return value!
  })
  expect(restored.value).toBe('跨页保留的草稿')
  expect(host.textContent).not.toContain('已恢复上次未发送的草稿')
})

it('发送确认落库后清理对应轮次草稿并进入下一轮', async () => {
  const active: DebateDetail = {
    debate: {
      id: '123', topic: { id: '1', title: '开放考核', description: '说明' },
      user_stance: 'pro', ai_stance: 'con', ai_style: 'logical', mode: 'standard_4',
      total_rounds: 4, status: 'active', completed_rounds: 0, created_at: time, updated_at: time,
    },
    turns: [],
    summary_status: { status: 'not_started', attempt_version: null },
  }
  let controller!: ReadableStreamDefaultController<Uint8Array>
  let sent: { content: string; client_request_id: string } | null = null
  fetcher.mockImplementation(async (input, init) => {
    const url = String(input)
    if (url.endsWith('/auth/login')) return json({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf' })
    if (url.endsWith('/turns/stream')) {
      sent = JSON.parse(String(init?.body)) as { content: string; client_request_id: string }
      return new Response(new ReadableStream<Uint8Array>({
        start(value) { controller = value },
      }), { headers: { 'Content-Type': 'text/event-stream', 'X-Request-ID': 'ui' } })
    }
    if (url.endsWith('/debates/123')) return json(active)
    if (url.endsWith('/annotations')) return json({ items: [] })
    if (url.endsWith('/arena')) return json({ rounds: [], hints: [] })
    throw new Error(`不允许的测试请求: ${url}`)
  })
  const auth = createAuthState()
  await auth.login({ username: 'alice', password: 'example-password' })
  history.replaceState(null, '', '/#debate=123')
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(h(FirstTurnPanel, { auth, route: '#debate=123' }))
  app.mount(host)
  const textarea = await vi.waitFor(() => {
    const value = host.querySelector<HTMLTextAreaElement>('#first-content')
    expect(value).not.toBeNull()
    return value!
  })
  textarea.value = '确认落库后清理'
  textarea.dispatchEvent(new Event('input'))
  await nextTick()
  expect(sessionStorage.getItem('siyige.arena.draft.123.1')).toBe('确认落库后清理')
  const sendButton = host.querySelector<HTMLButtonElement>('.composer-send')!
  expect(sendButton.disabled).toBe(false)
  sendButton.click()
  await vi.waitFor(() => expect(fetcher.mock.calls.map(([input]) => String(input))).toContain('/api/v1/debates/123/turns/stream'))
  await vi.waitFor(() => expect(controller).toBeDefined())
  const sentBody = sent as { content: string; client_request_id: string } | null
  expect(sentBody?.content).toBe('确认落库后清理')
  const turn: Turn = {
    id: '9', round_no: 1, client_request_id: sentBody!.client_request_id, status: 'completed',
    attempt_version: 1, error_code: null,
    messages: [
      { id: '10', role: 'user', content: sentBody!.content, created_at: time },
      { id: '11', role: 'assistant', content: '已落库的 AI 回复', created_at: time },
    ],
  }
  const frame = (event: string, data: unknown) => controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
  frame('start', { turn_id: '9', request_id: 'ui' })
  expect(host.textContent).not.toContain('教练扫描：开始生成本轮批注与攻防建议')
  frame('done', { turn, completed_rounds: 1, status: 'active' })
  controller.close()
  await vi.waitFor(() => expect(sessionStorage.getItem('siyige.arena.draft.123.1')).toBeNull())
  await vi.waitFor(() => expect(host.textContent).toContain('第 2 轮发言'))
  const progressLog = host.querySelector('[data-progress-log]')?.textContent ?? ''
  const savedAt = progressLog.indexOf('第 1 轮已保存')
  const coachAt = progressLog.indexOf('教练扫描：开始生成本轮批注与攻防建议')
  expect(savedAt).toBeGreaterThanOrEqual(0)
  expect(coachAt).toBeGreaterThanOrEqual(0)
  // 最新在前：教练扫描应排在本轮保存日志之前（即更晚发生）。
  expect(coachAt).toBeLessThan(savedAt)
  expect(host.querySelector<HTMLTextAreaElement>('#first-content')?.value).toBe('')
})
