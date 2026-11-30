// @vitest-environment jsdom
import { createApp, h, nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import ModelSettings from './ModelSettings.vue'
import type { ApiClient } from '../api/client'

let cleanup: (() => void) | undefined

function mountSettings() {
  const request = vi.fn(async (path: string) => {
    if (path === '/api/v1/settings/model') {
      return { enabled: true, configured: true, provider: 'deepseek', model: 'deepseek-chat', alias: '我的模型', verified: true, used: false }
    }
    if (path === '/api/v1/judges/models') {
      return {
        items: [
          { id: 'demo', alias: '本地演示裁判', source: 'local' },
          { id: '7', alias: '裁判二号', source: 'ai' },
        ],
      }
    }
    return { ok: true }
  })
  const host = document.createElement('div')
  const app = createApp(h(ModelSettings, { client: { request } as unknown as ApiClient }))
  app.mount(host)
  cleanup = () => app.unmount()
  return { host, request }
}

afterEach(() => { cleanup?.() })

it('统一展示主模型与附加裁判席，并支持裁判模型测试连接', async () => {
  const { host, request } = mountSettings()
  await vi.waitFor(() => expect(host.textContent).toContain('已配置模型'))
  await vi.waitFor(() => expect(host.textContent).toContain('裁判二号'))
  expect(host.textContent).toContain('用于对辩、教练批注、队友/框架/锦囊、修订重评、道场 AI 与默认裁判')
  expect(host.textContent).toContain('用于多模型裁判团分票')
  expect(host.querySelectorAll('.model-card').length).toBe(2)

  const judgeCard = host.querySelectorAll('.model-card')[1] as HTMLElement
  const testButton = [...judgeCard.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.includes('测试连接'))
  expect(testButton).toBeTruthy()
  testButton!.click()
  await vi.waitFor(() => expect(request).toHaveBeenCalledWith('/api/v1/judges/models/7/test', expect.anything()))
  await vi.waitFor(() => expect(judgeCard.textContent).toContain('连接正常'))
})

it('切换服务商时填充模型预设并展示对应官方教程', async () => {
  const { host } = mountSettings()
  await vi.waitFor(() => expect(host.textContent).toContain('已配置模型'))

  const select = host.querySelector<HTMLSelectElement>('#neon-provider')!
  const modelInput = host.querySelector<HTMLInputElement>('#neon-model-id')!
  select.value = 'openai'
  select.dispatchEvent(new Event('change'))
  await nextTick()
  expect(modelInput.value).toBe('gpt-4o-mini')
  expect(modelInput.placeholder).toBe('gpt-4o-mini')
  const docs = host.querySelector<HTMLAnchorElement>('.docs-link')!
  expect(docs.href).toBe('https://platform.openai.com/docs/quickstart')
  expect(docs.target).toBe('_blank')
  expect(docs.rel).toBe('noopener noreferrer')

  select.value = 'doubao'
  select.dispatchEvent(new Event('change'))
  await nextTick()
  expect(modelInput.value).toBe('')
  expect(modelInput.placeholder).toContain('ep-')
  expect(host.querySelector<HTMLAnchorElement>('.docs-link')!.href).toBe('https://www.volcengine.com/docs/82379/1399008')
})
