// @vitest-environment jsdom
import { createApp, h, nextTick, reactive, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import TopicsView from './TopicsView.vue'
import { createAuthState } from '../auth/state'
import type { CupStatus } from '../api/cup'
import type { Debate, Stance, Topic } from '../types/api'

const fetchMock = vi.fn<typeof fetch>()
const topics: Topic[] = Array.from({ length: 5 }, (_, index) => ({ id: String(index + 1), title: `辩题 ${index + 1}`, description: `说明 ${index + 1}` }))
const mounted: Array<{ app: App, host: HTMLDivElement }> = []

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify({ data, request_id: 'req-topics' }), {
    status, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'req-topics' },
  })
}
function failure(status: number, code: string) {
  return new Response(JSON.stringify({ error: { code, message: 'private upstream detail' }, request_id: 'req-topics' }), {
    status, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'req-topics' },
  })
}
function debate(stance: Stance = 'pro'): Debate {
  return { id: '123', topic: topics[1]!, user_stance: stance, ai_stance: stance === 'pro' ? 'con' : 'pro', mode: 'standard_4', ai_style: 'logical', total_rounds: 4, status: 'active', completed_rounds: 0, created_at: '2026-11-12T00:00:00Z', updated_at: '2026-11-12T00:00:00Z' }
}
function deferred() {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>(done => { resolve = done })
  return { promise, resolve }
}
async function mount(handler: typeof fetch, disabled = false, mockCatalog = false, cup?: CupStatus) {
  const auth = createAuthState()
  fetchMock.mockResolvedValueOnce(json({ user: { id: '42', username: 'alice' }, csrf_token: 'csrf-test' }))
  await auth.login({ username: 'alice', password: 'example-password' })
  fetchMock.mockReset().mockImplementation((url, init) => !mockCatalog && String(url).includes('/neon-catalog/')
    ? Promise.resolve(failure(404, 'not_found')) : handler(url, init))
  const controls = reactive({ disabled })
  const created = vi.fn(), openDebate = vi.fn(), openHistory = vi.fn(), back = vi.fn()
  const host = document.createElement('div'); document.body.append(host)
  const app = createApp(() => h(TopicsView, { auth, disabled: controls.disabled, cup, onCreated: created, 'onOpen-debate': openDebate, 'onOpen-history': openHistory, 'onBack-to-debate': back }))
  app.mount(host); mounted.push({ app, host })
  return { app, host, auth, controls, created, openDebate, openHistory, back }
}
function button(host: HTMLElement, label: string) {
  const value = [...host.querySelectorAll('button')].find(node => node.textContent?.includes(label))
  if (!value) throw new Error(`缺少按钮 ${label}`)
  return value
}
function startButton(host: HTMLElement, topicId: string) {
  const value = host.querySelector<HTMLButtonElement>(`[data-topic-id="${topicId}"] .start-debate`)
  if (!value) throw new Error(`缺少辩题 ${topicId} 的开辩按钮`)
  return value
}
async function stance(host: HTMLElement, label: '我持正方' | '我持反方') {
  button(host, label).click(); await nextTick()
}
async function start(host: HTMLElement, topicId: string) {
  startButton(host, topicId).click(); await nextTick()
}
async function loaded(host: HTMLElement) { await vi.waitFor(() => expect(host.querySelectorAll('[data-topic-id]')).toHaveLength(5)) }

beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock) })
afterEach(() => { for (const { app, host } of mounted.splice(0)) { app.unmount(); host.remove() }; vi.unstubAllGlobals() })

describe('T08 辩题大厅与三步卡片', () => {
  it('加载五个辩题及说明，未点击开辩前不创建会话', async () => {
    const pending = deferred()
    const { host } = await mount(() => pending.promise)
    expect(host.textContent).toContain('正在加载辩题')
    pending.resolve(json({ items: topics }))
    await loaded(host)
    expect(host.textContent).toContain('说明 5')
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0)
    expect(host.querySelector('select[name="ai_style"]')).toBeNull()
    expect(host.querySelector('select[name="difficulty"]')).toBeNull()
    expect(host.querySelector('legend')).toBeNull()
    expect(host.textContent).not.toContain('创建会话')
    expect(host.textContent).not.toContain('返回辩论主视图')
  })

  it('加载失败只显示受控提示，用户点击才重试', async () => {
    let calls = 0
    const { host } = await mount(async () => ++calls === 1 ? failure(503, 'dependency_unavailable') : json({ items: topics }))
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toContain('暂时不可用'))
    expect(host.textContent).not.toContain('private')
    expect(fetchMock.mock.calls.filter(([path]) => path === '/api/v1/topics')).toHaveLength(1)
    button(host, '重试加载辩题').click()
    await loaded(host)
    expect(fetchMock.mock.calls.filter(([path]) => path === '/api/v1/topics')).toHaveLength(2)
  })

  it('空列表给出明确提示', async () => {
    const { host } = await mount(async () => json({ items: [] }))
    await vi.waitFor(() => expect(host.textContent).toContain('暂无可用辩题'))
  })

  it.each(['pro', 'con'] as const)('持方分段开关与 %s 立场可经同一 client 创建，成功只发 created', async choice => {
    const result = debate(choice)
    const { host, created, openDebate } = await mount(async (_url, init) => init?.method === 'POST' ? json(result, 201) : json({ items: topics }))
    await loaded(host)
    expect(button(host, '我持正方').getAttribute('aria-pressed')).toBe('true')
    await stance(host, choice === 'pro' ? '我持正方' : '我持反方')
    expect(button(host, choice === 'pro' ? '我持正方' : '我持反方').getAttribute('aria-pressed')).toBe('true')
    await start(host, '2')
    await vi.waitFor(() => expect(created).toHaveBeenCalledWith(result))
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!
    expect(post[0]).toBe('/api/v1/debates')
    expect(JSON.parse(String(post[1]?.body))).toEqual({ topic_id: '2', user_stance: choice, ai_style: 'logical', pro_speaks_first: true })
    expect(new Headers(post[1]?.headers).get('X-CSRF-Token')).toBe('csrf-test')
    expect(openDebate).not.toHaveBeenCalled()
  })

  it('默认勾选正方先发言，反方持方给出提示，关闭后按 false 创建', async () => {
    const result = debate('con')
    const { host, created } = await mount(async (_url, init) => init?.method === 'POST' ? json(result, 201) : json({ items: topics }))
    await loaded(host)
    const label = [...host.querySelectorAll('label')].find(node => node.textContent?.includes('默认正方先发言'))
    const toggle = label?.querySelector<HTMLInputElement>('input[type="checkbox"]')
    expect(toggle?.checked).toBe(true)
    await stance(host, '我持反方')
    expect(host.textContent).toContain('开场后由 AI 正方一辩先行立论，你再接续反击。')
    toggle!.click()
    await nextTick()
    expect(toggle!.checked).toBe(false)
    expect(host.textContent).not.toContain('开场后由 AI 正方一辩先行立论，你再接续反击。')
    await start(host, '2')
    await vi.waitFor(() => expect(created).toHaveBeenCalledOnce())
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!
    expect(JSON.parse(String(post[1]?.body))).toMatchObject({ user_stance: 'con', pro_speaks_first: false })
  })

  it('大厅只提供四轮会话入口，并移除题目预览与旧页脚按钮', async () => {
    const { host } = await mount(async () => json({ items: topics }))
    await loaded(host)
    expect(host.querySelector('input[value="training_v2"]')).toBeNull()
    expect(host.textContent).not.toContain('完整训练赛')
    expect(host.textContent).not.toContain('本场题目预览')
    expect(host.querySelector('[data-nav-debate], [data-nav-history]')).toBeNull()
  })

  it('公开自定义辩题后立即以目录 ID 开辩', async () => {
    const item = { id: '8', title: '新辩题', background: '', category: 'technology', heat: 0, public: false, owned: true, official: false }
    const { host, created } = await mount(async (url, init) => {
      if (url === '/api/v1/neon-catalog/topics' && init?.method === 'POST') return json(item, 201)
      if (url === '/api/v1/neon-catalog/topics/8/visibility') return json({ public: true })
      if (url === '/api/v1/debates') return json(debate(), 201)
      return json({ items: url === '/api/v1/topics' ? topics : [] })
    }, false, true)
    await vi.waitFor(() => expect(button(host, '自定义新辩题').hasAttribute('disabled')).toBe(false))
    button(host, '自定义新辩题').click()
    await vi.waitFor(() => expect(document.body.querySelector('.arco-modal')).not.toBeNull())
    const modal = document.body.querySelector<HTMLElement>('.arco-modal')!
    const title = modal.querySelector<HTMLInputElement>('input[required]')!
    title.value = item.title
    title.dispatchEvent(new Event('input'))
    modal.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()
    await nextTick()
    modal.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(created).toHaveBeenCalledOnce())
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(posts.map(([url]) => url)).toEqual(['/api/v1/neon-catalog/topics', '/api/v1/neon-catalog/topics/8/visibility', '/api/v1/debates'])
    expect(JSON.parse(String(posts[2]?.[1]?.body))).toMatchObject({ neon_topic_id: '8', user_stance: 'pro' })
  })

  it('默认私密创建 AI 辩手并立即选中卡片', async () => {
    const item = { id: '9', name: '自定义辩手', tag: '追问', persona: '核对前提', difficulty: 'beginner', heat: 0, public: false, owned: true, official: false }
    const { host } = await mount(async (url, init) => {
      if (url === '/api/v1/neon-catalog/opponents' && init?.method === 'POST') return json(item, 201)
      return json({ items: url === '/api/v1/neon-catalog/opponents' ? [item] : [] })
    }, false, true)
    await vi.waitFor(() => expect(button(host, '自定义 AI 辩手').hasAttribute('disabled')).toBe(false))
    button(host, '自定义 AI 辩手').click()
    const form = await vi.waitFor(() => {
      const form = document.body.querySelector<HTMLFormElement>('.arco-modal form')
      expect(form).not.toBeNull()
      return form!
    })
    const [name, tag, persona] = [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[required], textarea')]
    for (const [field, value] of [[name!, item.name], [tag!, item.tag], [persona!, item.persona]] as const) {
      field.value = value
      field.dispatchEvent(new Event('input'))
    }
    expect(form.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(false)
    await nextTick()
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(host.querySelector('[data-opponent-id="custom-9"]')?.getAttribute('aria-pressed')).toBe('true'))
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(posts.map(([url]) => url)).toEqual(['/api/v1/neon-catalog/opponents'])
  })

  it('同步防重复创建，并在等待期间禁用开辩与持方', async () => {
    const pending = deferred()
    const { host, created } = await mount(async (_url, init) => init?.method === 'POST' ? pending.promise : json({ items: topics }))
    await loaded(host)
    const action = startButton(host, '2')
    action.click(); action.click(); await nextTick()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
    expect(action.disabled).toBe(true)
    expect(button(host, '我持正方').hasAttribute('disabled')).toBe(true)
    pending.resolve(json(debate(), 201))
    await vi.waitFor(() => expect(created).toHaveBeenCalledOnce())
  })

  it('明确的创建失败保留持方，允许用户再次点击开辩', async () => {
    let posts = 0
    const { host, created } = await mount(async (_url, init) => init?.method === 'POST'
      ? ++posts === 1 ? failure(404, 'not_found') : json(debate('con'), 201) : json({ items: topics }))
    await loaded(host); await stance(host, '我持反方'); await start(host, '2')
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')).not.toBeNull())
    expect(posts).toBe(1); expect(created).not.toHaveBeenCalled()
    expect(button(host, '我持反方').getAttribute('aria-pressed')).toBe('true')
    await start(host, '2')
    await vi.waitFor(() => expect(created).toHaveBeenCalledOnce())
    expect(JSON.parse(String(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')[1]?.[1]?.body))).toMatchObject({ topic_id: '2', user_stance: 'con' })
  })

  it('创建响应丢失不自动重发，提示先核实结果并锁定开辩', async () => {
    const { host, created } = await mount(async (_url, init) => {
      if (init?.method === 'POST') throw new TypeError('private network detail')
      return json({ items: topics })
    })
    await loaded(host); await start(host, '2')
    await vi.waitFor(() => expect(host.textContent).toContain('创建结果尚未确认'))
    expect(host.textContent).not.toContain('private')
    expect(created).not.toHaveBeenCalled()
    expect(startButton(host, '2').disabled).toBe(true)
    startButton(host, '2').click(); await nextTick()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
  })

  it.each(['timeout', 'malformed', 'server', 'http408'] as const)('创建 %s 结果不明，锁定且不提示重试创建', async kind => {
    const { host, created } = await mount(async (_url, init) => {
      if (init?.method !== 'POST') return json({ items: topics })
      if (kind === 'timeout') throw new ApiError('timeout', '请求超时，请稍后手动重试。')
      if (kind === 'http408') return failure(408, 'request_timeout')
      return kind === 'server' ? failure(503, 'dependency_unavailable') : json({ unexpected: true }, 201)
    })
    await loaded(host); await start(host, '2')
    await vi.waitFor(() => expect(host.textContent).toContain('创建结果尚未确认'))
    expect(host.textContent).not.toContain('手动重试')
    startButton(host, '2').click(); await nextTick()
    expect(startButton(host, '2').disabled).toBe(true)
    expect(created).not.toHaveBeenCalled()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
  })

  it('创建时认证失效由共享认证状态清理，不交接会话', async () => {
    const { host, auth, created } = await mount(async (_url, init) => init?.method === 'POST'
      ? failure(401, 'unauthenticated') : json({ items: topics }))
    await loaded(host); await start(host, '2')
    await vi.waitFor(() => expect(auth.state.status).toBe('anonymous'))
    expect(created).not.toHaveBeenCalled()
    expect(host.querySelector('form')).toBeNull()
  })

  it('外部 disabled 同时阻止请求，解除后可正常加载', async () => {
    const { host, controls } = await mount(async () => json({ items: topics }), true)
    expect(fetchMock).not.toHaveBeenCalled()
    controls.disabled = false
    await loaded(host)
  })

  it('刷新后移除已失效的选题高亮', async () => {
    let calls = 0
    const { host } = await mount(async () => json({ items: ++calls === 1 ? topics : [topics[0]] }))
    await loaded(host)
    host.querySelector<HTMLInputElement>('input[value="2"]')!.click(); await nextTick()
    expect(host.querySelector('[data-topic-id="2"]')?.classList.contains('selected')).toBe(true)
    button(host, '刷新辩题').click()
    await vi.waitFor(() => expect(host.querySelector('[data-topic-id="2"]')).toBeNull())
    expect(host.querySelector('.topic-option.selected')).toBeNull()
  })

  it('文本转义，不把题目/描述当 HTML', async () => {
    const { host } = await mount(async () => json({ items: [{ id: '1', title: '<img src=x>', description: '<script>unsafe</script>' }] }))
    await vi.waitFor(() => expect(host.textContent).toContain('<img src=x>'))
    expect(host.querySelector('img,script')).toBeNull()
  })

  it('退出后不展示迟到的辩题响应', async () => {
    const pending = deferred()
    const { host, auth } = await mount((url) => String(url).endsWith('/auth/logout') ? Promise.resolve(new Response(null, { status: 204 })) : pending.promise)
    await auth.logout()
    pending.resolve(json({ items: topics })); await nextTick(); await new Promise(resolve => setTimeout(resolve, 0))
    expect(host.querySelectorAll('[data-topic-id]')).toHaveLength(0)
    expect(host.textContent).toContain('请先登录')
  })

  it('组件卸载后不发迟到的 created', async () => {
    const pending = deferred()
    const current = await mount(async (_url, init) => init?.method === 'POST' ? pending.promise : json({ items: topics }))
    await loaded(current.host); await start(current.host, '2')
    current.app.unmount(); mounted.splice(mounted.findIndex(item => item.app === current.app), 1)
    pending.resolve(json(debate(), 201)); await new Promise(resolve => setTimeout(resolve, 0))
    expect(current.created).not.toHaveBeenCalled(); current.host.remove()
  })

  it('超长辩题折叠后可在弹窗查看全文，超过单页时可翻页', async () => {
    const longText = '长'.repeat(120)
    const many = Array.from({ length: 8 }, (_, index) => ({
      id: String(index + 1), title: `辩题 ${index + 1}`,
      description: index === 0 ? longText : `说明 ${index + 1}`,
    }))
    const { host } = await mount(async () => json({ items: many }))
    await vi.waitFor(() => expect(host.querySelectorAll('[data-topic-id]')).toHaveLength(6))
    expect(host.querySelector('[data-topic-id="1"] .description')?.classList.contains('clamped')).toBe(true)

    button(host, '下一页').click()
    await nextTick()
    expect(host.querySelectorAll('[data-topic-id]')).toHaveLength(2)
    button(host, '上一页').click()
    await nextTick()

    button(host, '查看全文').click()
    await vi.waitFor(() => expect(document.body.querySelector('.text-dialog')).not.toBeNull())
    expect(document.body.querySelector('.text-dialog')?.textContent).toContain(longText)
  })

  it('思弈杯赛段可与 AI 辩手同时选择，并展示四阶强度与字数', async () => {
    const cup: CupStatus = {
      elo: 1500, rank: 2, unlocked_stage: 'final', recommended_stage: 'semi',
      stages: [
        { id: 'prelim', name: '初赛', difficulty: 'beginner', ai_style: 'logical', min_elo: 0, win_reward: 10, explanation: '基础立论', intensity_label: '入门启蒙', word_range: '600–800 字' },
        { id: 'quarter', name: '复赛', difficulty: 'varsity', ai_style: 'data', min_elo: 1200, win_reward: 20, explanation: '校队交锋', intensity_label: '校队攻防', word_range: '800–1100 字' },
        { id: 'semi', name: '半决赛', difficulty: 'national', ai_style: 'aggressive', min_elo: 1400, win_reward: 30, explanation: '国赛强攻', intensity_label: '国赛强攻', word_range: '1000–1400 字' },
        { id: 'final', name: '决赛', difficulty: 'national', ai_style: 'empathic', min_elo: 1600, win_reward: 50, explanation: '巅峰决赛', intensity_label: '巅峰决赛' },
      ],
    }
    const custom = { id: '9', name: '自定义辩手', tag: '追问', persona: '核对前提', difficulty: 'varsity', heat: 0, public: false, owned: true, official: false }
    const catalogTopics = topics.map(topic => ({
      id: topic.id, title: topic.title, background: topic.description, category: 'technology',
      heat: 9, public: true, owned: false, official: true,
    }))
    const { host, created } = await mount(async url => {
      if (url === '/api/v1/debates') return json(debate(), 201)
      if (url === '/api/v1/neon-catalog/opponents') return json({ items: [custom] })
      if (url === '/api/v1/neon-catalog/topics') return json({ items: catalogTopics })
      return json({ items: topics })
    }, false, true, cup)
    await loaded(host)

    expect(host.textContent).toContain('半决赛 · 国赛强攻')
    expect(host.textContent).toContain('1000–1400 字')
    expect(host.textContent).toContain('决赛 · 巅峰决赛')
    expect(host.textContent).toContain('800–1100 字')

    button(host, '半决赛').click(); await nextTick()
    const card = host.querySelector<HTMLElement>('[data-opponent-id="custom-9"]')!
    expect(card.getAttribute('aria-disabled')).toBe('false')
    card.click(); await nextTick()
    expect(host.querySelector('[data-cup-stage="semi"]')?.getAttribute('aria-pressed')).toBe('true')
    expect(card.getAttribute('aria-pressed')).toBe('true')
    const hint = host.querySelector('.auto-hint')?.textContent ?? ''
    expect(hint).toContain('当前赛段：半决赛 · 国赛强攻')
    expect(hint).toContain('AI 辩手：自定义辩手')
    expect(hint).toContain('1000–1400 字')

    await start(host, '2')
    await vi.waitFor(() => expect(created).toHaveBeenCalledOnce())
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!
    expect(JSON.parse(String(post[1]?.body))).toMatchObject({ cup_stage: 'semi', neon_opponent_id: '9' })
  })
})
