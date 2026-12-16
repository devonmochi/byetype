import { useState } from 'react'
import type { AppConfig, ThinkingConfig } from '../../../core/types'
import { getAudioModels, findModel, supportsMinimalThinking } from '../../../core/models'
import { SettingGroup } from '../components/SettingGroup'
import { SettingRow } from '../components/SettingRow'
import { Toggle } from '../components/Toggle'
import { PromptEditor, type PromptFileEntry } from '../components/PromptEditor'
import { VoiceLearningSection } from './VoiceLearningTab'

const TRANSCRIBE_PROMPT_FILES: PromptFileEntry[] = [
  { key: 'rules', label: '识别规则', configPath: 'transcribe.prompts.rules', builtinFilename: 'rules.md' },
  { key: 'vocabulary', label: '专有词汇', configPath: 'transcribe.prompts.vocabulary', builtinFilename: 'vocabulary.md' },
]

const LEARNING_KEY = 'learning'

interface Props {
  config: AppConfig
  onSave: (config: AppConfig) => void
}

export function TranscribeTab({ config, onSave }: Props) {
  const { transcribe } = config
  const [activeKey, setActiveKey] = useState('rules')

  const audioModels = getAudioModels(config)
  const transcribeModel = findModel(config, transcribe.modelId)
  const isOpenRouter = (m: ReturnType<typeof findModel>) =>
    m?.protocol === 'openai-compat' && (m?.baseUrl?.includes('openrouter.ai') ?? false)
  const isTranscribeGemini = transcribeModel?.protocol === 'gemini' || isOpenRouter(transcribeModel)
  const isTranscribeQwen = transcribeModel?.protocol === 'qwen-omni'
  const transcribeSupportsMinimal = supportsMinimalThinking(transcribeModel?.model)

  const updateTranscribe = (changes: Partial<AppConfig['transcribe']>) => {
    onSave({ ...config, transcribe: { ...transcribe, ...changes } })
  }

  const updateTranscribeThinking = (changes: Partial<ThinkingConfig>) => {
    updateTranscribe({ thinking: { ...transcribe.thinking, ...changes } })
  }

  const builtinAudio = audioModels.filter(m => m.builtin)
  const customAudio = audioModels.filter(m => !m.builtin)
  const activePrompt = TRANSCRIBE_PROMPT_FILES.find(f => f.key === activeKey)

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <SettingGroup title="语音识别模型">
        <SettingRow label="语音识别模型">
          <select
            className="select"
            value={transcribe.modelId}
            onChange={e => updateTranscribe({ modelId: e.target.value })}
            style={{ width: 260 }}
            aria-label="语音识别模型"
          >
            <optgroup label="预置模型">
              {builtinAudio.map(m => <option key={m.id} value={m.id}>{m.provider} - {m.model}</option>)}
            </optgroup>
            {customAudio.length > 0 && (
              <optgroup label="自定义模型">
                {customAudio.map(m => <option key={m.id} value={m.id}>{m.provider} - {m.model}</option>)}
              </optgroup>
            )}
          </select>
        </SettingRow>
        {(isTranscribeGemini || isTranscribeQwen) && (
          <>
            <SettingRow label="启用思考" description="让模型在转写前先进行推理">
              <Toggle
                checked={transcribe.thinking.enabled}
                onChange={checked => {
                  if (isTranscribeQwen && checked && transcribe.thinking.level !== 'MINIMAL' && transcribe.thinking.level !== 'LOW') {
                    updateTranscribeThinking({ enabled: true, level: 'LOW' })
                  } else {
                    updateTranscribeThinking({ enabled: checked })
                  }
                }}
                label="启用思考"
              />
            </SettingRow>
            {isTranscribeGemini && transcribe.thinking.enabled && (
              <SettingRow label="思考深度" description="深度越高语义越稳，耗时略增">
                <select
                  className="select"
                  value={transcribeSupportsMinimal || transcribe.thinking.level !== 'MINIMAL' ? transcribe.thinking.level : 'LOW'}
                  onChange={e => updateTranscribeThinking({ level: e.target.value as ThinkingConfig['level'] })}
                  style={{ width: 120 }}
                  aria-label="思考深度"
                >
                  {transcribeSupportsMinimal && <option value="MINIMAL">极简</option>}
                  <option value="LOW">低</option>
                  <option value="MEDIUM">中</option>
                  <option value="HIGH">高</option>
                </select>
              </SettingRow>
            )}
            {isTranscribeQwen && transcribe.thinking.enabled && (
              <SettingRow label="思考深度" description="默认低档；仅保留极简/低两档，避免高档超时与跑偏">
                <select
                  className="select"
                  value={transcribe.thinking.level === 'MINIMAL' ? 'MINIMAL' : 'LOW'}
                  onChange={e => updateTranscribeThinking({ level: e.target.value as ThinkingConfig['level'] })}
                  style={{ width: 120 }}
                  aria-label="思考深度"
                >
                  <option value="MINIMAL">极简</option>
                  <option value="LOW">低</option>
                </select>
              </SettingRow>
            )}
          </>
        )}
      </SettingGroup>

      <div className="setting-group-title">语音识别规则</div>
      <div className="sub-seg" role="tablist" aria-label="语音识别规则分类">
        {TRANSCRIBE_PROMPT_FILES.map(f => (
          <button
            key={f.key}
            type="button"
            role="tab"
            aria-selected={activeKey === f.key}
            className={`sub-seg-btn${activeKey === f.key ? ' active' : ''}`}
            onClick={() => setActiveKey(f.key)}
          >
            {f.label}
          </button>
        ))}
        <button
          type="button"
          role="tab"
          aria-selected={activeKey === LEARNING_KEY}
          className={`sub-seg-btn${activeKey === LEARNING_KEY ? ' active' : ''}`}
          onClick={() => setActiveKey(LEARNING_KEY)}
        >
          自动学习
        </button>
      </div>

      {activeKey === LEARNING_KEY ? (
        <VoiceLearningSection config={config} onSave={onSave} />
      ) : (
        <PromptEditor
          key={activeKey}
          config={config}
          onSave={onSave}
          promptFiles={activePrompt ? [activePrompt] : []}
          showTabs={false}
          editorHeight={360}
        />
      )}
    </div>
  )
}
