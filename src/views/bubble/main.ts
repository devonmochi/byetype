import { getCurrentWindow } from '@tauri-apps/api/window'
import { invoke } from '@tauri-apps/api/core'

const bubble = document.getElementById('bubble')!
const currentWindow = getCurrentWindow()
let currentTaskId: number = 0

// 胶囊主题：is-light 是浅色胶囊，is-dark 是深色胶囊。Rust 在气泡显示前读一次
// 下方屏幕的亮度发过来（背景暗发 light，背景亮发 dark）；读不到时跟随系统外观，
// 系统深色模式用浅色胶囊。
type Theme = 'light' | 'dark'
const systemTheme = (): Theme =>
  window.matchMedia('(prefers-color-scheme: dark)').matches ? 'light' : 'dark'
let theme: Theme = systemTheme()

type Look = {
  shape: 'is-round' | 'is-pill'
  state: string
  label?: string
}

// 所有状态共用一个 DOM 元素，只换形状类和状态类。重建元素会重放
// bounceIn，看起来就是气泡在跳。各部分（声纹条、转圈、文字、图标）的
// 显隐由 CSS 按状态类决定，这里不逐个改 display。
const looks: Record<string, Look> = {
  preparing:    { shape: 'is-round', state: 's-preparing' },
  recording:    { shape: 'is-round', state: 's-recording' },
  transcribing: { shape: 'is-pill',  state: 's-transcribing', label: 'Thinking...' },
  extracting:   { shape: 'is-pill',  state: 's-extracting',   label: 'Thinking...' },
  optimizing:   { shape: 'is-pill',  state: 's-optimizing',   label: 'Thinking...' },
  retrying:     { shape: 'is-pill',  state: 's-retrying',     label: 'Thinking...' },
  completed:    { shape: 'is-round', state: 's-completed' },
  failed:       { shape: 'is-round', state: 's-failed' },
}

// 声纹条高度由音量驱动：Rust 每 33 毫秒发一次 RMS，这里换算成 0 到 1。
// 正常说话的 RMS 约 0.05 到 0.15，开根号后小声也能看出起伏。
const LEVEL_FULL_SCALE = 0.2

function applyLook(el: HTMLElement, look: Look) {
  el.className = `shape is-${theme} ${look.shape} ${look.state}`
  el.querySelector('.label')!.textContent = look.label ?? ''
  el.style.setProperty('--lv', '0')
}

function render(status: string) {
  const look = looks[status]
  if (!look) return

  const existing = bubble.querySelector('.shape') as HTMLElement | null
  if (existing) {
    applyLook(existing, look)
    return
  }

  // 首次创建：先在离屏节点上把类和内容设好，再挂到文档里。这样第一帧
  // 就是最终尺寸，不会从内容自然宽度过渡到 34px（那会看着像缺了半截）。
  const el = document.createElement('div')
  el.innerHTML =
    `<span class="bars"><i></i><i></i><i></i><i></i><i></i></span>` +
    `<span class="spin">${'<i></i>'.repeat(12)}</span>` +
    `<span class="label"></span><span class="cancel-btn">✕</span>` +
    `<svg class="ok" viewBox="0 0 18 18"><path d="M4 10.5l4 4 6-8"/></svg>` +
    `<svg class="no" viewBox="0 0 18 18"><path d="M5 5l8 8M13 5l-8 8"/></svg>`
  el.querySelectorAll<HTMLElement>('.spin i').forEach((spoke, i) => {
    spoke.style.setProperty('--i', String(i))
  })
  applyLook(el, look)
  el.querySelector('.cancel-btn')!.addEventListener('mousedown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    invoke('cancel_task', { taskId: currentTaskId }).catch((err) => console.error('cancel_task failed:', err))
  })
  bubble.appendChild(el)
}

// Window-scoped listeners — each bubble only receives events targeted to it
currentWindow.listen('clear-bubble', () => {
  bubble.innerHTML = ''
  currentTaskId = 0
})

currentWindow.listen<{ taskNumber: number; status: string; theme?: Theme }>('show-bubble', (event) => {
  const { taskNumber, status, theme: next } = event.payload
  currentTaskId = taskNumber
  theme = next === 'light' || next === 'dark' ? next : systemTheme()
  render(status)
})

currentWindow.listen<{ taskNumber: number; status: string }>('update-bubble', (event) => {
  const { taskNumber, status } = event.payload
  currentTaskId = taskNumber
  render(status)
})

currentWindow.listen<{ level: number }>('audio-level', (event) => {
  const shape = bubble.querySelector('.shape') as HTMLElement | null
  if (!shape) return
  const level = Math.max(0, event.payload.level ?? 0)
  const lv = Math.sqrt(Math.min(1, level / LEVEL_FULL_SCALE))
  shape.style.setProperty('--lv', lv.toFixed(3))
})
