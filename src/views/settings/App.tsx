import { useState, useEffect, useCallback, useRef } from 'react'
import { getVersion } from '@tauri-apps/api/app'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { GeneralTab } from './tabs/GeneralTab'
import { TranscribeTab } from './tabs/TranscribeTab'
import { ModelsTab } from './tabs/ModelsTab'
import { HistoryTab } from './tabs/HistoryTab'
import { UsageTab } from './tabs/UsageTab'
import { AboutTab } from './tabs/AboutTab'
import { ExtractTab } from './tabs/ExtractTab'
import { TextOptimizeTab } from './tabs/TextOptimizeTab'
import { BackupTab } from './tabs/BackupTab'
import { AdvancedTab } from './tabs/AdvancedTab'
import type { AppConfig, UpdateState, UpdateInfo } from '../../core/types'
import { getConfig, saveConfig, onEvent, checkUpdate } from '../../lib/tauri-api'
import { applyThemeToDocument, broadcastTheme, isMacOS } from '../../lib/theme'
import './theme.css'

type TabId =
  | 'general'
  | 'models'
  | 'transcribe'
  | 'text-optimize'
  | 'extract'
  | 'history'
  | 'usage'
  | 'backup'
  | 'advanced'
  | 'about'

type TabItem =
  | { type: 'tab'; id: TabId; label: string; strengtheningOnly?: boolean }
  | { type: 'group'; label: string }

const TABS: TabItem[] = [
  { type: 'group', label: '常规' },
  { type: 'tab', id: 'general', label: '通用设置' },
  { type: 'tab', id: 'models', label: '模型管理' },
  { type: 'group', label: '识别与优化' },
  { type: 'tab', id: 'transcribe', label: '语音识别' },
  { type: 'tab', id: 'text-optimize', label: '文本优化', strengtheningOnly: true },
  { type: 'tab', id: 'extract', label: '图像识别' },
  { type: 'group', label: '记录与系统' },
  { type: 'tab', id: 'history', label: '历史记录' },
  { type: 'tab', id: 'usage', label: '用量统计' },
  { type: 'tab', id: 'backup', label: '备份与恢复' },
  { type: 'tab', id: 'advanced', label: '高级' },
  { type: 'tab', id: 'about', label: '关于' },
]

const VALID_TABS = new Set<string>(
  TABS.filter((item): item is Extract<TabItem, { type: 'tab' }> => item.type === 'tab').map(t => t.id)
)

const LAST_TAB_KEY = 'byetype.settings.lastTab'

function normalizeTabId(raw: string | null | undefined): TabId {
  if (!raw) return 'general'
  if (raw === 'voice-prompts') return 'transcribe'
  if (raw === 'extract-prompts') return 'extract'
  return VALID_TABS.has(raw) ? (raw as TabId) : 'general'
}

function SidebarIcon({ id }: { id: TabId }) {
  const props = {
    width: 15,
    height: 15,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.4,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }
  switch (id) {
    case 'general':
      return <svg {...props}><circle cx="8" cy="8" r="2.2" /><path d="M8 2v1.6M8 12.4V14M2 8h1.6M12.4 8H14M3.8 3.8l1.1 1.1M11.1 11.1l1.1 1.1M12.2 3.8l-1.1 1.1M4.9 11.1l-1.1 1.1" /></svg>
    case 'models':
      return <svg {...props}><rect x="2.5" y="3" width="11" height="4" rx="1.2" /><rect x="2.5" y="9" width="11" height="4" rx="1.2" /><circle cx="5" cy="5" r="0.6" fill="currentColor" /><circle cx="5" cy="11" r="0.6" fill="currentColor" /></svg>
    case 'transcribe':
      return <svg {...props}><rect x="5.8" y="2" width="4.4" height="7.5" rx="2.2" /><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2" /></svg>
    case 'text-optimize':
      return <svg {...props}><path d="M3 4.5h10M3 8h7M3 11.5h5" /><path d="M11.5 9.5 13.5 11.5 10.5 14.5H8.5v-2z" /></svg>
    case 'extract':
      return <svg {...props}><rect x="2" y="3" width="12" height="10" rx="2" /><circle cx="5.8" cy="6.5" r="1" /><path d="M2.5 11.5 6 8.5l2.5 2 2-1.8 3 2.8" /></svg>
    case 'history':
      return <svg {...props}><circle cx="8" cy="8" r="5.8" /><path d="M8 4.8V8l2.2 1.5" /></svg>
    case 'usage':
      return <svg {...props}><path d="M3 12.5V8M6.5 12.5V5M10 12.5V6.5M13.5 12.5V3.5" /></svg>
    case 'backup':
      return <svg {...props}><path d="M4.5 11.5h7a2.5 2.5 0 0 0 .3-5 3.5 3.5 0 0 0-6.8-.8A2.2 2.2 0 0 0 4.5 11.5Z" /><path d="M8 7.5v3.5M6.5 9.5 8 11l1.5-1.5" /></svg>
    case 'advanced':
      return <svg {...props}><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" /><circle cx="5.5" cy="4.5" r="1.4" fill="var(--bg-primary)" /><circle cx="10.5" cy="8" r="1.4" fill="var(--bg-primary)" /><circle cx="6.5" cy="11.5" r="1.4" fill="var(--bg-primary)" /></svg>
    case 'about':
      return <svg {...props}><circle cx="8" cy="8" r="5.8" /><path d="M8 7.4v3.2M8 5.2h.01" /></svg>
  }
}

const INITIAL_UPDATE_STATE: UpdateState = {
  phase: 'idle',
  info: null,
  progress: 0,
  error: null,
  dismissed: false,
  checkedOnce: false,
}

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    try {
      return normalizeTabId(localStorage.getItem(LAST_TAB_KEY))
    } catch {
      return 'general'
    }
  })
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [saved, setSaved] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [updateState, setUpdateState] = useState<UpdateState>(INITIAL_UPDATE_STATE)
  const [appVersion, setAppVersion] = useState('')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleUpdateState = useCallback((partial: Partial<UpdateState>) => {
    setUpdateState(prev => ({ ...prev, ...partial }))
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(LAST_TAB_KEY, activeTab)
    } catch { /* ignore */ }
    const current = TABS.find(item => item.type === 'tab' && item.id === activeTab)
    const label = current && current.type === 'tab' ? current.label : '通用设置'
    getCurrentWindow().setTitle(label).catch(() => {})
  }, [activeTab])

  useEffect(() => {
    let cancelled = false
    getConfig().then((c) => { if (!cancelled) setConfig(c) })
    getVersion().then((v) => { if (!cancelled) setAppVersion(v) })

    let unsubUpdateAvailable: (() => void) | null = null
    onEvent<UpdateInfo>('update-available', (payload) => {
      if (cancelled) return
      setUpdateState(prev => ({
        ...prev,
        phase: 'available',
        info: payload,
        dismissed: false,
      }))
    }).then(unsub => { if (cancelled) unsub(); else unsubUpdateAvailable = unsub })

    let unsubProgress: (() => void) | null = null
    onEvent<{ percent: number }>('update-progress', (payload) => {
      if (cancelled) return
      setUpdateState(prev => ({ ...prev, progress: payload.percent }))
    }).then(unsub => { if (cancelled) unsub(); else unsubProgress = unsub })

    let unsubComplete: (() => void) | null = null
    onEvent<Record<string, never>>('update-complete', () => {
      if (cancelled) return
      setUpdateState(prev => ({ ...prev, phase: 'downloaded' }))
    }).then(unsub => { if (cancelled) unsub(); else unsubComplete = unsub })

    let unsubError: (() => void) | null = null
    onEvent<{ message: string }>('update-error', (payload) => {
      if (cancelled) return
      setUpdateState(prev => ({ ...prev, phase: 'error', error: payload.message }))
    }).then(unsub => { if (cancelled) unsub(); else unsubError = unsub })

    let unsubNavigate: (() => void) | null = null
    onEvent<{ tab: string }>('navigate-to-tab', (payload) => {
      if (cancelled) return
      const nextTab = normalizeTabId(payload.tab)
      setActiveTab(nextTab)
      if (nextTab === 'about') {
        setUpdateState(prev => {
          if (prev.phase === 'idle') {
            checkUpdate().then(result => {
              if (cancelled) return
              if (result) {
                setUpdateState(p => ({ ...p, phase: 'available', info: result, dismissed: false, checkedOnce: true }))
              } else {
                setUpdateState(p => ({ ...p, phase: 'idle', info: null, checkedOnce: true }))
              }
            }).catch(() => { if (cancelled) return; setUpdateState(p => ({ ...p, phase: 'idle', info: null, checkedOnce: true })) })
            return { ...prev, phase: 'checking' }
          }
          return prev
        })
      }
    }).then(unsub => { if (cancelled) unsub(); else unsubNavigate = unsub })

    return () => {
      cancelled = true
      unsubUpdateAvailable?.()
      unsubProgress?.()
      unsubComplete?.()
      unsubError?.()
      unsubNavigate?.()
    }
  }, [])

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [])

  useEffect(() => {
    const theme = config?.general.theme
    if (!theme) return

    applyThemeToDocument(theme)
    broadcastTheme(theme)

    if (theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = () => applyThemeToDocument('system')
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [config?.general.theme])

  useEffect(() => {
    if (config && config.general.textStrengtheningEnabled === false && activeTab === 'text-optimize') {
      setActiveTab('general')
    }
  }, [config, activeTab])

  const handleSave = useCallback((newConfig: AppConfig) => {
    setConfig(newConfig)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(async () => {
      try {
        await saveConfig(newConfig)
        setSaved(true)
        setTimeout(() => setSaved(false), 1500)
      } catch (e: unknown) {
        const msg = typeof e === 'string' ? e : (e instanceof Error ? e.message : '保存失败')
        setErrorMsg(msg)
        getConfig().then(setConfig).catch(() => {})
        setTimeout(() => setErrorMsg(''), 4000)
      }
    }, 300)
  }, [])

  const showDot = updateState.phase === 'available' && !updateState.dismissed

  if (!config) return <div className="settings-loading">正在加载…</div>

  const strengtheningEnabled = config.general.textStrengtheningEnabled !== false
  const visibleTabs = TABS.filter(item =>
    item.type !== 'tab' || !item.strengtheningOnly || strengtheningEnabled
  )
  const currentTabItem = TABS.find(item => item.type === 'tab' && item.id === activeTab)
  const currentTitle = currentTabItem && currentTabItem.type === 'tab' ? currentTabItem.label : '通用设置'
  const macOS = isMacOS()

  return (
    <div className={`settings-shell${macOS ? ' is-macos' : ''}`}>
      <aside className="sidebar" aria-label="设置导航">
        {macOS && <div className="sidebar-drag-top" data-tauri-drag-region />}
        <nav className="sidebar-nav">
          {visibleTabs.map((item, i) => {
            if (item.type === 'group') {
              return <div key={`group-${i}`} className="sidebar-group">{item.label}</div>
            }
            return (
              <button
                key={item.id}
                type="button"
                className={`sidebar-item${activeTab === item.id ? ' active' : ''}`}
                aria-current={activeTab === item.id ? 'page' : undefined}
                onClick={() => setActiveTab(item.id)}
              >
                <SidebarIcon id={item.id} />
                <span>{item.label}</span>
                {item.id === 'about' && showDot && <span className="sidebar-dot" aria-label="有可用更新" />}
              </button>
            )
          })}
        </nav>
      </aside>

      <div className="settings-content-col">
        <header className="settings-toolbar" data-tauri-drag-region={macOS ? '' : undefined}>
          <h1 className="settings-toolbar-title">{currentTitle}</h1>
          <div className="settings-toolbar-status" role="status" aria-live="polite">
            {errorMsg ? (
              <span className="saved-toast error visible">✗ {errorMsg}</span>
            ) : (
              <span className={`saved-toast${saved ? ' visible' : ''}`}>✓ 已保存</span>
            )}
          </div>
        </header>

        <main className="settings-main">
          {activeTab === 'history' && <HistoryTab />}
          {activeTab === 'usage' && <UsageTab />}
          {activeTab === 'general' && <GeneralTab config={config} onSave={handleSave} />}
          {activeTab === 'transcribe' && <TranscribeTab config={config} onSave={handleSave} />}
          {activeTab === 'models' && <ModelsTab config={config} onSave={handleSave} />}
          {activeTab === 'extract' && <ExtractTab config={config} onSave={handleSave} />}
          {activeTab === 'text-optimize' && strengtheningEnabled && (
            <TextOptimizeTab config={config} onSave={handleSave} />
          )}
          {activeTab === 'backup' && <BackupTab config={config} onSave={handleSave} />}
          {activeTab === 'advanced' && <AdvancedTab config={config} onSave={handleSave} />}
          {activeTab === 'about' && (
            <AboutTab
              updateState={updateState}
              onUpdateState={handleUpdateState}
              appVersion={appVersion}
            />
          )}
        </main>
      </div>
    </div>
  )
}
