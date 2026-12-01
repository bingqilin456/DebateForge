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
