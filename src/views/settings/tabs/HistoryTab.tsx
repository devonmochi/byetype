import React, { useState, useEffect, useCallback } from 'react'
import { HistoryRecord, RetryStatusUpdate } from '../../../core/types'
import { onEvent } from '../../../lib/tauri-api'
import { invoke } from '@tauri-apps/api/core'

function formatTime(isoString: string): string {
  const date = new Date(isoString)
  const isToday = date.toDateString() === new Date().toDateString()
  const time = new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(date)
  if (isToday) return time
  const day = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit' }).format(date)
  return `${day} ${time}`
}

type StageStatus = 'success' | 'error' | 'pending' | 'processing'

interface StageInfo {
  audio: StageStatus
  transcribe: { status: StageStatus; text: string }
  optimize: { status: StageStatus; text: string }
}

function getStageInfo(record: HistoryRecord, retryStage?: string): StageInfo {
  if (retryStage) {
    if (retryStage === 'transcribing' || retryStage === 'retrying') {
      return {
        audio: 'success',
        transcribe: { status: 'processing', text: retryStage === 'retrying' ? '重试中...' : '转写中...' },
        optimize: { status: 'pending', text: '等待中' }
      }
    }
    if (retryStage === 'optimizing') {
      return {
        audio: 'success',
        transcribe: { status: 'success', text: record.transcribeText || '' },
        optimize: { status: 'processing', text: '优化中...' }
      }
    }
  }

  if (record.status === 'cancelled') {
    return {
      audio: record.audioPath ? 'success' : 'pending',
      transcribe: record.transcribeText
        ? { status: 'success', text: record.transcribeText }
        : { status: 'pending', text: '已取消' },
      optimize: { status: 'pending', text: '已取消' }
    }
  }

  const audio: StageStatus = record.audioPath ? 'success' : (record.status === 'failed' ? 'error' : 'success')

  let transcribe: StageInfo['transcribe']
  if (record.transcribeText) {
    transcribe = { status: 'success', text: record.transcribeText }
  } else if (record.status === 'failed') {
    transcribe = { status: 'error', text: record.errorMessage?.slice(0, 30) || '失败' }
  } else {
    transcribe = { status: 'pending', text: '\u2014' }
  }

  let optimize: StageInfo['optimize']
  if (record.optimizeText) {
    optimize = { status: 'success', text: record.optimizeText }
  } else if (record.transcribeText && record.status === 'failed') {
    optimize = { status: 'error', text: record.errorMessage?.slice(0, 30) || '失败' }
  } else if (!record.transcribeText && record.status === 'failed') {
    optimize = { status: 'pending', text: '\u2014' }
  } else {
    optimize = { status: 'pending', text: '\u2014' }
  }

  return { audio, transcribe, optimize }
}

function StageIndicator({ status }: { status: StageStatus }) {
  const colors: Record<StageStatus, string> = {
    success: 'var(--success-color)',
    error: 'var(--danger-color)',
    pending: 'var(--text-disabled)',
    processing: 'var(--warning-color)',
  }
  const filled = status !== 'pending'
  return (
    <span
      className="history-stage-icon"
      aria-hidden="true"
      style={{ color: colors[status] }}
    >
      {filled ? '\u25CF' : '\u25CB'}
    </span>
  )
}

function MicIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5.8" y="2" width="4.4" height="7.5" rx="2.2" />
      <path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2" />
    </svg>
  )
}

function ImageIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="3" width="12" height="10" rx="2" />
      <circle cx="5.8" cy="6.5" r="1" />
      <path d="M2.5 11.5 6 8.5l2.5 2 2-1.8 3 2.8" />
    </svg>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    }).catch(() => {
      console.error('复制失败')
    })
  }, [text])

  return (
    <button
      type="button"
      className={`history-copy-btn${copied ? ' copied' : ''}`}
      onClick={handleCopy}
      title={copied ? '已复制' : '复制'}
      aria-label={copied ? '已复制' : '复制文本'}
    >
      {copied ? (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
        </svg>
      ) : (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
          <path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
        </svg>
      )}
    </button>
  )
}

interface RecordRowProps {
  record: HistoryRecord
  retryStage?: string
  onRetry: (id: number) => void
}

function getExtractStageInfo(record: HistoryRecord, retryStage?: string): { screenshot: StageStatus; extract: { status: StageStatus; text: string } } {
  if (retryStage && (retryStage === 'retrying' || retryStage === 'extracting' || retryStage === 'transcribing')) {
    return {
      screenshot: 'success',
      extract: { status: 'processing', text: '识别中...' }
    }
  }

  const screenshot: StageStatus = record.screenshotPath ? 'success' : (record.status === 'failed' ? 'error' : 'success')

  let extract: { status: StageStatus; text: string }
  if (record.extractText) {
    extract = { status: 'success', text: record.extractText }
  } else if (record.status === 'failed') {
    extract = { status: 'error', text: record.errorMessage?.slice(0, 30) || '失败' }
  } else if (record.status === 'cancelled') {
    extract = { status: 'pending', text: '已取消' }
  } else {
    extract = { status: 'pending', text: '\u2014' }
  }

  return { screenshot, extract }
}

function RecordRow({ record, retryStage, onRetry }: RecordRowProps) {
  const isExtract = record.recordType === 'extract'
  const isRetrying = !!retryStage

  if (isExtract) {
    const info = getExtractStageInfo(record, retryStage)
    const screenshotMissing = !record.screenshotPath
    return (
      <div className="history-row">
        <div className="history-row-top">
          <span className="history-time">
            <ImageIcon />
            {formatTime(record.createdAt)}
          </span>
          <div className="history-pipeline">
            <span className="history-stage-dot"><StageIndicator status={info.screenshot} /> 截图</span>
            <span className="history-arrow">{'\u2192'}</span>
            <span className="history-stage-dot"><StageIndicator status={info.extract.status} /> 识别</span>
          </div>
          <button
            className={`history-retry-btn${(record.status === 'failed' || record.status === 'cancelled') && !isRetrying && !screenshotMissing ? ' highlight' : ''}`}
            disabled={isRetrying || screenshotMissing}
            title={screenshotMissing ? '截图文件已丢失' : isRetrying ? '重试中' : '重试'}
            onClick={() => onRetry(record.id)}
          >
            {isRetrying ? '重试中' : '重试'}
          </button>
        </div>
        <div className="history-row-bottom">
          <div className="history-text-cell">
            <span className="history-text-label">识别</span>
            <span
              className="history-text-content"
              style={info.extract.status === 'error' ? { color: 'var(--danger-color)' } : undefined}
              title={info.extract.text}
            >
              {info.extract.text}
            </span>
            {info.extract.status === 'success' && record.extractText && (
              <CopyButton text={record.extractText} />
            )}
          </div>
        </div>
      </div>
    )
  }

  const info = getStageInfo(record, retryStage)
  const audioMissing = !record.audioPath

  return (
    <div className="history-row">
      <div className="history-row-top">
        <span className="history-time">
          <MicIcon />
          {formatTime(record.createdAt)}
        </span>
        <div className="history-pipeline">
          <span className="history-stage-dot"><StageIndicator status={info.audio} /> 音频</span>
          <span className="history-arrow">{'\u2192'}</span>
          <span className="history-stage-dot"><StageIndicator status={info.transcribe.status} /> 转写</span>
          <span className="history-arrow">{'\u2192'}</span>
          <span className="history-stage-dot"><StageIndicator status={info.optimize.status} /> 优化</span>
        </div>
        <button
          className={`history-retry-btn${(record.status === 'failed' || record.status === 'cancelled') && !isRetrying && !audioMissing ? ' highlight' : ''}`}
          disabled={isRetrying || audioMissing}
          title={audioMissing ? '音频文件已丢失' : isRetrying ? '重试中' : '重试'}
          onClick={() => onRetry(record.id)}
        >
          {isRetrying ? '重试中' : '重试'}
        </button>
      </div>
      <div className="history-row-bottom">
        <div className="history-text-cell">
          <span className="history-text-label">转写</span>
          <span
            className="history-text-content"
            style={info.transcribe.status === 'error' ? { color: 'var(--danger-color)' } : info.transcribe.status === 'processing' ? { color: 'var(--warning-color)' } : undefined}
            title={info.transcribe.text}
          >
            {info.transcribe.text}
          </span>
          {info.transcribe.status === 'success' && record.transcribeText && (
            <CopyButton text={record.transcribeText} />
          )}
        </div>
        <div className="history-text-cell">
          <span className="history-text-label">优化</span>
          <span
            className="history-text-content"
            style={info.optimize.status === 'error' ? { color: 'var(--danger-color)' } : info.optimize.status === 'processing' ? { color: 'var(--warning-color)' } : undefined}
            title={info.optimize.text}
          >
            {info.optimize.text}
          </span>
          {info.optimize.status === 'success' && record.optimizeText && (
            <CopyButton text={record.optimizeText} />
          )}
        </div>
      </div>
    </div>
  )
}

export function HistoryTab() {
  const [records, setRecords] = useState<HistoryRecord[]>([])
  const [retryStatus, setRetryStatus] = useState<Map<number, string>>(new Map())

  useEffect(() => {
    invoke<HistoryRecord[]>('get_history').then(r => setRecords(r)).catch(() => {})

    let unlistenHistory: (() => void) | null = null
    let unlistenRetry: (() => void) | null = null
    let cancelled = false

    onEvent<HistoryRecord[]>('history-updated', (newRecords) => {
      setRecords(newRecords)
      setRetryStatus(prev => {
        const next = new Map(prev)
        for (const id of prev.keys()) {
          const rec = newRecords.find(r => r.id === id)
          if (rec && (rec.status === 'completed' || rec.status === 'failed' || rec.status === 'cancelled')) {
            next.delete(id)
          }
        }
        return next.size !== prev.size ? next : prev
      })
    }).then(fn => { if (cancelled) fn(); else unlistenHistory = fn })

    onEvent<RetryStatusUpdate>('retry-status', (update) => {
      setRetryStatus(prev => {
        if (update.status === 'completed' || update.status === 'failed' || update.status === 'cancelled') {
          if (!prev.has(update.recordId)) return prev
          const next = new Map(prev)
          next.delete(update.recordId)
          return next
        }
        const next = new Map(prev)
        next.set(update.recordId, update.status)
        return next
      })
    }).then(fn => { if (cancelled) fn(); else unlistenRetry = fn })

    return () => {
      cancelled = true
      unlistenHistory?.()
      unlistenRetry?.()
    }
  }, [])

  const handleRetry = useCallback(async (recordId: number) => {
    try {
      await invoke('retry_record', { recordId })
      setRetryStatus(prev => {
        const next = new Map(prev)
        next.set(recordId, 'transcribing')
        return next
      })
    } catch (e) {
      setRetryStatus(prev => {
        const next = new Map(prev)
        next.delete(recordId)
        return next
      })
      console.error('retry failed:', e)
    }
  }, [])

  return (
    <div>
      {records.length === 0 ? (
        <div className="history-empty">暂无记录</div>
      ) : (
        <div className="history-list">
          {[...records].reverse().map(record => (
            <RecordRow
              key={record.id}
              record={record}
              retryStage={retryStatus.get(record.id)}
              onRetry={handleRetry}
            />
          ))}
        </div>
      )}
    </div>
  )
}
