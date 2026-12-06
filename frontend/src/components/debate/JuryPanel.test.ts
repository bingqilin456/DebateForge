// @vitest-environment jsdom
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import JuryPanel from './JuryPanel.vue'
import type { ApiClient } from '../../api/client'

const mounted: Array<{ app: App; host: HTMLDivElement }> = []

function client(): ApiClient {
  return {
    request: vi.fn(async (path: string) => {
      if (path === '/api/v1/judges') {
        return { items: [{ id: 'preset-1', name: '逻辑主审', role: '主评', public: true, owned: false, official: true }] }
      }
      if (path === '/api/v1/judges/models') {
        return { items: [{ id: 'demo', alias: '演示裁判', source: 'local' }, { id: '7', alias: '个人模型', source: 'ai' }] }
      }
      if (path.endsWith('/verdict')) return { status: 'not_started', seats: [] }
      throw new Error(`Unexpected request: ${path}`)
    }),
    requestStream: vi.fn(),
  } as unknown as ApiClient
}

function mount(props: Record<string, unknown>) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(h(JuryPanel, { client: client(), debateId: '123', ...props }))
  app.mount(host)
  mounted.push({ app, host })
  return host
}

beforeEach(() => { vi.restoreAllMocks() })
afterEach(() => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
})

it('普通练手局允许选用真实个人模型裁判，并提示不计正式 ELO', async () => {
  const host = mount({ practice: true })
  const chip = await vi.waitFor(() => {
    const value = host.querySelector<HTMLButtonElement>('[data-judge-chip]')
    expect(value).not.toBeNull()
    return value!
  })
  expect(host.querySelector('[data-jury-practice]')?.textContent).toContain('不计入正式 ELO')
  chip.click()
  await nextTick()
  host.querySelector<HTMLButtonElement>('[data-jury-model-trigger="preset-1"]')!.click()
  await nextTick()
  const options = [...host.querySelectorAll<HTMLButtonElement>('.model-menu button')].map(button => button.textContent ?? '')
  expect(options.some(text => text.includes('个人模型'))).toBe(true)
  expect(options.some(text => text.includes('演示裁判'))).toBe(true)
})

it('仅当本局含 fake 演示回复时限制裁判模型为本地演示', async () => {
  const host = mount({ practice: true, restrictDemo: true })
  const chip = await vi.waitFor(() => {
    const value = host.querySelector<HTMLButtonElement>('[data-judge-chip]')
    expect(value).not.toBeNull()
    return value!
  })
  expect(host.querySelector('[data-jury-demo-only]')?.textContent).toContain('仅可使用本地演示裁判')
  chip.click()
  await nextTick()
  host.querySelector<HTMLButtonElement>('[data-jury-model-trigger="preset-1"]')!.click()
  await nextTick()
  const options = [...host.querySelectorAll<HTMLButtonElement>('.model-menu button')].map(button => button.textContent ?? '')
  expect(options.some(text => text.includes('个人模型'))).toBe(false)
  expect(options.some(text => text.includes('演示裁判'))).toBe(true)
})

it('已评阅席位卡突出双方均分与五维标签，并支持摘要优先与完整评语展开收起', async () => {
  const fullReason = '正方立论清晰，抓住多早算早的核心前提持续追打。反方守住门槛效应有一定说服力，但回避可操作边界。双方论据均以经验举例为主，核心争点集中在试错成本与机会成本。综合判正方略优。'
  const host = mount({
    readOnly: true,
    previewVerdict: {
      status: 'completed',
      seats: [{
        id: 'seat-1',
        judge_id: 'preset-1',
        judge_name: '逻辑主审',
        model_id: '7',
        model_alias: 'deepseek',
        status: 'completed',
        source: 'ai',
        user: [84, 80, 82, 72, 78],
        assistant: [82, 78, 88, 80, 76],
        reason: fullReason,
      }],
    },
  })
  await nextTick()

  expect(host.querySelector('[data-seat-model-bar]')?.textContent).toContain('deepseek')
  expect(host.querySelector('[data-seat-model-bar]')?.textContent).toContain('个人模型')
  expect(host.querySelector('[data-seat-outcome]')?.textContent?.trim()).toBe('判 AI 胜')
  expect(host.querySelector('[data-seat-user-avg]')?.textContent?.trim()).toBe('79.2')
  expect(host.querySelector('[data-seat-assistant-avg]')?.textContent?.trim()).toBe('80.8')

  const board = host.querySelector('[data-seat-scoreboard]')?.textContent ?? ''
  for (const dim of ['逻辑', '论据', '反击', '价值', '表达']) {
    expect(board).toContain(dim)
  }
  expect(board).toContain('AI +1.6')

  expect(host.querySelector('[data-seat-verdict]')?.textContent).toContain('综合判正方略优。')
  expect(host.querySelector('[data-seat-highlights]')?.textContent).toContain('正方要点')
  expect(host.querySelector('[data-seat-highlights]')?.textContent).toContain('反方要点')
  expect(host.querySelector('[data-seat-full-reason]')).toBeNull()

  const toggle = host.querySelector<HTMLButtonElement>('[data-seat-toggle-detail]')!
  expect(toggle.textContent).toContain('展开完整评语')
  toggle.click()
  await nextTick()
  expect(host.querySelector('[data-seat-full-reason]')?.textContent).toContain(fullReason)
  expect(toggle.textContent).toContain('收起完整评语')

  toggle.click()
  await nextTick()
  expect(host.querySelector('[data-seat-full-reason]')).toBeNull()
})

it('支持在自定义裁判弹窗中二次确认删除本人裁判，并同步移出已选席位', async () => {
  const customJudge = { id: '42', name: '严格逻辑官', role: '盯紧前提与偷换概念', public: false, owned: true, official: false }
  const req = vi.fn(async (path: string, options?: { method?: string }) => {
    if (path === '/api/v1/judges' && (!options?.method || options.method === 'GET')) {
      return {
        items: [
          { id: 'preset-1', name: '逻辑主审', role: '主评', public: true, owned: false, official: true },
          customJudge,
        ],
      }
    }
    if (path === '/api/v1/judges/models') {
      return { items: [{ id: 'demo', alias: '演示裁判', source: 'local' }] }
    }
    if (path === '/api/v1/judges/42/remove' && options?.method === 'POST') {
      return { ok: true }
    }
    if (path.endsWith('/verdict')) return { status: 'not_started', seats: [] }
    throw new Error(`Unexpected request: ${path}`)
  })
  const host = mount({ client: { request: req, requestStream: vi.fn() } as unknown as ApiClient })

  // 先选中自定义裁判进席位
  const customChip = await vi.waitFor(() => {
    const chips = [...host.querySelectorAll<HTMLButtonElement>('[data-judge-chip]')]
    const target = chips.find(btn => btn.textContent?.includes('严格逻辑官'))
    expect(target).toBeDefined()
    return target!
  })
  customChip.click()
  await nextTick()
  expect(host.querySelectorAll('[data-jury-seat]')).toHaveLength(1)

  // 打开自定义裁判弹窗并二次确认删除
  const openBtn = [...host.querySelectorAll<HTMLButtonElement>('button')].find(btn => btn.textContent?.includes('自定义 AI 裁判风格'))!
  openBtn.click()
  await nextTick()

  const deleteBtn = await vi.waitFor(() => {
    const btn = host.querySelector<HTMLButtonElement>('[data-delete-judge="42"]')
    expect(btn).not.toBeNull()
    return btn!
  })
  deleteBtn.click()
  await nextTick()
  expect(req.mock.calls.some(([path]) => path === '/api/v1/judges/42/remove')).toBe(false)

  host.querySelector<HTMLButtonElement>('[data-confirm-delete-judge="42"]')!.click()
  await vi.waitFor(() => expect(req.mock.calls.some(([path]) => path === '/api/v1/judges/42/remove')).toBe(true))
  await nextTick()

  expect(host.querySelector('[data-custom-judge-row="42"]')).toBeNull()
  expect(host.querySelectorAll('[data-jury-seat]')).toHaveLength(0)
})
