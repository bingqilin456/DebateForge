// @vitest-environment jsdom
import { createApp, h, nextTick } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import DojoView from './DojoView.vue'
import type { ApiClient } from '../api/client'

const questions = ['one', 'two'].map(id => ({ id, quote: id, source: 'builtin', options: ['A', 'B', 'C', 'D'] }))
const feedback = { question_id: 'one', choice: 0, correct: 0, explanation: '解析', rewarded: true, elo_delta: 5 }
let cleanup: (() => void) | undefined

function mountDojo(answers: unknown[] = [], history: unknown = { notice: '暂无历史对局' }, answerOverride?: unknown, stateOverride?: unknown) {
  const request = vi.fn(async (path: string, _init?: unknown) => {
    if (path.endsWith('/answer')) return answerOverride ?? { ...feedback, question_id: answers.length ? 'two' : 'one' }
    if (path.endsWith('/history-quiz')) return history
    if (path.endsWith('/techniques')) return { title: '检验依据', guide: '追问证据', quote: '本人原句', reason: '论据不足', source: 'history' }
    return stateOverride ?? { questions, feedback: answers }
  })
  const ratingChanged = vi.fn()
  const host = document.createElement('div')
  const app = createApp(h(DojoView, { client: { request } as unknown as ApiClient, onRatingChanged: ratingChanged }))
  app.mount(host)
  cleanup = () => app.unmount()
  return { host, request, ratingChanged }
}

async function openRecords(host: HTMLElement) {
  host.querySelector<HTMLButtonElement>('[data-dojo-tab="records"]')!.click()
  await nextTick()
}

beforeEach(() => { localStorage.clear() })
afterEach(() => { cleanup?.(); vi.useRealTimers() })

it('参考计时归零后仍可提交，并按服务端奖励刷新积分', async () => {
  vi.useFakeTimers()
  const { host, request, ratingChanged } = mountDojo()
  await vi.advanceTimersByTimeAsync(0)
  expect(host.querySelector('[role="timer"]')?.getAttribute('aria-label')).toBe('剩余 30 秒')
  await vi.advanceTimersByTimeAsync(30000)
  expect(host.querySelector('[role="timer"]')?.getAttribute('aria-label')).toBe('剩余 30 秒')
  buttonByText(host, '开始计时').click()
  await vi.advanceTimersByTimeAsync(5000)
  expect(host.querySelector('[role="timer"]')?.getAttribute('aria-label')).toBe('剩余 25 秒')
  buttonByText(host, '暂停').click()
  await vi.advanceTimersByTimeAsync(5000)
  expect(host.querySelector('[role="timer"]')?.getAttribute('aria-label')).toBe('剩余 25 秒')
  buttonByText(host, '继续计时').click()
  await vi.advanceTimersByTimeAsync(25000)
  expect(host.querySelector('[role="timer"]')?.getAttribute('aria-label')).toBe('剩余 0 秒')
  host.querySelector<HTMLButtonElement>('.option')!.click()
  await vi.advanceTimersByTimeAsync(0)
  expect(request).toHaveBeenCalledWith('/api/v1/dojo/answer', expect.objectContaining({ body: { question_id: 'one', choice: 0 } }))
  expect(host.textContent).toContain('+5 ELO')
  expect(ratingChanged).toHaveBeenCalledOnce()
})

it('恢复已答进度和连胜，历史为空时保留题目并展示个性技法', async () => {
  const { host, ratingChanged } = mountDojo([{ ...feedback, elo_delta: 0 }])
  await vi.waitFor(() => expect(host.querySelector('#dojoProgress')?.textContent).toBe('2/2'))
  expect(host.querySelector('#dojoStreak')?.textContent).toBe('1')
  host.querySelector<HTMLButtonElement>('.history-button')!.click()
  host.querySelector<HTMLButtonElement>('.playbook-button')!.click()
  await vi.waitFor(() => expect(host.textContent).toContain('本人原句'))
  await nextTick()
  expect(host.textContent).toContain('暂无历史对局')
  expect(host.textContent).toContain('我的历史原话')
  expect(host.textContent).toContain('问题诊断')
  expect(host.textContent).toContain('实战改进技法')
  expect(host.querySelector<HTMLButtonElement>('.option')?.disabled).toBe(false)
  expect(ratingChanged).not.toHaveBeenCalled()
})

it('薄弱技法追加到历史列表顶部，并支持单条删除', async () => {
  const { host } = mountDojo()
  await vi.waitFor(() => expect(host.textContent).toContain('one'))
  const playbook = host.querySelector<HTMLButtonElement>('.playbook-button')!
  playbook.click()
  await vi.waitFor(() => expect(host.querySelectorAll('.weakness-card').length).toBe(1))
  playbook.click()
  await vi.waitFor(() => expect(host.querySelectorAll('.weakness-card').length).toBe(2))
  expect(host.querySelector('.weakness-card')?.textContent).toContain('检验依据')
  host.querySelector<HTMLButtonElement>('.weakness-delete')!.click()
  await nextTick()
  expect(host.querySelectorAll('.weakness-card').length).toBe(1)
})

it('已回答的历史题恢复解析，返回后继续原有内置题进度', async () => {
  const { host, ratingChanged } = mountDojo([{ ...feedback, elo_delta: 0 }], {
    question: { ...questions[0], id: 'history', quote: '历史原句', source: 'history' },
    feedback: { ...feedback, question_id: 'history', elo_delta: 0 },
  })
  await vi.waitFor(() => expect(host.querySelector('#dojoProgress')?.textContent).toBe('2/2'))
  host.querySelector<HTMLButtonElement>('.history-button')!.click()
  await vi.waitFor(() => expect(host.textContent).toContain('历史原句'))
  expect(host.textContent).toContain('解析')
  expect(ratingChanged).not.toHaveBeenCalled()
  host.querySelector<HTMLButtonElement>('[data-return-builtin]')!.click()
  await nextTick()
  expect(host.querySelector('#dojoQuizCard .quote p')?.textContent).toBe('two')
})

it('历史出题携带排除列表，并展示来源辩题与轮次', async () => {
  const historyQuestion = {
    ...questions[0], id: 'history', quote: '历史原句', source: 'history',
    topic_title: '开放考核', round_no: 2,
  }
  const { host, request } = mountDojo([], {
    question: historyQuestion,
    feedback: { ...feedback, question_id: 'history', elo_delta: 0 },
  })
  await vi.waitFor(() => expect(host.textContent).toContain('one'))
  host.querySelector<HTMLButtonElement>('.history-button')!.click()
  await vi.waitFor(() => expect(host.textContent).toContain('来源：《开放考核》 · 第 2 轮'))

  const calls = request.mock.calls.filter(([path]) => String(path).endsWith('/history-quiz'))
  expect(calls[0]?.[1]).toMatchObject({ body: { exclude_ids: [] } })
  host.querySelector<HTMLButtonElement>('.history-button')!.click()
  await vi.waitFor(() => expect(request.mock.calls.filter(([path]) => String(path).endsWith('/history-quiz'))).toHaveLength(2))
  expect(request.mock.calls.filter(([path]) => String(path).endsWith('/history-quiz'))[1]?.[1]).toMatchObject({
    body: { exclude_ids: ['history'] },
  })
})

it('选项带 A–D 圆标，全部答完后只保留顶部一个 AI 出题入口', async () => {
  const all = questions.map((question, index) => ({ ...feedback, question_id: question.id, choice: index, correct: index, elo_delta: 0 }))
  const { host } = mountDojo(all)
  await vi.waitFor(() => expect(host.querySelector('#dojoProgress')?.textContent).toBe('2/2'))
  expect(Array.from(host.querySelectorAll('.option-badge'), badge => badge.textContent)).toEqual(['A', 'B', 'C', 'D'])
  expect(host.textContent).toContain('内置题已完成')
  const finish = buttonByText(host, '再练一轮')
  expect(host.querySelectorAll('.history-button')).toHaveLength(1)
  expect(host.querySelectorAll('.finish-actions .ai-button')).toHaveLength(0)
  finish.click()
  await nextTick()
  expect(host.querySelector('#dojoProgress')?.textContent).toBe('1/2')
  expect(host.textContent).toContain('已重新开始一轮练习')
})

it('题号圆点可任意切换，并用绿/红区分已答对与已答错', async () => {
  const answers = [
    { ...feedback, question_id: 'one', choice: 0, correct: 0, elo_delta: 5 },
    { ...feedback, question_id: 'two', choice: 1, correct: 0, elo_delta: 0 },
  ]
  const { host } = mountDojo(answers)
  await vi.waitFor(() => expect(host.querySelectorAll('.quiz-dot')).toHaveLength(2))
  const dots = [...host.querySelectorAll<HTMLButtonElement>('.quiz-dot')]
  expect(dots[0]!.classList.contains('is-correct')).toBe(true)
  expect(dots[1]!.classList.contains('is-wrong')).toBe(true)
  dots[0]!.click()
  await nextTick()
  expect(host.querySelector('#dojoQuizCard .quote p')?.textContent).toBe('one')
  expect(dots[0]!.getAttribute('aria-current')).toBe('true')
})

it('已练题库只收录已做题，可显隐答案并进入不计分重练', async () => {
  const answers = [{ ...feedback, question_id: 'one', choice: 0, correct: 0, elo_delta: 5 }]
  const { host, request } = mountDojo(answers, { notice: '' }, { ...feedback, question_id: 'one', choice: 0, correct: 0, elo_delta: 0, first_attempt: false })
  await openRecords(host)
  await vi.waitFor(() => expect(host.querySelectorAll('[data-record-id]')).toHaveLength(1))
  const record = host.querySelector('[data-record-id="one"]')!
  expect(record.textContent).toContain('上次答对')
  expect(record.querySelector('.record-answer')).toBeNull()
  buttonByText(record as HTMLElement, '显示答案与解析').click()
  await nextTick()
  expect(record.querySelector('.record-answer')?.textContent).toContain('解析')
  buttonByText(record as HTMLElement, '隐藏答案').click()
  await nextTick()
  expect(record.querySelector('.record-answer')).toBeNull()
  buttonByText(record as HTMLElement, '去重练（不计分）').click()
  await nextTick()
  expect(host.textContent).toContain('复习模式：本题仅首次作答计分')
  host.querySelector<HTMLButtonElement>('.option')!.click()
  await vi.waitFor(() => expect(host.textContent).toContain('回答正确（复习模式 · 本题仅首次作答计分）'))
  expect(request.mock.calls.some(([path]) => String(path).endsWith('/answer'))).toBe(true)
})

it('记录筛选区分错题本与已掌握', async () => {
  const answers = [
    { ...feedback, question_id: 'one', choice: 0, correct: 0, elo_delta: 5 },
    { ...feedback, question_id: 'two', choice: 1, correct: 0, elo_delta: 0 },
  ]
  const { host } = mountDojo(answers)
  await openRecords(host)
  await vi.waitFor(() => expect(host.querySelectorAll('[data-record-id]')).toHaveLength(2))
  host.querySelector<HTMLButtonElement>('[data-record-filter="wrong"]')!.click()
  await nextTick()
  expect(host.querySelectorAll('[data-record-id]')).toHaveLength(1)
  expect(host.querySelector('[data-record-id="two"]')).not.toBeNull()
  host.querySelector<HTMLButtonElement>('[data-record-filter="mastered"]')!.click()
  await nextTick()
  expect(host.querySelectorAll('[data-record-id]')).toHaveLength(1)
  expect(host.querySelector('[data-record-id="one"]')).not.toBeNull()
})

it('技法库与题库使用统一双 Tab，默认停留在核心技法库', async () => {
  const { host } = mountDojo()
  await vi.waitFor(() => expect(host.querySelector('[data-dojo-tab="techniques"]')).not.toBeNull())
  const techniquesTab = host.querySelector<HTMLButtonElement>('[data-dojo-tab="techniques"]')!
  const recordsTab = host.querySelector<HTMLButtonElement>('[data-dojo-tab="records"]')!
  expect(techniquesTab.getAttribute('aria-selected')).toBe('true')
  expect(recordsTab.getAttribute('aria-selected')).toBe('false')
  expect(host.querySelector<HTMLElement>('#dojo-panel-techniques')?.style.display).not.toBe('none')
  expect(host.querySelector<HTMLElement>('#dojo-panel-records')?.style.display).toBe('none')
  expect(host.querySelectorAll('.technique-card')).toHaveLength(4)

  recordsTab.click()
  await nextTick()
  expect(recordsTab.getAttribute('aria-selected')).toBe('true')
  expect(techniquesTab.getAttribute('aria-selected')).toBe('false')
  expect(host.querySelector<HTMLElement>('#dojo-panel-records')?.style.display).not.toBe('none')
  expect(host.querySelector<HTMLElement>('#dojo-panel-techniques')?.style.display).toBe('none')
})

it('题库每页 5 条，翻页与切换筛选时回到第 1 页', async () => {
  const many = Array.from({ length: 7 }, (_, index) => ({
    question: {
      id: `q${index + 1}`,
      quote: `练习题 ${index + 1}`,
      source: 'builtin',
      options: ['A', 'B', 'C', 'D'],
    },
    feedback: {
      ...feedback,
      question_id: `q${index + 1}`,
      choice: index === 6 ? 1 : 0,
      correct: 0,
      elo_delta: 0,
    },
  }))
  const { host } = mountDojo([], { notice: '' }, undefined, { questions: [], feedback: [], records: many })
  await openRecords(host)
  await vi.waitFor(() => expect(host.querySelectorAll('[data-record-id]')).toHaveLength(5))
  expect(host.querySelector('.record-pagination button.active')?.textContent).toBe('1')

  buttonByText(host, '下一页').click()
  await nextTick()
  expect(host.querySelectorAll('[data-record-id]')).toHaveLength(2)
  expect(host.querySelector('.record-pagination button.active')?.textContent).toBe('2')
  expect(host.textContent).toContain('第 2 / 2 页')

  host.querySelector<HTMLButtonElement>('[data-record-filter="wrong"]')!.click()
  await nextTick()
  expect(host.querySelectorAll('[data-record-id]')).toHaveLength(1)
  expect(host.querySelector('[data-record-id="q7"]')).not.toBeNull()
  expect(host.querySelector('.record-pagination')).toBeNull()

  host.querySelector<HTMLButtonElement>('[data-record-filter="all"]')!.click()
  await nextTick()
  expect(host.querySelectorAll('[data-record-id]')).toHaveLength(5)
  expect(host.querySelector('.record-pagination button.active')?.textContent).toBe('1')
})

function buttonByText(host: HTMLElement, text: string) {
  const value = [...host.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.includes(text))
  if (!value) throw new Error(`缺少按钮 ${text}`)
  return value
}
