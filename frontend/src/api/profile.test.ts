import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApiClient } from './client'
import { getOwnActivity, getPublicActivity } from './profile'

const summary = {
  total_chars: 18_400,
  best_score: 88.5,
  completed_debates: 12,
  longest_streak: 9,
  current_streak: 4,
  active_days: 37,
}
const day = {
  date: '2026-11-30',
  debates: 2,
  rounds: 8,
  dojo_count: 3,
  chars: 1_240,
  level: 3,
}
const scene = {
  scene: 'debate',
  label: '对辩交锋',
  calls: 4,
  input_tokens: 1_200,
  output_tokens: 2_400,
  estimated_cost_cny: 0.03,
}

function response(data: unknown) {
  return new Response(JSON.stringify({ data, request_id: 'req-activity' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'X-Request-ID': 'req-activity' },
  })
}

afterEach(() => vi.unstubAllGlobals())

describe('个人活动 API', () => {
  it('本人视角读取 Token、场景账本与每日活跃度', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response({
      summary: { ...summary, total_tokens: 92_000, estimated_cost_cny: 1.26 },
      days: [{ ...day, tokens: 4_560 }],
      usage_by_scene: [scene],
    }))
    vi.stubGlobal('fetch', fetch)
    const client = createApiClient()

    await expect(getOwnActivity(client)).resolves.toMatchObject({
      summary: { total_chars: 18_400, total_tokens: 92_000 },
      usage_by_scene: [{ label: '对辩交锋' }],
    })
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/v1/profile/activity')
  })

  it('公开视角只读取公开聚合，并校验路径编码', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response({ summary, days: [day] }))
    vi.stubGlobal('fetch', fetch)
    const client = createApiClient()

    await expect(getPublicActivity(client, '42')).resolves.toMatchObject({ summary, days: [day] })
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/v1/public/profiles/42/activity')
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ credentials: 'same-origin' })
  })

  it('拒绝非法热力等级，并阻止公开响应夹带私有 Token 数据', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(response({
        summary: { ...summary, total_tokens: 92_000, estimated_cost_cny: 1.26 },
        days: [{ ...day, level: 5, tokens: 4_560 }],
        usage_by_scene: [scene],
      }))
      .mockResolvedValueOnce(response({ summary, days: [{ ...day, tokens: 4_560 }] }))
    vi.stubGlobal('fetch', fetch)
    const client = createApiClient()

    await expect(getOwnActivity(client)).rejects.toMatchObject({ kind: 'format' })
    await expect(getPublicActivity(client, '42')).rejects.toMatchObject({ kind: 'format' })
  })
})
