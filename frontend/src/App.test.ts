// @vitest-environment jsdom
import { createApp, h, nextTick, type App as VueApp } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App.vue'
import { createAuthState } from './auth/state'
import type { Turn } from './types/api'

const fetchMock = vi.fn<typeof fetch>()
let app: VueApp | undefined
let host: HTMLDivElement
function response(data: unknown, status = 200) {
  return new Response(JSON.stringify({ data, request_id: 'req-app' }), { status, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'req-app' } })
}
function streamResponse(turn: Turn, completed: number, total: number) {
  const frame = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  return new Response(frame('start', { turn_id: turn.id, request_id: 'req-app' })
    + frame('done', { turn, completed_rounds: completed, status: completed === total ? 'completed' : 'active' }),
  { headers: { 'Content-Type': 'text/event-stream', 'X-Request-ID': 'req-app' } })
}
function failure(status: number, code: string) {
  return new Response(JSON.stringify({ error: { code, message: '受控错误' }, request_id: 'req-app' }), { status, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'req-app' } })
}
function mount() {
  host = document.createElement('div'); document.body.append(host)
  const auth = createAuthState()
  app = createApp(h(App, { auth })); app.mount(host)
  return auth
}
async function settle() { await vi.waitFor(() => expect(fetchMock.mock.results.every(r => r.type === 'return')).toBe(true)); await new Promise(resolve => setTimeout(resolve, 20)); await nextTick() }
function click(label: string) {
  const button = [...host.querySelectorAll('button')].find(el => el.textContent?.includes(label))
  if (!button) throw new Error(`缺少按钮 ${label}`)
  button.click()
}
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); history.replaceState(null, '', '/'); })
afterEach(() => { app?.unmount(); host?.remove(); vi.unstubAllGlobals() })

it('访客可以直达示例复盘，示例不读取私有对局或调用生成接口', async () => {
  fetchMock.mockResolvedValue(failure(401, 'unauthenticated'))
  mount()
  await vi.waitFor(() => expect(host.querySelector('input[name="password"]')).not.toBeNull())
  click('看完整复盘示例')
  await nextTick()
  expect(location.hash).toBe('#review')
  expect(host.querySelector('[aria-label="示例复盘"]')).not.toBeNull()
  expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(['/api/v1/auth/me'])
})

it('手机菜单可收合，并打开道场的逻辑排雷', async () => {
  fetchMock.mockImplementation(async url => String(url).endsWith('/auth/me')
    ? response({ user: { id: '42', username: 'alice' }, csrf_token: 'memory-only' })
    : response({ items: [] }))
  mount()
  await vi.waitFor(() => expect(host.querySelector('[data-view-nav]')).not.toBeNull())
  expect(host.querySelectorAll('[data-view-tab]')).toHaveLength(5)
  const menu = host.querySelector<HTMLButtonElement>('[aria-controls="neon-navigation"]')!
  menu.click(); await nextTick()
  expect(menu.getAttribute('aria-expanded')).toBe('true')
  click('思辨道场'); await nextTick()
  expect(menu.getAttribute('aria-expanded')).toBe('false')
  expect(host.textContent).toContain('30 秒逻辑排雷')
})

it('恢复失败提供显式恢复入口；503 不伪装未登录', async () => {
  fetchMock.mockResolvedValue(failure(503, 'dependency_unavailable'))
  const auth = mount()
  await vi.waitFor(() => expect(host.textContent).toContain('恢复登录状态'))
  await settle()
  expect(auth.state.status).toBe('unknown')
  expect(host.querySelector('input[name="password"]')).toBeNull()
  fetchMock.mockResolvedValue(failure(401, 'unauthenticated'))
  click('恢复登录状态')
  await vi.waitFor(() => expect(host.querySelector('input[name="password"]')).not.toBeNull())
})

it('正式入口恢复认证、读取真实形状辩题、创建首轮并以纯文本展示', async () => {
  const debate = { id: '123', topic: { id: '1', title: '开放考核', description: '讨论学习' }, user_stance: 'con', ai_stance: 'pro', mode: 'quick_3', ai_style: 'logical', total_rounds: 3, status: 'active', completed_rounds: 0, created_at: '2026-11-09T00:00:00Z', updated_at: '2026-11-09T00:00:00Z' }
  fetchMock.mockImplementation(async (url, init) => {
    if (String(url).endsWith('/auth/me')) return response({ user: { id: '42', username: 'alice' }, csrf_token: 'memory-only' })
    if (String(url).endsWith('/topics')) return response({ items: [debate.topic] })
    if (String(url).endsWith('/auth/logout')) return failure(503, 'dependency_unavailable')
    if (String(url).endsWith('/debates/123')) return response({ debate, turns: [], summary_status: { status: 'not_started', attempt_version: null } })
    if (String(url).endsWith('/strategy')) return response({ status: 'not_started', attempt_version: null })
    if (String(url).endsWith('/turns/stream')) {
      const body = JSON.parse(String(init?.body)) as { client_request_id: string; content: string }
      return streamResponse({ id: '2', round_no: 1, client_request_id: body.client_request_id, status: 'completed', attempt_version: 1, error_code: null, messages: [ { id: '3', role: 'user', content: body.content, created_at: debate.created_at }, { id: '4', role: 'assistant', content: '<img src=x onerror=alert(1)>', created_at: debate.created_at } ] }, 1, debate.total_rounds)
    }
    return response(debate, 201)
  })
  mount()
  await vi.waitFor(() => expect(host.querySelector('[data-topic-id="1"] input')).not.toBeNull())
  host.querySelector<HTMLInputElement>('input[value="1"]')!.click()
  click('我持反方'); await nextTick()
  host.querySelector<HTMLButtonElement>('[data-topic-id="1"] .start-debate')!.click()
  await vi.waitFor(() => expect(host.querySelector('textarea')).not.toBeNull())
  const textarea = host.querySelector('textarea')!
  textarea.value = '\u0085'; textarea.dispatchEvent(new Event('input', { bubbles: true })); await nextTick()
  expect(host.querySelector<HTMLButtonElement>('form[data-first-turn] button[type="submit"]')?.disabled).toBe(true)
  textarea.value = '原文'; textarea.dispatchEvent(new Event('input', { bubbles: true })); await nextTick()
  host.querySelector('form[data-first-turn]')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
  await vi.waitFor(() => expect(host.textContent).toContain('已完成 1 / 3 轮'))
  expect(host.textContent).toContain('<img src=x onerror=alert(1)>')
  expect(host.querySelector('img')).toBeNull()
  expect(location.hash).toBe('#debate=123')
  expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/debates'))).toHaveLength(1)
  expect(fetchMock.mock.calls.find(([url]) => String(url).endsWith('/debates'))?.[1]?.body).toBe('{"topic_id":"1","user_stance":"con","ai_style":"logical","pro_speaks_first":true}')
  click('退出')
  await vi.waitFor(() => expect(host.textContent).toContain('退出结果'))
  click('恢复登录状态')
  await vi.waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/debates/123'))).toBe(true))
  await vi.waitFor(() => expect(host.textContent).toContain('会话 123'))
  click('换辩题')
  await vi.waitFor(() => expect(host.querySelector('[data-topic-id="1"] input')).not.toBeNull())
  expect(host.textContent).not.toContain('<img src=x onerror=alert(1)>')
  expect(location.hash).toBe('#topics')
})

it('三轮连续发言与失败重试后由竞技场进入复盘', async () => {
  const time = '2026-11-09T00:00:00Z'
  const baseDebate = {
    id: '123',
    topic: { id: '1', title: '开放考核', description: '讨论学习' },
    user_stance: 'pro',
    ai_stance: 'con',
    mode: 'quick_3',
    ai_style: 'logical',
    total_rounds: 3,
    status: 'active' as 'active' | 'completed',
    completed_rounds: 0,
    created_at: time,
    updated_at: time,
  }
  const turns: Array<{
    id: string; round_no: number; client_request_id: string; status: 'completed' | 'failed'
    attempt_version: number; error_code: string | null
    messages: Array<{ id: string; role: 'user' | 'assistant'; content: string; created_at: string }>
  }> = []
  let summaryAttempts = 0
  let summaryState: Record<string, unknown> = { status: 'not_started', attempt_version: null }

  fetchMock.mockImplementation(async (url, init) => {
    const u = String(url)
    if (u.endsWith('/auth/me')) return response({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf' })
    if (u.endsWith('/topics')) return response({ items: [baseDebate.topic] })
    if (u.endsWith('/debates') && init?.method === 'POST') return response(baseDebate, 201)
    if (u.endsWith('/debates/123')) {
      return response({ debate: baseDebate, turns, summary_status: summaryState })
    }
    if (u.endsWith('/strategy')) return response({ status: 'not_started', attempt_version: null })
    if (u.endsWith('/debates/123/turns/stream')) {
      const body = JSON.parse(String(init?.body))
      const rNo = Number(body.round_no)
      if (rNo === 2 && turns.length === 1) {
        turns.push({
          id: '22', round_no: 2, client_request_id: body.client_request_id,
          status: 'failed', attempt_version: 1, error_code: 'model_timeout',
          messages: [{ id: '201', role: 'user', content: body.content, created_at: time }],
        })
        return failure(504, 'model_timeout')
      }
      const turn = {
        id: String(rNo * 10),
        round_no: rNo,
        client_request_id: body.client_request_id,
        status: 'completed' as const,
        attempt_version: 1,
        error_code: null,
        messages: [
          { id: String(rNo * 100 + 1), role: 'user' as const, content: body.content, created_at: time },
          { id: String(rNo * 100 + 2), role: 'assistant' as const, content: `第${rNo}轮AI回复`, created_at: time },
        ],
      }
      turns.push(turn)
      baseDebate.completed_rounds = rNo
      if (rNo === 3) baseDebate.status = 'completed'
      return streamResponse(turn, rNo, baseDebate.total_rounds)
    }
    if (u.endsWith('/debates/123/turns/22/retry')) {
      const turn = {
        ...turns[1]!,
        status: 'completed' as const,
        attempt_version: 2,
        error_code: null,
        messages: [
          turns[1]!.messages[0]!,
          { id: '202', role: 'assistant' as const, content: '第2轮重试成功回复', created_at: time },
        ],
      }
      turns[1] = turn
      baseDebate.completed_rounds = 2
      return response({ turn, completed_rounds: 2, query_url: '/api/v1/debates/123' }, 200)
    }
    if (u.endsWith('/debates/123/summary') && init?.method === 'POST') {
      summaryAttempts++
      if (summaryAttempts === 1) {
        summaryState = { status: 'failed', attempt_version: 1, error_code: 'model_error' }
        return failure(502, 'model_error')
      }
      summaryState = {
        status: 'completed',
        attempt_version: 2,
        schema_version: 1,
        content: {
          strengths: [{ round_no: 1, point: '<script>alert(1)</script>首轮优点', reason: '论据扎实' }],
          issues: [{ round_no: 2, point: '<img src=x onerror=alert(2)>二轮不足', reason: '可进一步细化' }],
          suggestions: [{ round_no: 3, action: '三轮收束', example: '直接对比双方标准' }],
        },
      }
      return response(summaryState, 200)
    }
    if (u.endsWith('/debates/123/annotations')) {
      // 批注读取返回一条引用首轮用户原文的完成批次：用于验证标记渲染在正式消息流上。
      return response({
        items: [{
          turn_id: '10', round_no: 1, status: 'completed', attempt_version: 1,
          items: [{
            category: 'strength', label: '论证有效',
            reason: '把主张落在可检验的标准上，因此论证有效。',
            improvement: '补一句该标准的适用范围。',
            anchor: { message_id: '101', quote: '第一轮论点', start_cp: 0, end_cp: 5, resolved: true },
            turn_no: 1, role: 'user',
          }],
        }],
      })
    }
    return failure(404, 'not_found')
  })

  mount()
  await vi.waitFor(() => expect(host.querySelector('[data-topic-id="1"] input')).not.toBeNull())
  host.querySelector<HTMLInputElement>('[data-topic-id="1"] input')!.click(); await nextTick()
  host.querySelector<HTMLButtonElement>('[data-topic-id="1"] .start-debate')!.click()
  await vi.waitFor(() => expect(host.querySelector('textarea')).not.toBeNull())
  // 批注面板随工作台挂载并读取本场批注；读取失败不得影响辩论流程。
  await vi.waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/debates/123/annotations'))).toBe(true))
  expect(host.querySelector('[data-annotation-panel]')).not.toBeNull()

  // 第 1 轮成功
  let textarea = host.querySelector('textarea')!
  textarea.value = '第一轮论点'; textarea.dispatchEvent(new Event('input', { bubbles: true })); await nextTick()
  host.querySelector('form[data-first-turn]')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
  await vi.waitFor(() => expect(host.textContent).toContain('第 2 轮发言'))

  // 批注标记渲染在正式消息原文上（不复制到侧栏），点击可展开对应解释。
  await vi.waitFor(() => expect(host.querySelector('[data-annotation-markers-entry]')).not.toBeNull())
  const marker = host.querySelector('[data-annotation-markers-entry]') as HTMLButtonElement
  expect(marker.closest('[data-round-no="1"]')).not.toBeNull()
  expect(marker.getAttribute('aria-label')).toContain('论证有效')
  expect(host.querySelector('[data-annotation-panel]')?.querySelector('[data-annotation-markers-entry]')).toBeFalsy()
  marker.click()
  await vi.waitFor(() => expect(host.querySelector('[data-annotation-detail]')).not.toBeNull())
  expect(host.textContent).toContain('把主张落在可检验的标准上')
  const side = host.querySelector<HTMLElement>('[data-annotation-panel]')!
  const entry = side.querySelector<HTMLButtonElement>('[data-annotation-entry]')!
  const controls = host.querySelector<HTMLElement>('[data-annotation-toggle]')!
  expect(side.closest('[aria-label="首轮辩论面板"]')).toBeNull()
  // 展开/收起只改卡片状态，绝不把焦点交回原文标记。
  entry.click()
  await nextTick()
  expect(entry.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).not.toBe(marker)
  entry.click()
  await nextTick()
  expect(entry.getAttribute('aria-expanded')).toBe('true')
  expect(document.activeElement).not.toBe(marker)
  // 只有显式「定位原文」按钮才跳回原文并聚焦标记。
  const locateButton = [...side.querySelectorAll('button')].find(el => el.textContent?.includes('定位原文'))!
  locateButton.click()
  await vi.waitFor(() => expect(document.activeElement).toBe(marker))
  controls.click()
  await vi.waitFor(() => expect(side.style.display).toBe('none'))
  expect(host.querySelector('[data-annotation-markers-entry]')).toBeNull()
  expect(host.querySelector('.message.user')?.textContent).toContain('第一轮论点')
  controls.click()
  await vi.waitFor(() => expect(side.style.display).not.toBe('none'))
  expect(host.querySelector('[data-annotation-markers-entry]')).not.toBeNull()

  // 第 2 轮首次超时失败 -> 展示重试按钮
  textarea = host.querySelector('textarea')!
  textarea.value = '第二轮论点'; textarea.dispatchEvent(new Event('input', { bubbles: true })); await nextTick()
  host.querySelector('form[data-first-turn]')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
  await vi.waitFor(() => expect(host.querySelector('[data-retry-turn]')).not.toBeNull())
  expect(host.querySelector('form[data-first-turn]')).toBeNull()

  // 点击重试第 2 轮（携带 expected_attempt_version: 1）
  host.querySelector<HTMLButtonElement>('[data-retry-turn]')!.click()
  await vi.waitFor(() => expect(host.textContent).toContain('第 3 轮发言'))

  // 第 3 轮成功 -> 自动请求一次总结（模拟首次总结失败，不循环调用，展示手动重试按钮）
  textarea = host.querySelector('textarea')!
  textarea.value = '第三轮总结陈词'; textarea.dispatchEvent(new Event('input', { bubbles: true })); await nextTick()
  host.querySelector('form[data-first-turn]')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
  await vi.waitFor(() => expect(host.querySelector('a[href="#review=123"]')).not.toBeNull())
  expect(host.querySelector('[data-first-turn]')).toBeNull()
  expect(host.querySelector('[data-summary-panel]')).toBeNull()
})

it('退出失败保留认证和面板；显式恢复或退出成功才清理', async () => {
  fetchMock.mockImplementation(async url => String(url).endsWith('/auth/me')
    ? response({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf' })
    : String(url).endsWith('/topics') ? response({ items: [] }) : failure(503, 'dependency_unavailable'))
  const auth = mount()
  await vi.waitFor(() => expect(host.textContent).toContain('alice'))
  click('退出')
  await vi.waitFor(() => expect(host.textContent).toContain('退出结果'))
  expect(auth.state.status).toBe('authenticated')
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
  click('退出')
  await vi.waitFor(() => expect(host.querySelector('input[name="password"]')).not.toBeNull())
  expect(host.textContent).not.toContain('alice')
})

it('保护请求 401 清理旧用户和首轮内容，不把其数据带回登录页面', async () => {
  fetchMock.mockImplementation(async url => String(url).endsWith('/auth/me')
    ? response({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf' })
    : failure(401, 'unauthenticated'))
  mount()
  await vi.waitFor(() => expect(host.querySelector('input[name="password"]')).not.toBeNull())
  expect(host.textContent).not.toContain('alice')
  expect(host.querySelector('[aria-label="首轮辩论面板"]')).toBeNull()
  expect(location.hash).toBe('')
  fetchMock.mockImplementation(async url => String(url).endsWith('/auth/login')
    ? response({ user: { id: '42', username: 'alice' }, csrf_token: 'new-csrf' }) : response({ items: [] }))
  for (const [name, value] of Object.entries({ username: 'alice', password: 'example-password' })) {
    const field = host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!
    field.value = value; field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  await nextTick()
  host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await vi.waitFor(() => expect(host.textContent).toContain('alice'))
  expect(host.textContent).not.toContain('登录已结束')
})

it('表单登录刚成功时即使 pending 尚在收尾，也必须读取辩题', async () => {
  fetchMock.mockImplementation(async url => String(url).endsWith('/auth/me') ? failure(401, 'unauthenticated')
    : String(url).endsWith('/auth/login') ? response({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf' })
    : response({ items: [{ id: '1', title: '真实选题', description: '描述' }] }))
  mount()
  await vi.waitFor(() => expect(host.querySelector('input[name="password"]')).not.toBeNull())
  for (const [name, value] of Object.entries({ username: 'alice', password: 'example-password' })) {
    const field = host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!
    field.value = value; field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  await nextTick()
  host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await vi.waitFor(() => expect(host.querySelector('[data-topic-id="1"] input')).not.toBeNull())
})

it('顶层导航支持辩论主视图、TopicsView 与 HistoryView 切换并保留当前会话', async () => {
  const debate = {
    id: '123',
    topic: { id: '1', title: '开放考核', description: '讨论学习' },
    user_stance: 'pro',
    ai_stance: 'con',
    mode: 'quick_3',
    ai_style: 'logical',
    total_rounds: 3,
    status: 'active',
    completed_rounds: 0,
    created_at: '2026-11-09T00:00:00Z',
    updated_at: '2026-11-09T00:00:00Z',
  }
  fetchMock.mockImplementation(async url => {
    const u = String(url)
    if (u.endsWith('/auth/me')) return response({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf' })
    if (u.endsWith('/topics')) return response({ items: [debate.topic] })
    if (u.startsWith('/api/v1/debates?')) return response({ items: [debate], total: 1, page: 1, page_size: 10 })
    if (u.endsWith('/debates/123')) {
      return response({ debate, turns: [], summary_status: { status: 'not_started', attempt_version: null } })
    }
    return response(debate, 201)
  })

  mount()
  await vi.waitFor(() => expect(host.querySelector('[data-topic-id="1"] input')).not.toBeNull())

  // 从主视图切换到 TopicsView
  host.querySelector<HTMLButtonElement>('[data-view-tab="topics"]')!.click()
  await nextTick()
  expect(location.hash).toBe('#topics')
  expect(host.querySelector('[data-view="topics"]')).not.toBeNull()
  await vi.waitFor(() => expect(host.querySelector('[data-topic-id="1"]')).not.toBeNull())
  expect(host.textContent).toContain('辩题大厅')

  // 从 TopicsView 内部按钮切换到 HistoryView
  host.querySelector<HTMLButtonElement>('[data-view-tab="history"]')!.click()
  await nextTick()
  expect(location.hash).toBe('#history')
  expect(host.querySelector('[data-view="history"]')).not.toBeNull()
  await vi.waitFor(() => expect(host.querySelector('[data-history-id="123"]')).not.toBeNull())
  expect(host.textContent).toContain('历史辩论记录')

  // 无当前会话时返回选题流程，明确选题后创建会话 123
  host.querySelector<HTMLButtonElement>('[data-view-tab="topics"]')!.click()
  await vi.waitFor(() => expect(host.querySelector('[data-topic-id="1"] input')).not.toBeNull())
  host.querySelector<HTMLInputElement>('[data-topic-id="1"] input')!.click(); await nextTick()
  host.querySelector<HTMLButtonElement>('[data-topic-id="1"] .start-debate')!.click()
  await vi.waitFor(() => expect(host.textContent).toContain('会话 123'))
  expect(location.hash).toBe('#debate=123')

  const draft = host.querySelector('textarea')!
  draft.value = '未发送的辩词'
  draft.dispatchEvent(new Event('input', { bubbles: true }))
  click('看完整复盘示例')
  await vi.waitFor(() => expect(location.hash).toBe('#review'))
  host.querySelector<HTMLButtonElement>('[data-view-tab="debate"]')!.click()
  await nextTick()
  expect(location.hash).toBe('#debate=123')
  expect(host.querySelector('textarea')?.value).toBe('未发送的辩词')

  // 在已打开会话 123 时切到历史页，再切回辩论主视图时自动恢复 #debate=123
  host.querySelector<HTMLButtonElement>('[data-view-tab="history"]')!.click()
  await nextTick()
  expect(location.hash).toBe('#history')
  expect(host.querySelector('[data-view="history"]')).not.toBeNull()

  host.querySelector<HTMLButtonElement>('[data-view-tab="debate"]')!.click()
  await vi.waitFor(() => expect(host.textContent).toContain('会话 123'))
  expect(location.hash).toBe('#debate=123')
})

it('创建期间锁定顶层导航；结果不明切页回来仍只能查历史', async () => {
  let finish!: (value: Response) => void
  fetchMock.mockImplementation(async (url, init) => {
    if (String(url).endsWith('/auth/me')) return response({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf' })
    if (String(url).endsWith('/topics')) return response({ items: [{ id: '1', title: '选题', description: '说明' }] })
    if (init?.method === 'POST') return new Promise<Response>(resolve => { finish = resolve })
    return response({ items: [], total: 0, page: 1, page_size: 10 })
  })
  mount()
  await vi.waitFor(() => expect(host.querySelector('[data-topic-id="1"] input')).not.toBeNull())
  host.querySelector<HTMLInputElement>('[data-topic-id="1"] input')!.click(); await nextTick()
  const form = host.querySelector('form')!
  form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
  form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
  await nextTick()
  expect(host.querySelector<HTMLButtonElement>('[data-view-tab="history"]')!.disabled).toBe(true)
  finish(failure(503, 'dependency_unavailable'))
  await vi.waitFor(() => expect(host.textContent).toContain('创建结果尚未确认'))
  host.querySelector<HTMLButtonElement>('[data-view-tab="history"]')!.click(); await nextTick()
  host.querySelector<HTMLButtonElement>('[data-view-tab="topics"]')!.click(); await nextTick()
  expect(host.querySelector<HTMLButtonElement>('[data-topic-id="1"] .start-debate')!.disabled).toBe(true)
  expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
})
