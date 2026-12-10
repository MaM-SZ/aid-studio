import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { STUDIO_NODE_META } from '@/config/studioMeta'
import type { StudioNodeKind } from '@/types/studio'
import { StudioNodeIcon } from './StudioNodeIcon'

export function StudioAddNodeMenuLabel({ kind }: { kind: StudioNodeKind }) {
  const { t } = useUiLanguage()
  const { label, description } = STUDIO_NODE_META[kind]
  const localized = kind === 'image' || kind === 'video' || kind === 'smart_edit' || kind === 'text'
    || kind === 'director' || kind === 'voice' || kind === 'note'
  return (
    <span className="studio-add-menu__item">
      <i aria-hidden="true"><StudioNodeIcon kind={kind} /></i>
      <span><strong>{localized ? t(`node.${kind}`) : label}</strong><small>{localized ? t(`node.${kind}Hint`) : description}</small></span>
    </span>
  )
}
