// @vitest-environment jsdom
import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeEach, expect, it } from 'vitest'
import DojoView from './DojoView.vue'

let app: App | undefined
let host: HTMLDivElement

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
})

afterEach(() => {
  app?.unmount()
  host.remove()
})

it('展示内置逻辑题并在页面内判定答案与进度', async () => {
  app = createApp(h(DojoView))
  app.mount(host)

  expect(host.querySelector('[data-view="dojo"]')).not.toBeNull()
  expect(host.querySelector('#dojoQuizCard')).not.toBeNull()
  expect(host.querySelector('#dojoProgress')?.textContent).toBe('1/6')
  expect(host.textContent).toContain('内置题库')

  const options = [...host.querySelectorAll<HTMLButtonElement>('.option')]
  expect(options).toHaveLength(4)
  options[0]!.click()
  await nextTick()

  expect(host.textContent).toContain('回答正确！+5 本地奖励')
  expect(host.textContent).toContain('答对 1/6 · 本地奖励 +5')
  expect(host.querySelector('#dojoStreak')?.textContent).toBe('1')
  expect(options.every(option => option.disabled)).toBe(true)
  expect(host.querySelector('.answer-feedback.correct')).not.toBeNull()

  host.querySelector<HTMLButtonElement>('.primary-button')!.click()
  await nextTick()
  expect(host.querySelector('#dojoProgress')?.textContent).toBe('2/6')
})

it('未接入的历史出题和薄弱技法按钮保持禁用', () => {
  app = createApp(h(DojoView))
  app.mount(host)

  const unavailable = [...host.querySelectorAll<HTMLButtonElement>('button[disabled]')]
  expect(unavailable.find(button => button.textContent?.includes('AI 按历史对局出题'))?.textContent).toContain('待接入')
  const playbook = unavailable.find(button => button.textContent?.includes('AI 总结我的薄弱技法'))
  expect(playbook?.getAttribute('aria-describedby')).toBe('technique-api-note')
  expect(host.querySelector('#technique-api-note')?.textContent).toContain('待接入')
})
