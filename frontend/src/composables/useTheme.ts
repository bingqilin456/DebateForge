import { computed, ref } from 'vue'

export type ThemeMode = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'siyige.theme'
export const THEME_QUERY = '(prefers-color-scheme: dark)'

interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

interface MediaQueryLike {
  matches: boolean
  addEventListener?: (type: 'change', listener: (event: { matches: boolean }) => void) => void
  removeEventListener?: (type: 'change', listener: (event: { matches: boolean }) => void) => void
  addListener?: (listener: (event: { matches: boolean }) => void) => void
  removeListener?: (listener: (event: { matches: boolean }) => void) => void
}

export interface ThemeEnvironment {
  storage?: StorageLike | null
  matchMedia?: ((query: string) => MediaQueryLike | null) | null
  root?: HTMLElement | null
  body?: HTMLElement | null
  meta?: HTMLMetaElement | null
}

function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark'
}

function browserEnvironment(): ThemeEnvironment {
  if (typeof window === 'undefined') return {}
  const storage = (() => {
    try { return window.localStorage } catch { return null }
  })()
  return {
    storage,
    matchMedia: typeof window.matchMedia === 'function' ? query => window.matchMedia(query) : null,
    root: document.documentElement,
    body: document.body,
    meta: document.querySelector<HTMLMetaElement>('meta[name="theme-color"]'),
  }
}

export function createThemeController(environment: ThemeEnvironment = browserEnvironment()) {
  const mode = ref<ThemeMode>('system')
  const systemTheme = ref<ResolvedTheme>('light')
  const resolved = computed<ResolvedTheme>(() => mode.value === 'system' ? systemTheme.value : mode.value)
  const media = environment.matchMedia?.(THEME_QUERY) ?? null
  let disposed = false

  function readStoredMode(): ThemeMode {
    try {
      const value = environment.storage?.getItem(THEME_STORAGE_KEY)
      return isThemeMode(value) ? value : 'system'
    } catch {
      return 'system'
    }
  }

  function apply() {
    if (disposed) return
    const theme = resolved.value
    const root = environment.root
    if (root) {
      root.dataset.theme = theme
      root.style.colorScheme = theme
    }
    if (environment.body) {
      if (theme === 'dark') environment.body.setAttribute('arco-theme', 'dark')
      else environment.body.removeAttribute('arco-theme')
    }
    if (environment.meta) environment.meta.content = theme === 'dark' ? '#121110' : '#F7F6F2'
  }

  function persist(next: ThemeMode) {
    try { environment.storage?.setItem(THEME_STORAGE_KEY, next) } catch { /* 私密模式或存储被禁用时仍应用当前选择。 */ }
  }

  function setMode(next: ThemeMode) {
    if (!isThemeMode(next)) return
    mode.value = next
    persist(next)
    apply()
  }

  function onSystemChange(event: { matches: boolean }) {
    systemTheme.value = event.matches ? 'dark' : 'light'
    if (mode.value === 'system') apply()
  }

  systemTheme.value = media?.matches ? 'dark' : 'light'
  mode.value = readStoredMode()
  if (media?.addEventListener) media.addEventListener('change', onSystemChange)
  else media?.addListener?.(onSystemChange)
  apply()

  return {
    mode,
    resolved,
    setMode,
    dispose() {
      if (disposed) return
      disposed = true
      if (media?.removeEventListener) media.removeEventListener('change', onSystemChange)
      else media?.removeListener?.(onSystemChange)
    },
  }
}

let controller: ReturnType<typeof createThemeController> | undefined

export function useTheme() {
  controller ??= createThemeController()
  return controller
}

