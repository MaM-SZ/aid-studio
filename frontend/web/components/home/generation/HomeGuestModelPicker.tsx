'use client'

import { useEffect, useState } from 'react'
import { StudioCanvasPopover } from '@/components/studio/canvas/StudioCanvasPopover'
import { STUDIO_CANVAS_DROPDOWN_POPOVER_CLASS } from '@/components/studio/canvas/StudioCanvasDropdownMenu'
import { StudioComposerChip } from '@/components/studio/composer/StudioComposerChip'
import { StudioModelMenuState } from '@/components/studio/composer/StudioModelMenuState'
import { StudioModelProviderIcon } from '@/components/studio/composer/StudioModelProviderIcon'
import { publicHomeMediaModelList, type HomeMediaModelPreview } from '@/utils/business/model'
import { useModelPickerShowProviderName } from '@/hooks/useAuthPublicConfig'
import { getStudioComposerPopupContainer } from '@/utils/studio/studioComposerPopupContainer'
import { resolveUserModelProviderLogo } from '@/utils/userModelOption'
import type { HomeMediaKind } from './homeMediaGeneration'

export function HomeGuestModelPicker({ kind }: { kind: HomeMediaKind }) {
  const showProviderName = useModelPickerShowProviderName()
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<{ models: HomeMediaModelPreview[] } | { error: string }>()

  useEffect(() => {
    if (!open || result) return
    let active = true
    void publicHomeMediaModelList(kind).then(models => {
      if (active) setResult({ models })
    }).catch(() => {
      if (active) setResult({ error: '模型列表加载失败' })
    })
    return () => { active = false }
  }, [kind, open, result])

  const models = result && 'models' in result ? result.models : []
  const error = result && 'error' in result ? result.error : ''
  const loading = !result

  return (
    <StudioCanvasPopover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement="topRight"
      autoAdjustOverflow
      align={{ overflow: { adjustX: true, adjustY: true, shiftX: true } }}
      arrow={false}
      getPopupContainer={getStudioComposerPopupContainer}
      classNames={{ root: STUDIO_CANVAS_DROPDOWN_POPOVER_CLASS }}
      content={
        <div className="studio-model-menu">
          <StudioModelMenuState loading={loading} error={error} hasModels={models.length > 0}
            hasMatches={models.length > 0} retry={() => setResult(undefined)} />
          {models.length > 0 && (
            <ul className="studio-canvas-dropdown-menu studio-canvas-popover-scroll home-guest-model-list" aria-label="可用生成模型" tabIndex={0}>
              {models.map((model, index) => (
                <li key={`${model.modelName}:${model.providerName ?? ''}:${index}`} className="studio-canvas-dropdown-menu__item">
                  <i aria-hidden><StudioModelProviderIcon logo={resolveUserModelProviderLogo(model)} name={model.modelName} /></i>
                  <span className="studio-canvas-dropdown-menu__copy">
                    <strong title={model.modelName}>{model.modelName}</strong>
                    {showProviderName && model.providerName && <small>{model.providerName}</small>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      }
    >
      <span className="studio-canvas-dropdown-popover__trigger">
        <StudioComposerChip className="studio-composer-chip--model" icon={<StudioModelProviderIcon />}
          label="选择模型" aria-label="选择生成模型" aria-expanded={open} />
      </span>
    </StudioCanvasPopover>
  )
}
