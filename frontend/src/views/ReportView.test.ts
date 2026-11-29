// @vitest-environment jsdom
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

function mount(props: Record<string, unknown>) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(() => h(ReportView, props))
  app.mount(host)
  mounted.push({ app, host })
  return { app, host }
}

afterEach(() => {
  for (const { app, host } of mounted.splice(0)) {
    app.unmount()
    host.remove()
  }
})

describe('ReportView', () => {
  it('保留未开始总结状态并转发开始事件，演示能力明确标为待接入', async () => {
    const start = vi.fn()
    const { host } = mount({
      detail: detail({ status: 'not_started', attempt_version: null }),
      canStart: true,
      'onStart-summary': start,
    })

    expect(host.querySelector('[data-view="report"]')).not.toBeNull()
    expect(host.textContent).toContain('生成结构化总结')
    expect(host.textContent).toContain('评分待接入')
    expect(host.textContent).toContain('雷达评分待接入')
    expect(host.textContent).toContain('公开复盘到热门榜（待接入）')
    expect(host.querySelector<HTMLButtonElement>('[data-report-export]')?.disabled).toBe(true)

    host.querySelector<HTMLButtonElement>('[data-start-summary]')!.click()
    expect(start).toHaveBeenCalledOnce()
  })

  it('展示真实总结内容和正式实录，并按纯文本渲染用户内容', () => {
    const completed: SummaryStatus = {
      status: 'completed',
      attempt_version: 1,
      schema_version: 1,
      content: {
        strengths: [{ round_no: 1, point: '论点清楚', reason: '说明完整' }],
        issues: [{ round_no: 1, point: '证据不足', reason: '需要补充材料' }],
        suggestions: [{ round_no: 1, action: '补充数据', example: '加入来源明确的案例' }],
      },
    }
    const { host } = mount({ detail: detail(completed) })

    expect(host.querySelector('[data-summary-completed]')).not.toBeNull()
    expect(host.querySelector('[data-summary-group="strengths"]')?.textContent).toContain('论点清楚')
    expect(host.querySelectorAll('[data-round-no="1"]')).toHaveLength(2)
    expect(host.textContent).toContain('<b>保留原文</b>')
    expect(host.querySelector('b')).toBeNull()
  })

  it('按原文码点区间渲染批注标记并联动检查器', async () => {
    const annotation: ReportAnnotation = {
      id: 'annotation-1',
      category: 'strength',
      label: '论证有效',
      quote: '保留原文',
      start_cp: 3,
      end_cp: 7,
      reason: '引用保持了原文边界。',
      improvement: '可以继续补充可核验的证据。',
    }
    const { host } = mount({ detail: detail({ status: 'not_started', attempt_version: null }), annotations: { '11': [annotation] } })
    await nextTick()
    const marker = host.querySelector<HTMLElement>('.annotation-mark')
    expect(marker?.textContent).toBe('保留原文')
    marker?.click()
    await Promise.resolve()
    expect(host.textContent).toContain('引用保持了原文边界。')
    expect(host.textContent).toContain('可以继续补充可核验的证据。')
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
