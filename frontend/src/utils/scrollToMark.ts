const LOCATED_MARK_MS = 1500
const timers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>()

const SPECIFIC_MARK = '[data-annotation-id], mark, [data-annotation-keys], .public-highlight'

function specificMark(mark: HTMLElement | null): HTMLElement | null {
  if (!mark) return null
  if (mark.matches(SPECIFIC_MARK)) return mark
  return mark.querySelector<HTMLElement>(SPECIFIC_MARK)
}

/**
 * 在指定的内部滚动容器里把高亮句居中。
 *
 * 不调用 scrollIntoView，避免长发言把整个浏览器窗口一起带走；只改容器的 scrollTop。
 */
export function scrollMarkIntoCenter(
  container: HTMLElement | null,
  mark: HTMLElement | null,
  fallbackMessage: HTMLElement | null = null,
): boolean {
  if (!container) return false
  const target = specificMark(mark) ?? fallbackMessage
  if (!target) return false

  const containerRect = container.getBoundingClientRect()
  const markRect = target.getBoundingClientRect()
  const viewportOffset = markRect.top - containerRect.top
  const centered = container.scrollTop + viewportOffset - (container.clientHeight - markRect.height) / 2
  const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight)
  const top = Math.min(maxScroll, Math.max(0, centered))

  if (typeof container.scrollTo === 'function') {
    container.scrollTo({ top, behavior: 'smooth' })
  } else {
    container.scrollTop = top
  }

  target.setAttribute('data-located-mark', '')
  const previous = timers.get(target)
  if (previous) clearTimeout(previous)
  timers.set(target, setTimeout(() => {
    target.removeAttribute('data-located-mark')
    timers.delete(target)
  }, LOCATED_MARK_MS))
  return true
}
