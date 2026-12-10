'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { useState, type ReactNode } from 'react'
import { StudioIconGlyph } from '@/components/studio/theme/StudioIconGlyph'
import type { AssistantModule, AssistantMode } from '@/types/assistant-api'
import { StudioCanvasDropdownPopover } from '@/components/studio/canvas/StudioCanvasDropdownMenu'
import { StudioCanvasTooltip } from '@/components/studio/canvas/StudioCanvasTooltip'
import { StudioComposerChip } from '@/components/studio/composer/StudioComposerChip'
import { getStudioComposerPopupContainer } from '@/utils/studio/studioComposerPopupContainer'
import { StudioCanvasSkillPicker } from './StudioCanvasSkillPicker'
import type { useCanvasSkillCatalog } from '@/hooks/studio/useCanvasSkillCatalog'
import '../composer/studio-composer.css'

export function StudioCanvasAssistantComposerTools({ moduleCode, mode, onModuleChange, executionPreference, onExecutionChange, selectedSkillCode, onSkillChange, skillCatalog, defaultModelCode, disabled = false, skillLocked = false, skillPickerOpen, onSkillPickerOpenChange, modelControl, modePending = false, modeError = '', onModeRetry }: {
  modelControl?: ReactNode
  modePending?: boolean; modeError?: string; onModeRetry?: () => void
  moduleCode: AssistantModule; mode: AssistantMode
  onModuleChange: (moduleCode: Extract<AssistantModule, 'UNIVERSAL' | 'SCREENWRITER'>, mode: AssistantMode) => void
  executionPreference: 'MANUAL' | 'AUTO'; onExecutionChange: (value: 'MANUAL' | 'AUTO') => void
  selectedSkillCode: string; onSkillChange: (code: string) => void; skillCatalog: ReturnType<typeof useCanvasSkillCatalog>
  defaultModelCode: string
  disabled?: boolean
  skillLocked?: boolean
  skillPickerOpen?: boolean
  onSkillPickerOpenChange?: (open: boolean) => void
}) {
  const { t } = useUiLanguage()
  const [moduleOpen, setModuleOpen] = useState(false)
  const [executionOpen, setExecutionOpen] = useState(false)
  const moduleKey = moduleCode === 'UNIVERSAL' ? 'UNIVERSAL' : mode
  const moduleLabel = moduleCode === 'UNIVERSAL' ? t('assistant.universal') : mode === 'CRAFT' ? t('assistant.screenwriter') : t('assistant.adapt')
  const auto = executionPreference === 'AUTO'
  return <div className="canvas-agent-composer__tools">
    <StudioCanvasDropdownPopover items={[
      { key: 'UNIVERSAL', label: t('assistant.universal'), icon: <StudioIconGlyph name="assistantUniversal" /> },
      { key: 'CRAFT', label: t('assistant.screenwriter'), icon: <StudioIconGlyph name="assistantCraft" /> },
      { key: 'ADAPT', label: t('assistant.adapt'), icon: <StudioIconGlyph name="assistantAdapt" /> }
    ]} activeKey={moduleKey} onSelect={(key) => { if (!disabled) onModuleChange(key === 'UNIVERSAL' ? 'UNIVERSAL' : 'SCREENWRITER', key === 'ADAPT' ? 'ADAPT' : 'CRAFT') }}
      open={moduleOpen} onOpenChange={setModuleOpen} placement="topLeft" ariaLabel={t('assistant.choose')} getPopupContainer={getStudioComposerPopupContainer}
      trigger={<StudioCanvasTooltip open={moduleOpen ? false : undefined} title={disabled ? t('assistant.working') : moduleLabel}><StudioComposerChip disabled={disabled} label={moduleLabel} icon={<StudioIconGlyph name={moduleKey === 'UNIVERSAL' ? 'assistantUniversal' : moduleKey === 'CRAFT' ? 'assistantCraft' : 'assistantAdapt'} />} className="canvas-agent-tool-select" active={moduleOpen} aria-label={t('assistant.currentAssistant', { assistant: moduleLabel })} aria-haspopup="menu" aria-expanded={moduleOpen} /></StudioCanvasTooltip>} />
    {modelControl}
    {moduleCode === 'UNIVERSAL' ? <StudioCanvasSkillPicker executionReady open={skillPickerOpen} onOpenChange={onSkillPickerOpenChange} disabled={disabled || skillLocked} selectedCode={selectedSkillCode} defaultModelCode={defaultModelCode} catalog={skillCatalog} onSelect={onSkillChange} /> : null}
    <StudioCanvasDropdownPopover items={[
      { key: 'MANUAL', label: t('assistant.manual'), description: t('assistant.manualHint'), icon: <StudioIconGlyph name="manual" /> },
      { key: 'AUTO', label: t('assistant.auto'), description: t('assistant.autoHint'), icon: <StudioIconGlyph name="auto" /> }
    ]} activeKey={executionPreference} onSelect={(value) => { if (!disabled) onExecutionChange(value as 'MANUAL' | 'AUTO') }}
      open={executionOpen && !modePending && !modeError} onOpenChange={value => { if (modeError) { onModeRetry?.(); return } if (!modePending) setExecutionOpen(value) }} placement="topLeft" ariaLabel={t('assistant.chooseMode')} getPopupContainer={getStudioComposerPopupContainer}
      trigger={<StudioCanvasTooltip open={executionOpen ? false : undefined} title={modePending ? t('assistant.checkingMode') : modeError ? t('assistant.reloadMode') : t(auto ? 'assistant.auto' : 'assistant.manual')}><StudioComposerChip disabled={disabled || modePending} label={modePending ? t('assistant.syncMode') : modeError ? t('assistant.checkMode') : auto ? t('assistant.auto') : t('assistant.manual')} icon={auto ? <StudioIconGlyph name="auto" /> : <StudioIconGlyph name="manual" />} arrow={false} className="canvas-agent-tool-select is-icon-only" active={executionOpen} aria-label={modePending ? t('assistant.checkingMode') : modeError ? t('assistant.reloadMode') : t('assistant.currentMode', { mode: t(auto ? 'assistant.auto' : 'assistant.manual') })} aria-haspopup="menu" aria-expanded={executionOpen && !modePending && !modeError} /></StudioCanvasTooltip>} />
  </div>
}
