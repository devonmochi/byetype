import React, { useEffect, useRef, useState } from 'react'
import type { AppConfig, AudioDevice, ThemeMode } from '../../../core/types'
import {
  getLaunchAtLogin,
  setLaunchAtLogin,
  listInputDevices,
} from '../../../lib/tauri-api'
import { SettingGroup } from '../components/SettingGroup'
import { SettingRow } from '../components/SettingRow'
import { Toggle } from '../components/Toggle'

const VOICE_PLAIN_LABEL = '语音输入'
const VOICE_LABEL_1 = '语音输入1'
const VOICE_LABEL_2 = '语音输入2'
const IMAGE_LABEL_1 = '图片识别1'
const IMAGE_LABEL_2 = '图片识别2'

const IS_MACOS = navigator.platform.toUpperCase().includes('MAC')

function formatShortcutDisplay(combo: string): string {
  if (!IS_MACOS) return combo === 'AltRight' ? '右Alt' : combo
  return combo
    .replace(/Command/g, '\u2318')
    .replace(/Shift/g, '\u21E7')
    .replace(/Alt/g, '\u2325')
    .replace(/\+/g, ' ')
}

interface ShortcutInputProps {
  label: string
  value: string
  recording: boolean
  onRecordingChange: (recording: boolean) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void
  onKeyUp: (e: React.KeyboardEvent<HTMLInputElement>) => void
}

function ShortcutInput({ label, value, recording, onRecordingChange, onKeyDown, onKeyUp }: ShortcutInputProps) {
  return (
    <input
      className={`kbd${recording ? ' recording' : ''}`}
      value={formatShortcutDisplay(value)}
      onKeyDown={recording ? onKeyDown : undefined}
      onKeyUp={recording ? onKeyUp : undefined}
      onFocus={() => onRecordingChange(true)}
      onBlur={() => onRecordingChange(false)}
      readOnly
      placeholder="未设置"
      aria-label={`修改${label}快捷键`}
      style={{ width: 112, textAlign: 'center', cursor: 'pointer' }}
    />
  )
}

interface TemplateSelectProps {
  value: string
  templates: { id: string; name: string }[]
  onChange: (templateId: string) => void
  allowNone?: boolean
}

function TemplateSelect({ value, templates, onChange, allowNone = false }: TemplateSelectProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span style={{ fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>输出风格</span>
      <select
        className="select"
        value={value}
        onChange={e => onChange(e.target.value)}
        style={{ minWidth: 100 }}
        aria-label="输出风格"
      >
        {allowNone && <option value="">无</option>}
        {templates.map(t => (
          <option key={t.id} value={t.id}>{t.name}</option>
        ))}
      </select>
    </div>
  )
}

interface Props {
  config: AppConfig
  onSave: (config: AppConfig) => void
}

export function GeneralTab({ config, onSave }: Props) {
  const [recording, setRecording] = useState(false)
  const [recording2, setRecording2] = useState(false)
  const [recordingExtract, setRecordingExtract] = useState(false)
  const [recordingExtract2, setRecordingExtract2] = useState(false)
  const [devices, setDevices] = useState<AudioDevice[]>([])
  const [conflictMsg, setConflictMsg] = useState('')

  useEffect(() => {
    listInputDevices()
      .then(setDevices)
      .catch(e => console.error('Failed to list input devices:', e))
  }, [])

  const refreshDevices = async () => {
    try {
      const deviceList = await listInputDevices()
      setDevices(deviceList)
      const currentMic = config.general.microphone
      if (currentMic !== 'system-default' && !deviceList.some(d => d.name === currentMic)) {
        update({ microphone: 'system-default' })
      }
    } catch (e) {
      console.error('Failed to refresh devices:', e)
    }
  }

  useEffect(() => {
    getLaunchAtLogin().then(enabled => {
      if (enabled !== config.general.launchAtLogin) {
        onSave({ ...config, general: { ...config.general, launchAtLogin: enabled } })
      }
    }).catch(e => console.error('Failed to get launch at login:', e))
  }, [])

  const update = (changes: Partial<AppConfig['general']>) => {
    onSave({ ...config, general: { ...config.general, ...changes } })
  }

  const strengtheningEnabled = config.general.textStrengtheningEnabled !== false
  const voiceTemplates = config.voiceTemplates.templates ?? []

  const secondVoiceConflict = (): { key: string; label: string }[] =>
    strengtheningEnabled && config.general.shortcut2
      ? [{ key: config.general.shortcut2, label: VOICE_LABEL_2 }]
      : []

  const rightAltField = useRef<string | null>(null)

  function createKeyHandler(
    field: string,
    setRec: (v: boolean) => void,
    onCapture: (combo: string) => void,
    others: { key: string; label: string }[],
  ) {
    const commit = (combo: string, input: HTMLInputElement) => {
      const conflict = combo && others.find(o => o.key === combo)
      if (conflict) {
        setConflictMsg(`与${conflict.label}冲突`)
        setTimeout(() => setConflictMsg(''), 3000)
        setRec(false)
        input.blur()
        return
      }

      onCapture(combo)
      setRec(false)
      input.blur()
    }

    const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      e.preventDefault()
      if (e.key === 'Escape') {
        rightAltField.current = null
        setRec(false)
        e.currentTarget.blur()
        return
      }
      if (e.key === 'Tab') return
      if (e.key === 'Backspace') {
        rightAltField.current = null
        commit('', e.currentTarget)
        return
      }
      if (!IS_MACOS && e.code === 'AltRight') {
        rightAltField.current = field
        return
      }
      if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(e.key)) return

      rightAltField.current = null
      const key = e.key === ' ' ? 'Space' : e.key
      const parts: string[] = []
      if (e.ctrlKey) parts.push('Ctrl')
      if (e.altKey) parts.push('Alt')
      if (e.shiftKey) parts.push('Shift')
      if (e.metaKey) parts.push(IS_MACOS ? 'Command' : 'Win')
      parts.push(key)
      commit(parts.join('+'), e.currentTarget)
    }

    const onKeyUp = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (IS_MACOS || e.code !== 'AltRight' || rightAltField.current !== field) return
      e.preventDefault()
      rightAltField.current = null
      commit('AltRight', e.currentTarget)
    }

    return { onKeyDown, onKeyUp }
  }

  const { onKeyDown: handleKeyDown, onKeyUp: handleKeyUp } = createKeyHandler(
    'shortcut',
    setRecording,
    (combo) => update({ shortcut: combo }),
    [
      ...secondVoiceConflict(),
      { key: config.general.extractShortcut, label: IMAGE_LABEL_1 },
      { key: config.general.extractShortcut2, label: IMAGE_LABEL_2 },
    ],
  )

  const { onKeyDown: handleKeyDown2, onKeyUp: handleKeyUp2 } = createKeyHandler(
    'shortcut2',
    setRecording2,
    (combo) => update({ shortcut2: combo }),
    [
      { key: config.general.shortcut, label: VOICE_LABEL_1 },
      { key: config.general.extractShortcut, label: IMAGE_LABEL_1 },
      { key: config.general.extractShortcut2, label: IMAGE_LABEL_2 },
    ],
  )

  const { onKeyDown: handleExtractKeyDown, onKeyUp: handleExtractKeyUp } = createKeyHandler(
    'extractShortcut',
    setRecordingExtract,
    (combo) => update({ extractShortcut: combo }),
    [
      { key: config.general.shortcut, label: VOICE_LABEL_1 },
      ...secondVoiceConflict(),
      { key: config.general.extractShortcut2, label: IMAGE_LABEL_2 },
    ],
  )

  const { onKeyDown: handleExtractKeyDown2, onKeyUp: handleExtractKeyUp2 } = createKeyHandler(
    'extractShortcut2',
    setRecordingExtract2,
    (combo) => update({ extractShortcut2: combo }),
    [
      { key: config.general.shortcut, label: VOICE_LABEL_1 },
      ...secondVoiceConflict(),
      { key: config.general.extractShortcut, label: IMAGE_LABEL_1 },
    ],
  )

  const setStrengthening = (enabled: boolean) => {
    update({ textStrengtheningEnabled: enabled })
  }

  const themes: { value: ThemeMode; label: string; cls: string }[] = [
    { value: 'light', label: '浅色', cls: 'appearance-mini-light' },
    { value: 'dark', label: '深色', cls: 'appearance-mini-dark' },
    { value: 'system', label: '自动', cls: 'appearance-mini-auto' },
  ]

  return (
    <div>
      <SettingGroup title="外观">
        <div className="appearance-row">
          <div className="setting-row-main">
            <div className="setting-row-label">界面外观</div>
            <div className="setting-row-description">同步应用于设置、预览与自动学习窗口</div>
          </div>
          <div className="appearance-options" role="radiogroup" aria-label="界面外观">
            {themes.map(t => (
              <button
                key={t.value}
                type="button"
                role="radio"
                aria-checked={config.general.theme === t.value}
                className={`appearance-option${config.general.theme === t.value ? ' active' : ''}`}
                onClick={() => update({ theme: t.value })}
              >
                <div className={`appearance-preview ${t.cls}`}>
                  <div className="appearance-dots"><i /><i /><i /></div>
                  <div className="appearance-bar accent" />
                  <div className="appearance-bar" />
                </div>
                <div className="appearance-label">{t.label}</div>
              </button>
            ))}
          </div>
        </div>
      </SettingGroup>

      <SettingGroup title="语音输入">
        {!strengtheningEnabled && (
          <SettingRow label={VOICE_PLAIN_LABEL}>
            <ShortcutInput
              label={VOICE_PLAIN_LABEL}
              value={config.general.shortcut}
              recording={recording}
              onRecordingChange={setRecording}
              onKeyDown={handleKeyDown}
              onKeyUp={handleKeyUp}
            />
          </SettingRow>
        )}
        <SettingRow
          label="文本优化"
          description="识别文本按规则整理为最终文本"
        >
          <Toggle
            checked={strengtheningEnabled}
            onChange={setStrengthening}
            label="文本优化"
          />
        </SettingRow>
        {strengtheningEnabled && (
          <div className="strengthened-voice-inputs">
            <SettingRow label={VOICE_LABEL_1}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <TemplateSelect
                  value={config.general.shortcutTemplate}
                  templates={voiceTemplates}
                  onChange={templateId => update({ shortcutTemplate: templateId })}
                  allowNone
                />
                <ShortcutInput
                  label={VOICE_LABEL_1}
                  value={config.general.shortcut}
                  recording={recording}
                  onRecordingChange={setRecording}
                  onKeyDown={handleKeyDown}
                  onKeyUp={handleKeyUp}
                />
              </div>
            </SettingRow>
            <SettingRow label={VOICE_LABEL_2}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <TemplateSelect
                  value={config.general.shortcut2Template}
                  templates={voiceTemplates}
                  onChange={templateId => update({ shortcut2Template: templateId })}
                  allowNone
                />
                <ShortcutInput
                  label={VOICE_LABEL_2}
                  value={config.general.shortcut2}
                  recording={recording2}
                  onRecordingChange={setRecording2}
                  onKeyDown={handleKeyDown2}
                  onKeyUp={handleKeyUp2}
                />
              </div>
            </SettingRow>
          </div>
        )}
        <SettingRow label="按住说话模式" description="按住快捷键期间录音，松开立即识别">
          <Toggle
            checked={!!config.general.pttMode}
            onChange={checked => update({ pttMode: checked })}
            label="按住说话模式"
          />
        </SettingRow>
        <SettingRow
          label="覆盖剪贴板"
          description="开启后识别结果写入剪贴板；关闭后识别完成自动还原原剪贴板"
        >
          <Toggle
            checked={config.general.overwriteClipboard !== false}
            onChange={checked => update({ overwriteClipboard: checked })}
            label="覆盖剪贴板"
          />
        </SettingRow>
      </SettingGroup>

      <SettingGroup title="图像识别">
        <SettingRow label={IMAGE_LABEL_1}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <TemplateSelect
              value={config.general.extractShortcutTemplate}
              templates={config.extract.templates}
              onChange={templateId => update({ extractShortcutTemplate: templateId })}
            />
            <ShortcutInput
              label={IMAGE_LABEL_1}
              value={config.general.extractShortcut}
              recording={recordingExtract}
              onRecordingChange={setRecordingExtract}
              onKeyDown={handleExtractKeyDown}
              onKeyUp={handleExtractKeyUp}
            />
          </div>
        </SettingRow>
        <SettingRow label={IMAGE_LABEL_2}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <TemplateSelect
              value={config.general.extractShortcut2Template}
              templates={config.extract.templates}
              onChange={templateId => update({ extractShortcut2Template: templateId })}
            />
            <ShortcutInput
              label={IMAGE_LABEL_2}
              value={config.general.extractShortcut2}
              recording={recordingExtract2}
              onRecordingChange={setRecordingExtract2}
              onKeyDown={handleExtractKeyDown2}
              onKeyUp={handleExtractKeyUp2}
            />
          </div>
        </SettingRow>
      </SettingGroup>

      {conflictMsg && (
        <div role="alert" style={{ color: 'var(--danger-color)', fontSize: 12, padding: '0 4px 12px', fontWeight: 500 }}>
          {conflictMsg}
        </div>
      )}

      <SettingGroup title="麦克风与常规">
        <SettingRow label="输入麦克风" description="选择用于语音输入的麦克风设备">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <select
              className="select"
              value={config.general.microphone}
              onChange={e => update({ microphone: e.target.value })}
              style={{ maxWidth: 200 }}
              aria-label="输入麦克风"
            >
              {devices.map(d => (
                <option key={d.name} value={d.name}>
                  {d.name === 'system-default'
                    ? '系统默认'
                    : `${d.name}${d.isDefault ? ' (默认)' : ''}`}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="file-picker-btn"
              onClick={refreshDevices}
              title="刷新设备列表"
            >
              刷新
            </button>
          </div>
        </SettingRow>
        <SettingRow label="最大录音时长" description="超时自动停止并处理，单位为秒">
          <input
            type="number"
            className="input"
            value={config.general.maxRecordingSeconds}
            min={10}
            max={600}
            step={10}
            onChange={e => {
              const v = parseInt(e.target.value, 10)
              if (!isNaN(v) && v >= 10 && v <= 600) update({ maxRecordingSeconds: v })
            }}
            style={{ width: 80, textAlign: 'center' }}
          />
        </SettingRow>
        <SettingRow label="开机自启" description="登录后自动启动ByeType">
          <Toggle
            checked={config.general.launchAtLogin}
            onChange={async checked => {
              try {
                await setLaunchAtLogin(checked)
                update({ launchAtLogin: checked })
              } catch (e) {
                console.error('Failed to set launch at login:', e)
              }
            }}
            label="开机自启"
          />
        </SettingRow>
      </SettingGroup>
    </div>
  )
}
