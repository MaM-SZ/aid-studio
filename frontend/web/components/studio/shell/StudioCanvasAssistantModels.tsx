'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { useState } from 'react'
import { StudioIconGlyph } from '@/components/studio/theme/StudioIconGlyph'
import { StudioModelTypeTabs } from '@/components/studio/composer/StudioModelTypeTabs'
import { CloseOutlined, PictureOutlined, ToolOutlined, VideoCameraOutlined } from '@ant-design/icons'
import type { AssistantModelSelection } from '@/types/assistant-api'
import { useModelPickerShowProviderName } from '@/hooks/useAuthPublicConfig'
import { useCanvasAssistantModels } from '@/hooks/studio/useCanvasAssistantModels'
import { StudioCanvasPopover } from '@/components/studio/canvas/StudioCanvasPopover'
import { STUDIO_CANVAS_DROPDOWN_POPOVER_CLASS } from '@/components/studio/canvas/StudioCanvasDropdownMenu'
import { StudioModelMenuOption } from '@/components/studio/composer/StudioModelMenuOption'
import { StudioModelMenuState } from '@/components/studio/composer/StudioModelMenuState'
import { StudioComposerChip } from '@/components/studio/composer/StudioComposerChip'
import { getStudioComposerPopupContainer } from '@/utils/studio/studioComposerPopupContainer'

const MODEL_TYPES = [{ value: 'image', label: 'nav.images' }, { value: 'video', label: 'nav.videos' }] as const

export function StudioCanvasAssistantModels({ selected, disabled, onChange }: {
  selected: AssistantModelSelection[]; disabled: boolean; onChange: (models: AssistantModelSelection[]) => void
}) {
  const { t } = useUiLanguage()
  const showProviderName = useModelPickerShowProviderName()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<'image' | 'video'>('image')
  const [search, setSearch] = useState('')
  const imageCatalog = useCanvasAssistantModels('image', true)
  const videoCatalog = useCanvasAssistantModels('video', true)
  const catalog = kind === 'image' ? imageCatalog : videoCatalog
  const query = search.trim().toLocaleLowerCase()
  const options = catalog.data.filter(item => [item.modelName, item.modelCode, showProviderName ? item.providerName : undefined].some(value => value?.toLocaleLowerCase().includes(query)))
  const searchLabel = showProviderName ? t('assistant.searchProvider') : t('assistant.searchModel')
  const active = selected.find(model => model.modelType === kind)?.modelCode
  return <StudioCanvasPopover open={open && !disabled} onOpenChange={value => { if (!disabled) setOpen(value) }}
    trigger="click" placement="topLeft" arrow={false} autoAdjustOverflow
    align={{ htmlRegion: 'visible', overflow: { adjustX: true, adjustY: true, shiftX: true, shiftY: true } }} classNames={{ root: STUDIO_CANVAS_DROPDOWN_POPOVER_CLASS }}
    getPopupContainer={getStudioComposerPopupContainer} content={<div className="studio-model-menu studio-model-menu--tabbed" role="dialog" aria-label={t('assistant.chooseVisualModel')}>
      <StudioModelTypeTabs options={MODEL_TYPES.map(({ value, label }) => ({ value, label: t(label) }))} value={kind} onChange={type => { setKind(type); setSearch('') }} />
      <div className="studio-model-menu__filters">
        <input aria-label={searchLabel} placeholder={searchLabel} value={search} onChange={event => setSearch(event.target.value)} />
        <button type="button" disabled={catalog.loading} onClick={catalog.reload}>{t('common.retry')}</button>
      </div>
      <StudioModelMenuState loading={catalog.loading} error={catalog.error} hasModels={Boolean(catalog.data.length)} hasMatches={Boolean(options.length)} />
      <div className="studio-model-menu__list studio-canvas-popover-scroll" role="listbox" aria-busy={catalog.loading} aria-label={kind === 'image' ? t('assistant.imageModels') : t('assistant.videoModels')}>
        {options.map(item => <StudioModelMenuOption key={item.modelCode} item={item} selected={active === item.modelCode} showProviderName={showProviderName} onSelect={() => {
          onChange([...selected.filter(model => model.modelType !== kind), { modelType: kind, modelCode: item.modelCode, modelName: item.modelName, providerName: item.providerName || undefined }])
          setOpen(false)
        }} />)}
      </div>
    </div>}>
    <StudioComposerChip label={t('assistant.models')} icon={<StudioIconGlyph name="model" />} className="canvas-agent-tool-select is-icon-only" arrow={false} disabled={disabled} active={open}
      aria-label={t('assistant.chooseVisualModel')} aria-haspopup="dialog" aria-expanded={open && !disabled} />
  </StudioCanvasPopover>
}

export function StudioCanvasAssistantChoices({ models, skill, disabled, onRemoveModel, onRemoveSkill }: {
  models: AssistantModelSelection[]; skill?: { code: string; name: string }; disabled: boolean
  onRemoveModel: (type: 'image' | 'video') => void; onRemoveSkill: () => void
}) {
  const { t } = useUiLanguage()
  if (!models.length && !skill) return null
  return <ul className="canvas-assistant-choice-chips" aria-label={t('assistant.selectedTools')}>
    {models.map(model => <li key={model.modelType} title={[model.modelName, model.providerName].filter(Boolean).join(' · ')}>
      {model.modelType === 'image' ? <PictureOutlined aria-hidden /> : <VideoCameraOutlined aria-hidden />}<span>{model.modelName}</span>
      <button type="button" disabled={disabled} aria-label={t(model.modelType === 'image' ? 'assistant.removeImageModel' : 'assistant.removeVideoModel', { name: model.modelName })} onClick={() => onRemoveModel(model.modelType)}><CloseOutlined aria-hidden /></button>
    </li>)}
    {skill ? <li title={skill.name}><ToolOutlined aria-hidden /><span>{skill.name}</span><button type="button" disabled={disabled} aria-label={t('assistant.removeSkill', { name: skill.name })} onClick={onRemoveSkill}><CloseOutlined aria-hidden /></button></li> : null}
  </ul>
}
