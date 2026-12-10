'use client'

import { useUiLanguage, translateCurrentUi } from '@/i18n/UiLanguageProvider'
import { useImperativeHandle, useRef, useState, type ComponentProps, type Ref } from 'react'
import { message } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import { StudioIconGlyph } from '@/components/studio/theme/StudioIconGlyph'
import { ImportScriptModal } from '@/components/steps/ImportScriptModal'
import { StudioCanvasDropdownPopover } from '@/components/studio/canvas/StudioCanvasDropdownMenu'
import { StudioCanvasTooltip } from '@/components/studio/canvas/StudioCanvasTooltip'
import { getStudioComposerPopupContainer } from '@/utils/studio/studioComposerPopupContainer'
import { localizeRequestError } from '@/i18n/locale'
import type { CanvasAssistantAttachment } from '@/utils/canvas/canvasAssistantAttachment'

export interface StudioCanvasAssistantAttachmentPickerHandle {
  openLocal: () => void
  openLibrary: () => void
  openDocuments: () => void
}

export function StudioCanvasAssistantAttachmentPicker({ disabled, onAdd, currentAssets, onOpenDocuments, ref }: {
  disabled: boolean
  onAdd: (items: CanvasAssistantAttachment[]) => boolean | Promise<boolean>
  currentAssets: NonNullable<ComponentProps<typeof ImportScriptModal>['currentProjectAssets']>
  onOpenDocuments?: () => void
  ref?: Ref<StudioCanvasAssistantAttachmentPickerHandle>
}) {
  const { t } = useUiLanguage()
  const input = useRef<HTMLInputElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const local = () => { if (!disabled) { setLibraryOpen(false); input.current?.click() } }
  const library = () => { if (!disabled) setLibraryOpen(true) }
  const documents = () => {
    if (disabled) return
    if (!onOpenDocuments) { void message.warning(t('assistant.documentsUnavailable')); return }
    setMenuOpen(false); setLibraryOpen(false); onOpenDocuments()
  }
  const add = async (items: CanvasAssistantAttachment[]) => {
    if (disabled || !items.length) return false
    try { return await onAdd(items) }
    catch (cause) {
      console.error('Asset import failed', cause)
      void message.error(localizeRequestError(cause, translateCurrentUi, translateCurrentUi('assistant.assetImportFailed')))
      return false
    }
  }
  useImperativeHandle(ref, () => ({ openLocal: local, openLibrary: library, openDocuments: documents }))
  return <>
    <input ref={input} type="file" multiple accept=".txt,.md,.docx,.pdf,image/*,video/*" className="sr-only" aria-label={t('assistant.uploadFiles')} disabled={disabled} onChange={event => {
      const files = Array.from(event.target.files || []); event.target.value = ''
      void add(files)
    }} />
    <StudioCanvasDropdownPopover open={menuOpen} onOpenChange={setMenuOpen} placement="topLeft" ariaLabel={t('assistant.addAssets')} getPopupContainer={getStudioComposerPopupContainer} items={[
      { key: 'local', label: t('assistant.uploadLocal'), icon: <StudioIconGlyph name="upload" /> }, { key: 'library', label: t('assistant.addFromLibrary'), icon: <StudioIconGlyph name="library" /> },
      ...(onOpenDocuments ? [{ key: 'document', label: t('assistant.importDocument'), icon: <StudioIconGlyph name="outline" /> }] : [])
    ]} onSelect={key => { if (key === 'local') local(); else if (key === 'document') documents(); else if (key === 'library') library() }}
      trigger={<StudioCanvasTooltip title={disabled ? t('assistant.cannotAddAssets') : t('assistant.addAssets')}><button type="button" className="canvas-agent-attachment-trigger" aria-label={t('assistant.addAssets')} aria-haspopup="menu" aria-expanded={menuOpen} disabled={disabled}><PlusOutlined /></button></StudioCanvasTooltip>} />
    <ImportScriptModal key={currentAssets.projectId} open={libraryOpen} title={t('assistant.addAssets')} multiple acceptAssetType="mixed" currentProjectAssets={currentAssets} onOpenChange={setLibraryOpen} onLocalFileSelect={local} onImportMultiple={add} />
  </>
}
