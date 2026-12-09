import { useState, useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { subscribeWindowTheme } from '../../lib/theme'
import '../../styles/tokens.css'
import './style.css'

const PinIcon = ({ pinned }: { pinned: boolean }) => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{ transform: pinned ? 'none' : 'rotate(45deg)', transition: 'transform 0.2s' }}
  >
    <line x1="12" y1="17" x2="12" y2="22" />
    <path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24z" />
  </svg>
)

export default function App() {
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)
  const [pinned, setPinned] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const didInit = useRef(false)

  useEffect(() => subscribeWindowTheme(), [])

  useEffect(() => {
    if (didInit.current) return
    didInit.current = true

    const win = getCurrentWindow()
    const label = win.label
    win.listen<string>('preview-text', (event) => {
      flushSync(() => setText(event.payload))
      emit(`preview-text-applied-${label}`, {})
    }).then(() => {
      emit(`preview-ready-${label}`, {})
    }).catch((err) => console.error('preview listen failed:', err))
  }, [])

  useEffect(() => {
    const handleBlur = () => {
      if (pinned) return
      invoke('update_clipboard_text', { text }).catch(() => {})
    }
    window.addEventListener('blur', handleBlur)
    return () => window.removeEventListener('blur', handleBlur)
  }, [text, pinned])

  const handleCopy = async () => {
    try {
      await invoke('update_clipboard_text', { text })
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (err) {
      console.error('update_clipboard_text failed:', err)
    }
  }

  const handlePin = async () => {
    const next = !pinned
    setPinned(next)
    await invoke('set_preview_pinned', { label: getCurrentWindow().label, pinned: next })
  }

  const handleClose = () => {
    invoke('close_preview_window', { label: getCurrentWindow().label }).catch((err) =>
      console.error('close_preview_window failed:', err)
    )
  }

  return (
    <div className="preview-shell">
      <header
        className="preview-bar"
        onMouseDown={() => getCurrentWindow().startDragging()}
      >
        <div className="preview-bar-left">
          <button
            type="button"
            className="preview-close-dot"
            onClick={handleClose}
            onMouseDown={(e) => e.stopPropagation()}
            title="关闭"
            aria-label="关闭预览窗口"
          >
            <svg width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
              <path d="M1.5 1.5l5 5M6.5 1.5l-5 5" />
            </svg>
          </button>
          <span className="preview-title">识别结果</span>
        </div>
        <button
          type="button"
          className={`preview-pin-btn${pinned ? ' pinned' : ''}`}
          onClick={handlePin}
          onMouseDown={(e) => e.stopPropagation()}
          title={pinned ? '取消固定' : '固定窗口'}
          aria-label={pinned ? '取消固定窗口' : '固定窗口'}
          aria-pressed={pinned}
        >
          <PinIcon pinned={pinned} />
        </button>
      </header>

      <div className="preview-body">
        <textarea
          ref={textareaRef}
          className="preview-textarea"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="识别结果正文"
        />
      </div>

      <footer className="preview-footer">
        <span className="preview-hint">
          {pinned ? '已固定，失焦不关闭' : '失焦自动同步剪贴板'}
        </span>
        <button
          type="button"
          className={`preview-copy-btn${copied ? ' copied' : ''}`}
          onClick={handleCopy}
        >
          {copied ? '已复制' : '复制全文'}
        </button>
      </footer>
    </div>
  )
}
