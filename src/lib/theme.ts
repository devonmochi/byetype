import { emit, listen } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'
import type { ThemeMode } from '../core/types'

export const THEME_CHANGED_EVENT = 'theme-changed'

export function isMacOS(): boolean {
  return navigator.platform.toUpperCase().includes('MAC')
}

export function resolveTheme(mode: ThemeMode | undefined): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyThemeToDocument(mode: ThemeMode | undefined): 'light' | 'dark' {
  const resolved = resolveTheme(mode)
  document.documentElement.dataset.theme = resolved
  if (isMacOS()) {
    document.documentElement.classList.add('macos-vibrancy')
  }
  return resolved
}

export async function broadcastTheme(mode: ThemeMode): Promise<void> {
  try {
    await emit(THEME_CHANGED_EVENT, mode)
  } catch {
    // 非 Tauri 预览环境忽略
  }
}

/**
 * 供独立辅助窗口（预览窗、自动学习窗）使用：
 * 自动读取配置中的 theme，并监听系统外观与设置页的实时切换。
 */
export function subscribeWindowTheme(onResolved?: (resolved: 'light' | 'dark') => void): () => void {
  let mode: ThemeMode = 'system'
  let disposed = false

  const sync = () => {
    if (disposed) return
    const resolved = applyThemeToDocument(mode)
    onResolved?.(resolved)
  }

  sync()

  invoke<{ general?: { theme?: ThemeMode } }>('get_config')
    .then(cfg => {
      if (disposed) return
      mode = cfg?.general?.theme ?? 'system'
      sync()
    })
    .catch(() => {})

  const mq = window.matchMedia('(prefers-color-scheme: dark)')
  const handleMq = () => {
    if (mode === 'system') sync()
  }
  mq.addEventListener('change', handleMq)

  let unlisten: (() => void) | null = null
  listen<ThemeMode>(THEME_CHANGED_EVENT, event => {
    mode = event.payload ?? 'system'
    sync()
  })
    .then(fn => {
      if (disposed) fn()
      else unlisten = fn
    })
    .catch(() => {})

  return () => {
    disposed = true
    mq.removeEventListener('change', handleMq)
    unlisten?.()
  }
}
