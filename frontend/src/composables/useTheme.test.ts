// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createThemeController, THEME_STORAGE_KEY } from './useTheme'

function media(matches: boolean) {
  const listeners: Array<(event: { matches: boolean }) => void> = []
  return {
    matches,
    addEventListener: (_type: 'change', listener: (event: { matches: boolean }) => void) => listeners.push(listener),
    removeEventListener: vi.fn(),
    emit(next: boolean) {
      for (const listener of listeners) listener({ matches: next })
    },
  }
}

describe('theme controller', () => {
  it('默认跟随系统，并随 prefers-color-scheme 切换 data-theme', () => {
    const query = media(true)
    const root = document.createElement('html')
    const body = document.createElement('body')
    const controller = createThemeController({
      storage: { getItem: () => null, setItem: vi.fn() },
      matchMedia: () => query,
      root,
      body,
    })
    expect(controller.mode.value).toBe('system')
    expect(root.dataset.theme).toBe('dark')
    expect(body.getAttribute('arco-theme')).toBe('dark')
    query.emit(false)
    expect(root.dataset.theme).toBe('light')
    expect(body.hasAttribute('arco-theme')).toBe(false)
    controller.dispose()
  })

  it('显式选择会持久化并停止让系统主题覆盖', () => {
    const query = media(true)
    const root = document.createElement('html')
    const body = document.createElement('body')
    const setItem = vi.fn()
    const controller = createThemeController({
      storage: { getItem: () => null, setItem },
      matchMedia: () => query,
      root,
      body,
    })
    controller.setMode('light')
    expect(setItem).toHaveBeenCalledWith(THEME_STORAGE_KEY, 'light')
    expect(root.dataset.theme).toBe('light')
    query.emit(true)
    expect(root.dataset.theme).toBe('light')
    controller.dispose()
  })

  it('读取非法或缺失的存储值时回退到 system', () => {
    const controller = createThemeController({
      storage: { getItem: () => 'sepia', setItem: vi.fn() },
      matchMedia: () => null,
      root: document.createElement('html'),
      body: document.createElement('body'),
    })
    expect(controller.mode.value).toBe('system')
    controller.dispose()
  })
})
