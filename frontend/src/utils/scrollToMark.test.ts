// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { scrollMarkIntoCenter } from './scrollToMark'

function rect(top: number, height: number): DOMRect {
  return {
    top, height, bottom: top + height, left: 0, right: 600, width: 600, x: 0, y: top,
    toJSON: () => ({}),
  } as DOMRect
}

function scrollable(clientHeight = 400, scrollHeight = 2000) {
  const element = document.createElement('div')
  Object.defineProperty(element, 'clientHeight', { configurable: true, value: clientHeight })
  Object.defineProperty(element, 'scrollHeight', { configurable: true, value: scrollHeight })
  element.getBoundingClientRect = () => rect(0, clientHeight)
  return element
}

afterEach(() => vi.useRealTimers())

describe('scrollMarkIntoCenter', () => {
  it('计算精确句子的相对偏移，并只滚动内部容器', () => {
    vi.useFakeTimers()
    const container = scrollable()
    const article = document.createElement('article')
    const mark = document.createElement('span')
    mark.dataset.annotationId = 'a1'
    mark.getBoundingClientRect = () => rect(900, 20)
    article.append(mark)
    container.append(article)
    container.scrollTop = 100
    const scrollTo = vi.fn()
    Object.defineProperty(container, 'scrollTo', { configurable: true, value: scrollTo })
    const outerScroll = vi.fn()
    window.scrollTo = outerScroll

    expect(scrollMarkIntoCenter(container, article, article)).toBe(true)
    expect(scrollTo).toHaveBeenCalledWith({ top: 810, behavior: 'smooth' })
    expect(outerScroll).not.toHaveBeenCalled()
    expect(mark.hasAttribute('data-located-mark')).toBe(true)

    vi.advanceTimersByTime(1500)
    expect(mark.hasAttribute('data-located-mark')).toBe(false)
  })

  it('没有具体高亮时回退到整段消息，并夹紧滚动边界', () => {
    const container = scrollable(320, 1000)
    const fallback = document.createElement('article')
    fallback.getBoundingClientRect = () => rect(1800, 100)
    const scrollTo = vi.fn()
    Object.defineProperty(container, 'scrollTo', { configurable: true, value: scrollTo })

    expect(scrollMarkIntoCenter(container, null, fallback)).toBe(true)
    expect(scrollTo).toHaveBeenCalledWith({ top: 680, behavior: 'smooth' })
    expect(fallback.hasAttribute('data-located-mark')).toBe(true)
  })

  it('空容器或空目标时不制造副作用', () => {
    expect(scrollMarkIntoCenter(null, document.createElement('span'))).toBe(false)
    expect(scrollMarkIntoCenter(scrollable(), null)).toBe(false)
  })
})
