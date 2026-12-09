import type { AppConfig, ThinkingConfig } from '../../../core/types'
import { getTextModels, findModel, supportsMinimalThinking } from '../../../core/models'
import { SettingGroup } from '../components/SettingGroup'
import { SettingRow } from '../components/SettingRow'
import { Toggle } from '../components/Toggle'
import { TemplatePromptsPanel } from '../components/TemplatePromptsPanel'

interface Props {
  config: AppConfig
  onSave: (config: AppConfig) => void
}

export function TextOptimizeTab({ config, onSave }: Props) {
  const { voiceTemplates } = config
  const textModels = getTextModels(config)
  const voiceTemplatesModel = findModel(config, voiceTemplates.modelId)
  const isOpenRouter = (m: ReturnType<typeof findModel>) =>
    m?.protocol === 'openai-compat' && (m?.baseUrl?.includes('openrouter.ai') ?? false)
  const isVoiceTemplatesGemini = voiceTemplatesModel?.protocol === 'gemini' || isOpenRouter(voiceTemplatesModel)
  const voiceTemplatesSupportsMinimal = supportsMinimalThinking(voiceTemplatesModel?.model)
  const isVoiceTemplatesDeepSeek =
    voiceTemplatesModel?.protocol === 'openai-compat' &&
    voiceTemplatesModel?.baseUrl?.includes('api.deepseek.com')

  const updateVoiceTemplates = (changes: Partial<AppConfig['voiceTemplates']>) => {
    onSave({ ...config, voiceTemplates: { ...voiceTemplates, ...changes } })
  }

  const updateVoiceTemplatesThinking = (changes: Partial<ThinkingConfig>) => {
    updateVoiceTemplates({ thinking: { ...voiceTemplates.thinking, ...changes } })
  }

  const builtinText = textModels.filter(m => m.builtin)
  const customText = textModels.filter(m => !m.builtin)

  return (
    <div>
      <SettingGroup title="优化模型">
        <SettingRow label="处理模型" description="按输出风格处理识别文本的模型">
          <select
            className="select"
            value={voiceTemplates.modelId}
            onChange={e => updateVoiceTemplates({ modelId: e.target.value })}
            style={{ width: 260 }}
            aria-label="处理模型"
          >
            <optgroup label="预置模型">
              {builtinText.map(m => <option key={m.id} value={m.id}>{m.provider} - {m.model}</option>)}
            </optgroup>
            {customText.length > 0 && (
              <optgroup label="自定义模型">
                {customText.map(m => <option key={m.id} value={m.id}>{m.provider} - {m.model}</option>)}
              </optgroup>
            )}
          </select>
        </SettingRow>
        {isVoiceTemplatesGemini && (
          <>
            <SettingRow label="启用思考" description="让模型在处理前先进行推理">
              <Toggle
                checked={voiceTemplates.thinking.enabled}
                onChange={checked => updateVoiceTemplatesThinking({ enabled: checked })}
                label="启用思考"
              />
            </SettingRow>
            {voiceTemplates.thinking.enabled && (
              <SettingRow label="思考深度" description="深度越高语义越稳，耗时略增">
                <select
                  className="select"
                  value={voiceTemplatesSupportsMinimal || voiceTemplates.thinking.level !== 'MINIMAL' ? voiceTemplates.thinking.level : 'LOW'}
                  onChange={e => updateVoiceTemplatesThinking({ level: e.target.value as ThinkingConfig['level'] })}
                  style={{ width: 120 }}
                  aria-label="思考深度"
                >
                  {voiceTemplatesSupportsMinimal && <option value="MINIMAL">极简</option>}
                  <option value="LOW">低</option>
                  <option value="MEDIUM">中</option>
                  <option value="HIGH">高</option>
                </select>
              </SettingRow>
            )}
          </>
        )}
        {isVoiceTemplatesDeepSeek && (
          <>
            <SettingRow label="启用思考" description="DeepSeek默认开启思考，关闭可显著提速">
              <Toggle
                checked={voiceTemplates.thinking.enabled}
                onChange={checked => updateVoiceTemplatesThinking({ enabled: checked })}
                label="启用思考"
              />
            </SettingRow>
            {voiceTemplates.thinking.enabled && (
              <SettingRow label="思考强度" description="低更快，最高更深入">
                <select
                  className="select"
                  value={voiceTemplates.deepseekReasoningEffort ?? 'high'}
                  onChange={e => updateVoiceTemplates({ deepseekReasoningEffort: e.target.value as 'low' | 'high' | 'max' })}
                  style={{ width: 120 }}
                  aria-label="思考强度"
                >
                  <option value="low">低</option>
                  <option value="high">高</option>
                  <option value="max">最高</option>
                </select>
              </SettingRow>
            )}
          </>
        )}
      </SettingGroup>

      <div className="setting-group-title">输出风格模板</div>
      <TemplatePromptsPanel kind="voice" config={config} onSave={onSave} />
    </div>
  )
}
