// @vitest-environment jsdom
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import RepracticePanel from './RepracticePanel.vue'
import type { ApiClient } from '../../api/client'
import type { RepracticeVersion } from '../../types/api'

const mounted: Array<{ app: App; host: HTMLDivElement }> = []

function version(value: number): RepracticeVersion {
  return {
    id: String(value),
    attempt_version: value,
    status: 'completed',
    quote: `**原话 ${value}**`,
    rewrite: `**改写 ${value}**`,
    feedback: {
      change: `**变化 ${value}**`,
      reason: `理由 ${value}`,
      new_problem: `仍需留意 ${value}`,
      before_score: 70 + value,
      after_score: 73 + value,
    },
  }
}

async function mount(items: RepracticeVersion[]) {
  const request = vi.fn().mockResolvedValue(items)
  const client = { request } as unknown as ApiClient
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(h(RepracticePanel, { client, debateId: '123' }))
  app.mount(host)
  mounted.push({ app, host })
  await vi.waitFor(() => expect(host.querySelectorAll('[data-training-repractice-item]')).toHaveLength(Math.min(5, items.length)))
  return { host, request }
}

afterEach(() => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
})

describe('RepracticePanel', () => {
  it('最新版本在前，默认只展开最新一条，并用安全 Markdown 渲染内容', async () => {
    const { host, request } = await mount([3, 7, 1, 6, 5, 2, 4].map(version))
    expect(request).toHaveBeenCalledWith('/api/v1/debates/123/repractice', expect.anything())

    const articles = [...host.querySelectorAll<HTMLElement>('[data-repractice-version]')]
    expect(articles.map(article => article.dataset.repracticeVersion)).toEqual(['7', '6', '5', '4', '3'])
    expect(host.querySelectorAll('[data-repractice-body]')).toHaveLength(1)

    const latest = articles[0]!
    expect(latest.querySelector('[data-repractice-toggle]')?.getAttribute('aria-expanded')).toBe('true')
    expect(latest.textContent).toContain('原话 7')
    expect(latest.textContent).toContain('改写 7')
    expect(latest.textContent).toContain('变化 7')
    expect(latest.textContent).toContain('理由 7')
    expect(latest.textContent).toContain('仍需留意 7')
    expect(latest.textContent).not.toContain('**')

    articles[1]!.querySelector<HTMLButtonElement>('[data-repractice-toggle]')!.click()
    await nextTick()
    expect(host.querySelectorAll('[data-repractice-body]')).toHaveLength(1)
    expect(articles[0]!.querySelector('[data-repractice-body]')).toBeNull()
    expect(articles[1]!.querySelector('[data-repractice-body]')).not.toBeNull()

    articles[1]!.querySelector<HTMLButtonElement>('[data-repractice-toggle]')!.click()
    await nextTick()
    expect(host.querySelectorAll('[data-repractice-body]')).toHaveLength(0)
  })

  it('超过 5 条时每页显示 5 条，并可翻到下一页', async () => {
    const { host } = await mount([1, 2, 3, 4, 5, 6, 7].map(version))
    const pagination = host.querySelector<HTMLElement>('[data-repractice-pagination]')!
    expect(pagination).not.toBeNull()
    expect(host.querySelector('[data-repractice-page="1"]')?.getAttribute('aria-current')).toBe('page')

    host.querySelector<HTMLButtonElement>('[data-repractice-page="2"]')!.click()
    await nextTick()
    const articles = [...host.querySelectorAll<HTMLElement>('[data-repractice-version]')]
    expect(articles).toHaveLength(2)
    expect(articles.map(article => article.dataset.repracticeVersion)).toEqual(['2', '1'])
    expect(host.querySelector('[data-repractice-page="2"]')?.getAttribute('aria-current')).toBe('page')
    expect(host.querySelectorAll('[data-repractice-body]')).toHaveLength(0)

    articles[0]!.querySelector<HTMLButtonElement>('[data-repractice-toggle]')!.click()
    await nextTick()
    expect(articles[0]!.querySelector('[data-repractice-body]')).not.toBeNull()
  })
})
