// @vitest-environment jsdom
import { createApp, h, nextTick, type App, type Component, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ReportPage from './ReportPage.vue'
import { createAuthState } from '../auth/state'
import ReportView from './ReportView.vue'
import type { ReportAnnotation } from '../components/debate/ReportAnnotationText.vue'
import type { DebateDetail, SummaryStatus } from '../types/api'

const mounted: Array<{ app: App, host: HTMLDivElement }> = []

function detail(summary_status: SummaryStatus): DebateDetail {
  return {
    debate: {
      id: '123',
      topic: { id: '7', title: '生成式 AI 是否有利于批判性思维', description: '测试题目' },
      user_stance: 'pro',
      ai_stance: 'con',
      mode: 'standard_4',
      ai_style: 'logical',
      total_rounds: 4,
      status: 'completed',
      completed_rounds: 1,
      created_at: '2026-11-12T00:00:00Z',
      updated_at: '2026-11-12T01:00:00Z',
    },
    turns: [{
      id: '10',
      round_no: 1,
      client_request_id: '00000000-0000-4000-8000-000000000001',
      status: 'completed',
      attempt_version: 1,
      error_code: null,
      messages: [
        { id: '11', role: 'user', content: '<b>保留原文</b>', created_at: '2026-11-12T00:10:00Z' },
        { id: '12', role: 'assistant', content: 'AI 回复', created_at: '2026-11-12T00:11:00Z' },
      ],
    }],
    summary_status,
  }
}

function mount(props: Record<string, unknown>, component: Component = ReportView) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(() => h(component, props))
  app.mount(host)
  mounted.push({ app, host })
  return { app, host }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
})

describe('ReportView', () => {
  it('保留未开始总结状态并转发开始事件', async () => {
    const start = vi.fn()
    const { host } = mount({
      detail: detail({ status: 'not_started', attempt_version: null }),
      canStart: true,
      'onStart-summary': start,
    })

    expect(host.querySelector('[data-view="report"]')).not.toBeNull()
    expect(host.textContent).toContain('生成结构化总结')
    expect(host.textContent).toContain('暂无裁决')
    expect(host.querySelector('[data-report-export]')).toBeNull()

    host.querySelector<HTMLButtonElement>('[data-start-summary]')!.click()
    expect(start).toHaveBeenCalledOnce()
  })

  it('展示真实总结内容和正式实录，并按纯文本渲染用户内容', () => {
    const completed: SummaryStatus = {
      status: 'completed',
      attempt_version: 1,
      schema_version: 1,
      content: {
        strengths: [{ round_no: 1, point: 'user 论点清楚', reason: 'assistant 说明完整' }],
        issues: [{ round_no: 1, point: 'user 证据不足', reason: 'assistant 需要补充材料' }],
        suggestions: [{ round_no: 1, action: 'user 补充数据', example: 'assistant 加入来源明确的案例' }],
      },
    }
    const { host } = mount({ detail: detail(completed) })

    expect(host.querySelector('[data-summary-completed]')).not.toBeNull()
    expect(host.querySelector('[data-summary-group="strengths"]')?.textContent).toContain('正方 论点清楚')
    expect(host.querySelector('[data-summary-group="strengths"]')?.textContent).toContain('反方 说明完整')
    expect(host.querySelector('[data-summary-completed]')?.textContent).not.toMatch(/\b(user|assistant)\b/i)
    expect(host.querySelectorAll('[data-round-no="1"]')).toHaveLength(2)
    expect(host.textContent).toContain('<b>保留原文</b>')
    expect(host.querySelector('.transcript-message b')).toBeNull()
  })

  it('对话原文顶部兼容展示 AI 正方开篇立论', () => {
    const value = detail({ status: 'not_started', attempt_version: null })
    value.debate.pro_speaks_first = true
    value.debate.opening_status = 'completed'
    value.debate.opening_content = '正方开篇 **核心判准** 原文'
    const { host } = mount({ detail: value })
    const opening = host.querySelector('[data-report-opening]')
    expect(opening?.textContent).toContain('正方一辩（AI）')
    expect(opening?.textContent).toContain('正方开篇')
    expect(opening?.textContent).toContain('原文')
    expect(opening?.querySelector('.safe-markdown strong')?.textContent).toBe('核心判准')
  })

  it('按原文码点区间渲染批注标记并联动检查器', async () => {
    const annotation: ReportAnnotation = {
      id: 'annotation-1',
      category: 'strength',
      label: '论证有效',
      quote: '保留原文',
      start_cp: 3,
      end_cp: 7,
      reason: '**引用**保持了原文边界。',
      improvement: '可以继续补充 **可核验** 的证据。',
    }
    const { host } = mount({ detail: detail({ status: 'not_started', attempt_version: null }), annotations: { '11': [annotation] } })
    await nextTick()
    const marker = host.querySelector<HTMLElement>('.annotation-mark')
    expect(marker?.textContent).toBe('保留原文')
    marker?.click()
    await Promise.resolve()
    expect(host.querySelector('.diagnosis strong')?.textContent).toBe('引用')
    expect(host.querySelector('.inspector-suggestion .safe-markdown strong')?.textContent).toBe('可核验')
    expect(host.querySelector('[data-report-inspector]')?.textContent).not.toContain('**')
  })

  it('进入复盘时默认选中第一条批注，右栏不再空白', async () => {
    const first: ReportAnnotation = {
      id: 'annotation-first',
      message_id: '11',
      category: 'strength',
      label: '论证有效',
      quote: '保留原文',
      start_cp: 3,
      end_cp: 7,
      reason: '第一条批注应自动展开。',
      improvement: '补充一条可核验的证据。',
    }
    const second: ReportAnnotation = { ...first, id: 'annotation-second', category: 'fallacy', label: '我方漏洞', reason: '第二条批注。' }
    const { host } = mount({ detail: detail({ status: 'not_started', attempt_version: null }), annotations: { '11': [first, second] } })
    await nextTick()
    expect(host.querySelector('[data-report-inspector]')?.textContent).toContain('第一条批注应自动展开。')
    expect(host.querySelector('[data-report-inspector]')?.textContent).not.toContain('等待一条可分析的原文')
  })

  it('支持上一条/下一条、快捷索引条、键盘方向键及按类别筛选快速定位批注', async () => {
    const first: ReportAnnotation = {
      id: 'ann-1',
      message_id: '11',
      category: 'strength',
      label: '我方亮点',
      quote: '保留',
      start_cp: 3,
      end_cp: 5,
      reason: '第一条亮点诊断。',
      improvement: '保持并展开例证。',
    }
    const second: ReportAnnotation = {
      id: 'ann-2',
      message_id: '11',
      category: 'fallacy',
      label: '我方漏洞',
      quote: '原文',
      start_cp: 5,
      end_cp: 7,
      reason: '第二条漏洞诊断。',
      improvement: '补齐因果前提。',
    }
    const third: ReportAnnotation = {
      id: 'ann-3',
      message_id: '12',
      category: 'ai_threat',
      label: '敌方杀招',
      quote: 'AI 回复',
      start_cp: 0,
      end_cp: 5,
      reason: '第三条敌方杀招诊断。',
      improvement: '正面拆解对方判准。',
    }
    const { host } = mount({
      detail: detail({ status: 'not_started', attempt_version: null }),
      annotations: { '11': [first, second], '12': [third] },
    })
    await nextTick()

    const inspector = host.querySelector<HTMLElement>('[data-report-inspector]')!
    const counter = () => host.querySelector('[data-inspector-counter]')?.textContent?.trim()
    const prev = () => host.querySelector<HTMLButtonElement>('[data-inspector-prev]')!
    const next = () => host.querySelector<HTMLButtonElement>('[data-inspector-next]')!

    expect(counter()).toBe('1 / 3')
    expect(host.querySelector('[data-report-filter="all"]')?.textContent).toContain('3')
    expect(host.querySelector('[data-report-filter="ai_threat"]')?.textContent).toContain('1')
    expect(host.querySelector('[data-annotation-id="ann-1"]')?.classList.contains('is-selected')).toBe(true)

    next().click()
    await nextTick()
    expect(counter()).toBe('2 / 3')
    expect(inspector.textContent).toContain('第二条漏洞诊断。')
    expect(host.querySelector('[data-annotation-id="ann-2"]')?.classList.contains('is-selected')).toBe(true)

    host.querySelector<HTMLButtonElement>('[data-inspector-jump="ann-3"]')!.click()
    await nextTick()
    expect(counter()).toBe('3 / 3')
    expect(inspector.textContent).toContain('第三条敌方杀招诊断。')
    expect(inspector.textContent).toContain('第 1 轮 · AI 回复')
    expect(host.querySelector('[data-annotation-id="ann-3"]')?.hasAttribute('data-located-mark')).toBe(true)

    // 末条按下一条循环回到第 1 条
    next().click()
    await nextTick()
    expect(counter()).toBe('1 / 3')
    expect(inspector.textContent).toContain('第一条亮点诊断。')

    // 键盘左方向键循环切到末条，右方向键再切回第 1 条
    inspector.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    await nextTick()
    expect(counter()).toBe('3 / 3')
    inspector.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await nextTick()
    expect(counter()).toBe('1 / 3')

    // 切换到单条分类后，计数器按筛选范围收敛且禁用切换按钮
    host.querySelector<HTMLButtonElement>('[data-report-filter="fallacy"]')!.click()
    await nextTick()
    expect(counter()).toBe('1 / 1')
    expect(inspector.textContent).toContain('第二条漏洞诊断。')
    expect(prev().disabled).toBe(true)
    expect(next().disabled).toBe(true)
  })

  it('长批注索引条按容器相对坐标居中跟踪当前项，未选中胶囊不串用 badge 彩色背景', async () => {
    const items: ReportAnnotation[] = [
      { id: 'ann-1', message_id: '11', category: 'strength', label: '我方亮点', quote: '保留', start_cp: 3, end_cp: 5, reason: 'r1', improvement: 'i1' },
      { id: 'ann-2', message_id: '11', category: 'fallacy', label: '我方漏洞', quote: '原文', start_cp: 5, end_cp: 7, reason: 'r2', improvement: 'i2' },
      { id: 'ann-3', message_id: '12', category: 'ai_threat', label: '敌方杀招', quote: 'AI 回复', start_cp: 0, end_cp: 5, reason: 'r3', improvement: 'i3' },
    ]
    const { host } = mount({
      detail: detail({ status: 'not_started', attempt_version: null }),
      annotations: { '11': [items[0]!, items[1]!], '12': [items[2]!] },
    })
    await nextTick()

    const strip = host.querySelector<HTMLElement>('[data-inspector-strip]')!
    const chip2 = host.querySelector<HTMLElement>('[data-inspector-jump="ann-2"]')!
    const chip3 = host.querySelector<HTMLElement>('[data-inspector-jump="ann-3"]')!

    // 未选中胶囊仅使用 tone-* 类，避免被 .badge-* 涂满彩色底色
    expect(chip2.classList.contains('tone-fallacy')).toBe(true)
    expect(chip2.classList.contains('badge-fallacy')).toBe(false)
    expect(chip2.classList.contains('is-active')).toBe(false)
    expect(chip3.classList.contains('badge-threat')).toBe(false)

    // 模拟右栏位于页面 x=720px、索引条宽 300px、总内容宽 900px；chip2 在条内 x=210px、宽 80px
    Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 300 })
    Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 900 })
    strip.scrollLeft = 0
    vi.spyOn(strip, 'getBoundingClientRect').mockReturnValue({
      left: 720, right: 1020, top: 0, bottom: 36, width: 300, height: 36, x: 720, y: 0, toJSON: () => ({}),
    })
    vi.spyOn(chip2, 'getBoundingClientRect').mockReturnValue({
      left: 930, right: 1010, top: 0, bottom: 28, width: 80, height: 28, x: 930, y: 0, toJSON: () => ({}),
    })
    const scrollTo = vi.fn()
    strip.scrollTo = scrollTo

    host.querySelector<HTMLButtonElement>('[data-inspector-next]')!.click()
    await nextTick()
    await nextTick()

    // 目标应居中在 210 - (300 - 80)/2 = 100，绝不能因右栏 x=720 被错算后滑到尽头 600
    expect(chip2.classList.contains('is-active')).toBe(true)
    expect(scrollTo).toHaveBeenCalledWith({ left: 100, behavior: 'smooth' })
  })

  it('复盘跨段批注拆分中间空行，不给换行符加高亮框', async () => {
    const quote = '只能靠断言。\n\n第三，对方全程在替别人做决定。'
    const game = detail({ status: 'not_started', attempt_version: null })
    game.turns[0]!.messages[0]!.content = `前文。${quote}后文。`
    const crossParagraph: ReportAnnotation = {
      id: 'ann-cross',
      message_id: '11',
      category: 'ai_weakness',
      label: '敌方破绽',
      quote,
      start_cp: 3,
      end_cp: 3 + [...quote].length,
      reason: '跨段诊断。',
      improvement: '逐点拆解。',
    }
    const { host } = mount({ detail: game, annotations: { '11': [crossParagraph] } })
    await nextTick()

    const marks = [...host.querySelectorAll<HTMLElement>('.annotation-mark[data-annotation-id="ann-cross"]')]
    expect(marks.map(node => node.textContent)).toEqual(['只能靠断言。', '第三，对方全程在替别人做决定。'])
    expect(marks.every(node => !node.textContent?.includes('\n'))).toBe(true)
    expect(marks.every(node => node.classList.contains('is-selected'))).toBe(true)
    expect(host.querySelector('[data-message-id="11"] p')?.textContent).toBe(`前文。${quote}后文。`)
  })

  it('保留失败状态并转发总结重试事件', () => {
    const retry = vi.fn()
    const { host } = mount({
      detail: detail({ status: 'failed', attempt_version: 2, error_code: 'model_error' }),
      canRetry: true,
      'onRetry-summary': retry,
    })

    expect(host.querySelector('[role="alert"]')?.textContent).toContain('总结生成失败')
    host.querySelector<HTMLButtonElement>('[data-retry-summary]')!.click()
    expect(retry).toHaveBeenCalledOnce()
  })
})


it('访客直接查看完整示例，不请求本场或模型', () => {
  const auth = createAuthState()
  const request = vi.spyOn(auth.client, 'request')
  const { host } = mount({ auth, route: '#review=123' }, ReportPage)
  expect(host.querySelector('[aria-label="完整复盘示例"]')).not.toBeNull()
  expect(request).not.toHaveBeenCalled()
})

it('根据真实裁决绘制五维图和积分变化', () => {
  const { host } = mount({
    detail: detail({ status: 'not_started', attempt_version: null }),
    verdict: {
      status: 'completed', seats: [], elo_delta: 12,
      score: { user: [91, 92, 93, 94, 95], assistant: [70, 71, 72, 73, 74], user_total: 93, assistant_total: 72, outcome: 'win', source: 'ai' },
    },
  })
  expect(host.querySelector('[data-report-score]')?.textContent).toContain('+12 ELO')
  expect(host.querySelector('.radar-scores')).not.toBeNull()
  expect(host.querySelector('.radar-value')?.textContent).toBe('91')
})


async function signedIn() {
  const auth = createAuthState()
  const request = vi.mocked(vi.spyOn(auth.client, 'request') as unknown as
    (path: string, options: { method?: string; body?: unknown }) => Promise<unknown>)
  request.mockResolvedValueOnce({ user: { id: '1', username: 'alice' }, csrf_token: 'test' })
  await auth.login({ username: 'alice', password: 'example-only' })
  request.mockClear()
  return { auth, request }
}

function clickText(root: ParentNode, text: string) {
  const button = [...root.querySelectorAll('button')].find(node => node.textContent?.trim() === text)
  expect(button, text).toBeDefined()
  button!.click()
}

it('本场批注读取失败可重试，示例切换不会发起新的请求', async () => {
  const { auth, request } = await signedIn()
  const game = detail({ status: 'not_started', attempt_version: null })
  game.debate.status = 'active'
  let annotationAttempts = 0
  request.mockImplementation(async path => {
    if (path.endsWith('/annotations')) {
      if (++annotationAttempts === 1) throw new Error('offline')
      return { items: [] }
    }
    return game
  })
  const { host } = mount({ auth, route: '#review=123' }, ReportPage)
  await vi.waitFor(() => expect(host.textContent).toContain('批注加载失败'))
  expect(host.textContent).toContain('保留原文')
  expect(host.textContent).not.toContain('当前筛选下暂无批注')
  clickText(host, '重试批注')
  await vi.waitFor(() => expect(host.textContent).toContain('当前筛选下暂无批注'))
  expect(annotationAttempts).toBe(2)

  const callCount = request.mock.calls.length
  host.querySelector<HTMLButtonElement>('[data-report-toggle-source]')!.click()
  await nextTick()
  expect(host.querySelectorAll('[data-message-id]')).toHaveLength(8)
  expect(request).toHaveBeenCalledTimes(callCount)
  host.querySelector<HTMLButtonElement>('[data-report-toggle-source]')!.click()
  await nextTick()
  expect(host.textContent).toContain('保留原文')
})

it('切换会话后丢弃旧会话迟到的批注错误', async () => {
  const { auth, request } = await signedIn()
  const game = detail({ status: 'not_started', attempt_version: null })
  game.debate.status = 'active'
  let rejectFirst!: (cause: Error) => void
  const late = new Promise<never>((_resolve, reject) => { rejectFirst = reject })
  request.mockImplementation(async path => {
    if (path.endsWith('/123/annotations')) return late
    if (path.endsWith('/124/annotations')) return { items: [] }
    if (path.endsWith('/124')) return { ...game, debate: { ...game.debate, id: '124' } }
    return game
  })
  const route = ref('#review=123')
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(() => h(ReportPage, { auth, route: route.value }))
  app.mount(host)
  mounted.push({ app, host })
  await vi.waitFor(() => expect(request).toHaveBeenCalledWith('/api/v1/debates/123/annotations', expect.anything()))
  route.value = '#review=124'
  await vi.waitFor(() => expect(host.querySelector('[data-debate-id="124"]')).not.toBeNull())
  rejectFirst(new Error('old response'))
  await Promise.resolve()
  await nextTick()
  expect(host.textContent).not.toContain('批注加载失败')
})

it('裁判团发起裁决并支持单席重试，重评从本人原话提交', async () => {
  const { auth, request } = await signedIn()
  const game = detail({ status: 'not_started', attempt_version: null })
  const onRatingChanged = vi.fn()
  const path = '/api/v1/debates/123'
  const judges = ['逻辑主审', '证据裁判', '价值裁判'].map((name, i) => ({ id: 'preset-' + i, name, role: name, official: true, owned: false, public: true }))
  let verdict: unknown = { status: 'not_started', seats: [] }
  const version = { id: '1', status: 'completed', rewrite: '修订后的辩词', attempt_version: 1, feedback: { change: '表达更直接', reason: '比较标准清晰', new_problem: '' } }
  let versions: unknown[] = []
  request.mockImplementation(async (url, options) => {
    if (url === path) return game
    if (url === path + '/annotations') return { items: [] }
    if (url === path + '/sharing') return { share_id: null, prompt_handled: true, show_prompt: false }
    if (url === '/api/v1/judges') return { items: judges }
    if (url === '/api/v1/judges/models') return { items: [{ id: 'demo', alias: '演示裁判', source: 'local' }, { id: '7', alias: '个人模型', source: 'ai' }] }
    if (url === path + '/verdict' && options.method === 'POST') {
      verdict = { status: 'failed', seats: [{ id: '1', judge_id: 'preset-0', judge_name: '逻辑主审', model_id: '7', model_alias: '个人模型', status: 'failed', source: 'ai' }] }
    } else if (url === path + '/verdict/seats/1/retry') {
      verdict = { status: 'completed', seats: [], elo_delta: 0, score: { user: [80, 81, 82, 83, 84], assistant: [80, 81, 82, 83, 84], user_total: 82, assistant_total: 82, outcome: 'draw', source: 'ai' } }
    }
    if (url.includes('/verdict')) return verdict
    if (url === path + '/repractice' && options.method === 'POST') {
      versions = [version]
      return version
    }
    if (url === path + '/repractice') return versions
    throw new Error('Unexpected report request: ' + url)
  })
  const { host } = mount({ auth, route: '#review=123', onRatingChanged }, ReportPage)
  await vi.waitFor(() => expect(host.querySelectorAll('[data-report-judge] [data-judge-chip]')).toHaveLength(3))
  host.querySelector<HTMLButtonElement>('[data-report-judge] [data-judge-chip]')!.click()
  await nextTick()
  host.querySelector<HTMLButtonElement>('[data-jury-model-trigger="preset-0"]')!.click()
  await nextTick()
  const modelOption = [...host.querySelectorAll<HTMLButtonElement>('.model-menu button')].find(button => button.textContent?.includes('个人模型'))
  expect(modelOption).toBeDefined()
  modelOption!.click()
  await nextTick()
  clickText(host, '调用 AI 裁判团裁决')
  await vi.waitFor(() => expect(host.textContent).toContain('重试此席'))
  expect(request).toHaveBeenCalledWith(path + '/verdict', expect.objectContaining({ method: 'POST', body: { seats: [{ judge_id: 'preset-0', model_id: '7' }] } }))
  clickText(host, '重试此席')
  await vi.waitFor(() => expect(host.querySelector('[data-report-score]')?.textContent).toContain('0 ELO'))
  expect(onRatingChanged).toHaveBeenCalledOnce()

  clickText(host, '修订并重评')
  await nextTick()
  const form = host.querySelector<HTMLFormElement>('.training-repractice form')!
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await nextTick()
  expect(host.textContent).toContain('请先修改原句')
  const draft = form.querySelector('textarea')!
  draft.value = version.rewrite
  draft.dispatchEvent(new Event('input', { bubbles: true }))
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await vi.waitFor(() => expect(host.textContent).toContain(version.feedback.reason))
  expect(request).toHaveBeenCalledWith(path + '/repractice', expect.objectContaining({
    method: 'POST', body: expect.objectContaining({ message_id: '11', quote: '<b>保留原文</b>', rewrite: version.rewrite }),
  }))
  expect(onRatingChanged).toHaveBeenCalledOnce()
})


it('本人完赛停留 12 秒询问公开，确认后可撤回并导出 Markdown', async () => {
  const { auth, request } = await signedIn()
  const game = detail({ status: 'not_started', attempt_version: null })
  const path = '/api/v1/debates/123/sharing'
  const shareId = 'a6fac754-30d9-4db9-880e-f3f1a45d90e9'
  let prompted = false
  let published = false
  request.mockImplementation(async (url, options) => {
    if (url === path) {
      const action = (options.body as { action?: string } | undefined)?.action
      const show_prompt = action === 'prompt' && !prompted
      if (action === 'prompt') prompted = true
      if (action === 'publish') published = true
      if (action === 'withdraw') published = false
      return { share_id: published ? shareId : null, prompt_handled: prompted, show_prompt }
    }
    if (url.endsWith('/verdict')) return { status: 'not_started', seats: [] }
    if (url.endsWith('/repractice')) return []
    if (url.endsWith('/123')) return game
    return { items: [] }
  })
  vi.useFakeTimers()
  const { host } = mount({ auth, route: '#review=123' }, ReportPage)
  await vi.advanceTimersByTimeAsync(0)
  await vi.advanceTimersByTimeAsync(11_999)
  expect(host.querySelector('[data-share-confirm]')).toBeNull()
  expect(prompted).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  const dialog = host.querySelector<HTMLElement>('[data-share-confirm]')
  expect(dialog).not.toBeNull()
  expect(published).toBe(false)

  clickText(dialog!, '确认公开')
  await vi.advanceTimersByTimeAsync(0)
  expect(host.querySelector('[data-share-confirm]')).toBeNull()
  expect(host.querySelector('[data-report-withdraw]')).not.toBeNull()
  expect(host.querySelector('[data-report-export]')?.getAttribute('href')).toBe(path + '/markdown')
  clickText(host, '撤回公开')
  await vi.advanceTimersByTimeAsync(0)
  expect(host.querySelector('[data-report-withdraw]')).toBeNull()
  await vi.advanceTimersByTimeAsync(12_000)
  expect(host.querySelector('[data-share-confirm]')).toBeNull()
})


it('自定义裁判以私密状态保存，公开前确认且可以撤回', async () => {
  const { auth, request } = await signedIn()
  const game = detail({ status: 'not_started', attempt_version: null })
  const judge = { id: 'custom-1', name: '交锋裁判', role: '比较双方回应', official: false, public: false, owned: true }
  request.mockImplementation(async (url, options) => {
    if (url === '/api/v1/judges' && options.method === 'POST') return judge
    if (url === '/api/v1/judges/custom-1/visibility') return { ...judge, ...(options.body as { public: boolean }) }
    if (url.endsWith('/verdict')) return { status: 'not_started', seats: [] }
    if (url.endsWith('/repractice')) return []
    if (url.endsWith('/sharing')) return { share_id: null, prompt_handled: true, show_prompt: false }
    if (url.endsWith('/123')) return game
    return { items: [] }
  })
  const { host } = mount({ auth, route: '#review=123' }, ReportPage)
  await vi.waitFor(() => expect(host.querySelector('[data-report-judge]')).not.toBeNull())
  clickText(host, '自定义 AI 裁判风格')
  await vi.waitFor(() => expect(host.querySelector('[data-judge-modal]')).not.toBeNull())
  let dialog = host.querySelector<HTMLElement>('[data-judge-modal]')!
  for (const [node, value] of [[dialog.querySelector('input')!, judge.name], [dialog.querySelector('textarea')!, judge.role]] as const) {
    node.value = value
    node.dispatchEvent(new Event('input', { bubbles: true }))
  }
  await nextTick()
  clickText(dialog, '加入裁判团')
  await vi.waitFor(() => expect(request.mock.calls.some(([path, options]) => path === '/api/v1/judges' && options.method === 'POST')).toBe(true))
  clickText(host, '自定义 AI 裁判风格')
  await vi.waitFor(() => expect(host.querySelector('[data-judge-modal]')).not.toBeNull())
  dialog = host.querySelector<HTMLElement>('[data-judge-modal]')!
  await vi.waitFor(() => expect(dialog.textContent).toContain('交锋裁判'))
  expect(dialog.textContent).toContain('仅自己可见')
  clickText(dialog, '公开裁判')
  await nextTick()
  const visibilityCalls = () => request.mock.calls.filter(([path]) => path.endsWith('/visibility'))
  expect(visibilityCalls()).toHaveLength(0)
  clickText(dialog, '确认公开裁判')
  await vi.waitFor(() => expect(dialog.textContent).toContain('撤回公开'))
  clickText(dialog, '撤回公开')
  await vi.waitFor(() => expect(dialog.textContent).toContain('仅自己可见'))
  expect(visibilityCalls().map(([, options]) => options.body)).toEqual([{ public: true }, { public: false }])
})
