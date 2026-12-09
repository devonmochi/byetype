import type { AppConfig } from '../../../core/types'
import { findModel, getTextModels, supportsMinimalThinking } from '../../../core/models'
import {
  getVoiceLearningDocument,
  saveVoiceLearningDocument,
} from '../../../lib/tauri-api'
import { PromptEditor, type PromptFileEntry } from '../components/PromptEditor'
import { SettingGroup } from '../components/SettingGroup'
import { SettingRow } from '../components/SettingRow'
import { Toggle } from '../components/Toggle'

const LEARNING_FILES: PromptFileEntry[] = [
  {
    key: 'voice-learning-result',
    label: '学习结果',
    loadContent: getVoiceLearningDocument,
    saveContent: saveVoiceLearningDocument,
    refreshEvent: 'voice-learning-updated',
  },
]

interface Props {
  config: AppConfig
  onSave: (config: AppConfig) => void
}

export function VoiceLearningSection({ config, onSave }: Props) {
  const textModels = getTextModels(config)
  const builtinModels = textModels.filter(model => model.builtin)
  const customModels = textModels.filter(model => !model.builtin)
  const selectedModel = findModel(config, config.voiceLearning.modelId)
  const isOpenRouter = selectedModel?.protocol === 'openai-compat'
    && (selectedModel.baseUrl?.includes('openrouter.ai') ?? false)
  const isGemini = selectedModel?.protocol === 'gemini' || isOpenRouter
  // Gemini 3.7 系列不支持 MINIMAL 思考档位，隐藏该选项并按 LOW 显示
  const supportsMinimal = supportsMinimalThinking(selectedModel?.model)
  const isDeepSeek = selectedModel?.protocol === 'openai-compat'
    && (selectedModel.baseUrl?.includes('api.deepseek.com') ?? false)

  const updateModel = (modelId: string) => {
    onSave({
      ...config,
      voiceLearning: { ...config.voiceLearning, modelId },
    })
  }

  const updateThinking = (changes: Partial<AppConfig['voiceLearning']['thinking']>) => {
    onSave({
      ...config,
      voiceLearning: {
        ...config.voiceLearning,
        thinking: { ...config.voiceLearning.thinking, ...changes },
      },
    })
  }

  const updateDeepSeekEffort = (deepseekReasoningEffort: 'low' | 'high' | 'max') => {
    onSave({
      ...config,
      voiceLearning: { ...config.voiceLearning, deepseekReasoningEffort },
    })
  }

  return (
    <div>
      <SettingGroup title="模型">
        <SettingRow label="学习模型" description="用于对比原始转写与用户修改文本，并归纳纠错规则">
          <select
            className="select"
            value={config.voiceLearning.modelId}
            onChange={event => updateModel(event.target.value)}
            style={{ width: 260 }}
          >
            <optgroup label="预置模型">
              {builtinModels.map(model => (
                <option key={model.id} value={model.id}>{model.provider} - {model.model}</option>
              ))}
            </optgroup>
            {customModels.length > 0 && (
              <optgroup label="自定义模型">
                {customModels.map(model => (
                  <option key={model.id} value={model.id}>{model.provider} - {model.model}</option>
                ))}
              </optgroup>
            )}
          </select>
        </SettingRow>
        {(isGemini || isDeepSeek) && (
          <SettingRow label="启用思考" description="让模型在归纳纠错规则前先进行推理">
            <Toggle
              checked={config.voiceLearning.thinking.enabled}
              onChange={enabled => updateThinking({ enabled })}
              label="启用思考"
            />
          </SettingRow>
        )}
        {isGemini && config.voiceLearning.thinking.enabled && (
          <SettingRow label="思考深度" description="深度越高语义越稳，耗时略增">
            <select
              className="select"
              value={supportsMinimal || config.voiceLearning.thinking.level !== 'MINIMAL' ? config.voiceLearning.thinking.level : 'LOW'}
              onChange={event => updateThinking({ level: event.target.value as AppConfig['voiceLearning']['thinking']['level'] })}
              style={{ width: 120 }}
              aria-label="思考深度"
            >
              {supportsMinimal && <option value="MINIMAL">极简</option>}
              <option value="LOW">低</option>
              <option value="MEDIUM">中</option>
              <option value="HIGH">高</option>
            </select>
          </SettingRow>
        )}
        {isDeepSeek && config.voiceLearning.thinking.enabled && (
          <SettingRow label="思考强度" description="低更快，最高更深入">
            <select
              className="select"
              value={config.voiceLearning.deepseekReasoningEffort ?? 'high'}
              onChange={event => updateDeepSeekEffort(event.target.value as 'low' | 'high' | 'max')}
              style={{ width: 120 }}
              aria-label="思考强度"
            >
              <option value="low">低</option>
              <option value="high">高</option>
              <option value="max">最高</option>
            </select>
          </SettingRow>
        )}
      </SettingGroup>

      <h3 className="section-title">学习结果</h3>
      <PromptEditor config={config} onSave={onSave} promptFiles={LEARNING_FILES} editorHeight={320} />
    </div>
  )
}
