import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPersonalModelApi } from './personalModel'
import { createApiClient } from './client'

const configured = { enabled: true, configured: true, alias: '训练用模型', verified: false, used: false }
const checkedAt = '2026-12-01T05:30:00Z'
const balance = {
  supported: true,
  provider: 'deepseek',
  configured: true,
  currency: 'CNY',
  total_balance: '18.42',
  granted_balance: '0.00',
  topped_up_balance: '18.42',
  is_available: true,
  checked_at: checkedAt,
  cached: false,
  console_url: 'https://platform.deepseek.com/usage',
  message: '',
}
afterEach(() => vi.unstubAllGlobals())

function response(data: unknown) {
  return new Response(JSON.stringify({ data, request_id: 'req-model' }), {
    headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'req-model' },
  })
}

describe('个人模型 API', () => {
  it('保存只提交配置，校验和停用由各自的显式动作触发', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response(configured))
      .mockResolvedValueOnce(response({ ok: true }))
      .mockResolvedValueOnce(response({ ok: true }))
    vi.stubGlobal('fetch', fetch)
    const api = createPersonalModelApi(createApiClient({ getCsrfToken: () => 'fake-csrf' }))
    await expect(api.save({ provider: 'custom', model: 'synthetic-model', alias: configured.alias,
      base_url: 'https://models.invalid/v1', api_key: 'synthetic-test-only' })).resolves.toEqual(configured)
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/api/v1/settings/model'])
    await api.test()
    await api.remove()
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      '/api/v1/settings/model', '/api/v1/settings/model/test', '/api/v1/settings/model/remove',
    ])
  })

  it('读取可区分已保存、已验证与已实际使用，并拒绝回传密钥', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response({ ...configured, verified: true, used: false }))
      .mockResolvedValueOnce(response({ ...configured, api_key: 'synthetic-test-only' }))
    vi.stubGlobal('fetch', fetch)
    const api = createPersonalModelApi(createApiClient())
    await expect(api.get()).resolves.toMatchObject({ configured: true, verified: true, used: false })
    await expect(api.get()).rejects.toMatchObject({ kind: 'format' })
  })

  it('余额使用独立超时与显式刷新参数，并接受两位小数金额字符串', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response(balance))
      .mockResolvedValueOnce(response({ ...balance, total_balance: '20.00', cached: false }))
    vi.stubGlobal('fetch', fetch)
    const api = createPersonalModelApi(createApiClient())

    await expect(api.balance()).resolves.toMatchObject({ total_balance: '18.42', provider: 'deepseek' })
    await expect(api.balance(true)).resolves.toMatchObject({ total_balance: '20.00' })
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      '/api/v1/settings/model/balance',
      '/api/v1/settings/model/balance?refresh=1',
    ])
  })

  it('允许未配置时 provider 与金额为空，但拒绝数字金额、未知字段和密钥', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response({
        supported: false,
        provider: '',
        configured: false,
        currency: 'CNY',
        total_balance: '',
        granted_balance: '',
        topped_up_balance: '',
        is_available: false,
        checked_at: checkedAt,
        cached: false,
        console_url: '',
        message: '尚未配置个人模型。',
      }))
      .mockResolvedValueOnce(response({ ...balance, total_balance: 18.42 }))
      .mockResolvedValueOnce(response({ ...balance, provider: '' }))
      .mockResolvedValueOnce(response({ ...balance, unexpected: true }))
      .mockResolvedValueOnce(response({ ...balance, api_key: 'synthetic-test-only' }))
    vi.stubGlobal('fetch', fetch)
    const api = createPersonalModelApi(createApiClient())

    await expect(api.balance()).resolves.toMatchObject({ configured: false, provider: '' })
    await expect(api.balance()).rejects.toMatchObject({ kind: 'format' })
    await expect(api.balance()).rejects.toMatchObject({ kind: 'format' })
    await expect(api.balance()).rejects.toMatchObject({ kind: 'format' })
    await expect(api.balance()).rejects.toMatchObject({ kind: 'format' })
  })
})
