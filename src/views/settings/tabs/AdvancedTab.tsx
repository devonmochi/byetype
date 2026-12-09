import { useEffect, useState } from 'react'
import type { AppConfig, LocalApiStatus } from '../../../core/types'
import { getLocalApiStatus, onEvent } from '../../../lib/tauri-api'
import { SettingGroup } from '../components/SettingGroup'
import { SettingRow } from '../components/SettingRow'
import { Toggle } from '../components/Toggle'

interface Props {
  config: AppConfig
  onSave: (config: AppConfig) => void
}

export function AdvancedTab({ config, onSave }: Props) {
  const [localApiStatus, setLocalApiStatus] = useState<LocalApiStatus>({
    running: false,
    port: null,
    error: null,
  })
  const [curlCopied, setCurlCopied] = useState(false)

  useEffect(() => {
    let disposed = false
    let unsubscribe: (() => void) | undefined
    getLocalApiStatus()
      .then(status => { if (!disposed) setLocalApiStatus(status) })
      .catch(error => console.error('Failed to get local API status:', error))
    onEvent<LocalApiStatus>('local-api-status', status => {
      if (!disposed) setLocalApiStatus(status)
    }).then(fn => {
      if (disposed) fn()
      else unsubscribe = fn
    })
    return () => {
      disposed = true
      unsubscribe?.()
    }
  }, [])

  const updateAdvanced = (changes: Partial<AppConfig['advanced']>) => {
    onSave({ ...config, advanced: { ...config.advanced, ...changes } })
  }

  const curlCommand = `curl -fsS -X POST --data-binary @recording.m4a -H 'Content-Type: audio/mp4' 'http://127.0.0.1:${config.localApi.port}/transcribe'`

  return (
    <div>
      <SettingGroup title="本机转写接口">
        <SettingRow
          label="启用本机转写接口"
          description="允许本机程序通过HTTP提交音频，结果以纯文本返回"
        >
          <Toggle
            checked={config.localApi.enabled}
            onChange={enabled => onSave({ ...config, localApi: { ...config.localApi, enabled } })}
            label="启用本机转写接口"
          />
        </SettingRow>
        <SettingRow label="接口端口" description="仅监听127.0.0.1，不接受局域网访问">
          <input
            className="input"
            type="number"
            value={config.localApi.port}
            min={1024}
            max={65535}
            onChange={event => {
              const port = Number(event.target.value)
              if (Number.isInteger(port) && port >= 1024 && port <= 65535) {
                onSave({ ...config, localApi: { ...config.localApi, port } })
              }
            }}
            style={{ width: 100, textAlign: 'center' }}
          />
        </SettingRow>
        <SettingRow label="接口状态">
          <span style={{
            color: localApiStatus.error
              ? 'var(--danger-color)'
              : localApiStatus.running
                ? 'var(--success-color)'
                : 'var(--text-secondary)',
            fontSize: 12,
            fontWeight: 500,
            maxWidth: 360,
            display: 'inline-block',
            textAlign: 'right',
          }}>
            {localApiStatus.error
              ? localApiStatus.error
              : localApiStatus.running
                ? `运行中：127.0.0.1:${localApiStatus.port}`
                : '未开启'}
          </span>
        </SettingRow>
        <SettingRow label="curl示例" description="文件名和Content-Type按实际音频格式修改">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, maxWidth: 420 }}>
            <code style={{
              fontSize: 11,
              color: 'var(--text-secondary)',
              fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              maxWidth: 320,
            }} title={curlCommand}>{curlCommand}</code>
            <button
              type="button"
              className="file-picker-btn"
              onClick={async () => {
                await navigator.clipboard.writeText(curlCommand)
                setCurlCopied(true)
                setTimeout(() => setCurlCopied(false), 1500)
              }}
            >
              {curlCopied ? '已复制' : '复制'}
            </button>
          </div>
        </SettingRow>
      </SettingGroup>

      <SettingGroup title="网络与性能">
        <SettingRow label="转写超时时间" description="单位：秒">
          <input
            className="input"
            type="number"
            value={config.advanced.transcribeTimeout}
            onChange={e => {
              const v = Number(e.target.value)
              if (e.target.value === '' || !Number.isFinite(v) || v < 1) return
              updateAdvanced({ transcribeTimeout: v })
            }}
            min={1}
            style={{ width: 100, textAlign: 'center' }}
          />
        </SettingRow>
        <SettingRow label="文本优化超时时间" description="单位：秒">
          <input
            className="input"
            type="number"
            value={config.advanced.optimizeTimeout}
            onChange={e => {
              const v = Number(e.target.value)
              if (e.target.value === '' || !Number.isFinite(v) || v < 1) return
              updateAdvanced({ optimizeTimeout: v })
            }}
            min={1}
            style={{ width: 100, textAlign: 'center' }}
          />
        </SettingRow>
        <SettingRow label="最大重试次数">
          <input
            className="input"
            type="number"
            value={config.advanced.maxRetries}
            onChange={e => {
              const v = Number(e.target.value)
              if (e.target.value === '' || !Number.isFinite(v) || v < 0) return
              updateAdvanced({ maxRetries: v })
            }}
            min={0}
            style={{ width: 100, textAlign: 'center' }}
          />
        </SettingRow>
        <SettingRow label="最大并行任务数">
          <input
            className="input"
            type="number"
            value={config.advanced.maxParallel}
            onChange={e => {
              const v = Number(e.target.value)
              if (e.target.value === '' || !Number.isFinite(v) || v < 1) return
              updateAdvanced({ maxParallel: v })
            }}
            min={1}
            style={{ width: 100, textAlign: 'center' }}
          />
        </SettingRow>
        <SettingRow label="HTTP代理" description="用于Gemini等需要代理的服务">
          <Toggle
            checked={config.advanced.proxyEnabled}
            onChange={checked => updateAdvanced({ proxyEnabled: checked })}
            label="HTTP代理"
          />
        </SettingRow>
        {config.advanced.proxyEnabled && (
          <SettingRow label="代理地址">
            <input
              className="input input-wide"
              value={config.advanced.proxyUrl}
              onChange={e => updateAdvanced({ proxyUrl: e.target.value })}
              placeholder="http://127.0.0.1:10809"
            />
          </SettingRow>
        )}
      </SettingGroup>
    </div>
  )
}
