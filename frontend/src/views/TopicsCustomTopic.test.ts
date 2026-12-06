// @vitest-environment jsdom
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import NeonCatalogEditor from '../components/debate/NeonCatalogEditor.vue'
import { createApiClient } from '../api/client'
import { CUSTOM_TOPIC_BACKGROUND_MAX_CHARS, CUSTOM_TOPIC_TITLE_MAX_CHARS } from '../shared/limits'

let app: App
let host: HTMLDivElement
const request = vi.fn<typeof fetch>()
const topic = { id: '1', title: '我的辩题', background: '', category: 'technology', heat: 0, public: false, owned: true, official: false }

function response(data: unknown, status = 201) {
  return new Response(JSON.stringify({ ...(status < 400 ? { data } : data as object), request_id: 'topic-test' }), {
    status, headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'topic-test' },
  })
}

async function open() {
  const created = vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(() => h(NeonCatalogEditor, {
    editorKind: 'topics', client: createApiClient({ getCsrfToken: () => 'test-csrf' }),
    disabled: false, showManagement: false, topics: [], opponents: [], 'onTopic-created': created,
  }))
  app.mount(host)
  const form = await vi.waitFor(() => {
    const result = document.querySelector<HTMLFormElement>('.arco-modal form')
    expect(result).not.toBeNull()
    return result!
  })
  const title = form.querySelector<HTMLInputElement>('input[required]')!
  const background = form.querySelector<HTMLTextAreaElement>('textarea')!
  const save = form.querySelector<HTMLButtonElement>('[type="submit"]')!
  return { form, title, background, save, created }
}

async function fill(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  field.value = value
  field.dispatchEvent(new Event('input'))
  await nextTick()
}

function submit(form: HTMLFormElement) {
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
}

beforeEach(() => { request.mockReset(); vi.stubGlobal('fetch', request) })
afterEach(() => { app?.unmount(); host?.remove(); vi.unstubAllGlobals() })

it('弹窗按 Unicode 码点限制标题与背景，拒绝纯空白标题', async () => {
  const { title, background, save } = await open()
  await fill(title, '  ')
  expect(save.disabled).toBe(true)
  await fill(title, '𠮷'.repeat(CUSTOM_TOPIC_TITLE_MAX_CHARS + 1))
  expect(save.disabled).toBe(true)
  await fill(title, '𠮷'.repeat(CUSTOM_TOPIC_TITLE_MAX_CHARS))
  await fill(background, '𠮷'.repeat(CUSTOM_TOPIC_BACKGROUND_MAX_CHARS))
  expect(save.disabled).toBe(false)
  await fill(background, background.value + '𠮷')
  expect(save.disabled).toBe(true)
})

it('私密创建保留原始文本，只提交一次，并交接目录 ID', async () => {
  request.mockResolvedValue(response(topic))
  const { form, title, background, created } = await open()
  await fill(title, '  我的辩题  ')
  await fill(background, '<img src=x>')
  expect(form.querySelector('img')).toBeNull()
  expect(form.querySelector<HTMLInputElement>('[type="checkbox"]')?.checked).toBe(false)
  submit(form); submit(form)
  await vi.waitFor(() => expect(created).toHaveBeenCalledWith(topic, 'beginner'))
  expect(request).toHaveBeenCalledOnce()
  expect(request.mock.calls[0]?.[0]).toBe('/api/v1/neon-catalog/topics')
  expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body))).toEqual({
    title: '  我的辩题  ', background: '<img src=x>', category: 'technology',
  })
})

it('公开失败保留已创建的目录项，再试时只更新可见性', async () => {
  request.mockResolvedValueOnce(response(topic))
    .mockResolvedValueOnce(response({ error: { code: 'dependency_unavailable' } }, 503))
    .mockResolvedValueOnce(response({ public: true }, 200))
  const { form, title, created } = await open()
  await fill(title, topic.title)
  form.querySelector<HTMLInputElement>('[type="checkbox"]')!.click()
  await nextTick()
  submit(form)
  await vi.waitFor(() => expect(form.querySelector('[role="alert"]')?.textContent).toContain('内容已保存'))
  expect(created).not.toHaveBeenCalled()
  submit(form)
  await vi.waitFor(() => expect(created).toHaveBeenCalledWith({ ...topic, public: true }, 'beginner'))
  expect(request.mock.calls.map(([path]) => path)).toEqual([
    '/api/v1/neon-catalog/topics',
    '/api/v1/neon-catalog/topics/1/visibility',
    '/api/v1/neon-catalog/topics/1/visibility',
  ])
})

it('支持在自定义辩题与辩手弹窗内二次确认删除本人条目', async () => {
  request.mockImplementation(async () => response({ ok: true }, 200))
  const removedTopic = vi.fn()
  const removedOpponent = vi.fn()
  const opponent = {
    id: '2', name: '逻辑猎手', tag: '归谬', difficulty: 'varsity' as const,
    persona: '盯紧前提', heat: 0, public: false, owned: true, official: false,
  }
  host = document.createElement('div')
  document.body.append(host)
  app = createApp(() => h(NeonCatalogEditor, {
    editorKind: 'opponents',
    client: createApiClient({ getCsrfToken: () => 'test-csrf' }),
    disabled: false,
    showManagement: true,
    topics: [{ ...topic, category: 'technology' }],
    opponents: [opponent],
    'onTopic-removed': removedTopic,
    'onOpponent-removed': removedOpponent,
  }))
  app.mount(host)

  const deleteOpponentBtn = await vi.waitFor(() => {
    const el = document.querySelector<HTMLButtonElement>('[data-modal-delete-opponent="2"]')
    expect(el).not.toBeNull()
    return el!
  })
  deleteOpponentBtn.click()
  await nextTick()
  expect(request).not.toHaveBeenCalled()

  const confirmOpponentBtn = document.querySelector<HTMLButtonElement>('[data-modal-confirm-delete-opponent="2"]')!
  confirmOpponentBtn.click()
  await vi.waitFor(() => expect(removedOpponent).toHaveBeenCalledWith('2'))
  expect(request.mock.calls[0]?.[0]).toBe('/api/v1/neon-catalog/opponents/2/remove')

  // 同样验证底部管理区删除自定义辩题
  const deleteTopicBtn = host.querySelector<HTMLButtonElement>('[data-delete-topic="1"]')!
  deleteTopicBtn.click()
  await nextTick()
  host.querySelector<HTMLButtonElement>('[data-confirm-delete-topic="1"]')!.click()
  await vi.waitFor(() => expect(removedTopic).toHaveBeenCalledWith('1'))
  expect(request.mock.calls[1]?.[0]).toBe('/api/v1/neon-catalog/topics/1/remove')
})
