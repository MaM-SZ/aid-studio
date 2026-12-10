'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { useSiteBrand } from '@/hooks/useAuthPublicConfig'
import { ApartmentOutlined, LoadingOutlined } from '@ant-design/icons'
import type { StudioMode } from '@/types/studio'

export function StudioModeGate({
  onChoose,
  enteringMode = null,
  error = ''
}: {
  onChoose: (mode: StudioMode) => void
  enteringMode?: StudioMode | null
  error?: string
}) {
  const { t } = useUiLanguage()
  const { name } = useSiteBrand()
  const entering = enteringMode !== null
  return (
    <main className="studio-mode-gate">
      <div className="studio-mode-gate__panel">
        <span className="studio-mode-gate__eyebrow">{t('studio.workspaceBrand', { name })}</span>
        <h1>{t('studio.enterCanvas')}</h1>
        <p>{t('studio.canvasIntro')}</p>
        {error ? <p className="studio-mode-gate__error" role="alert">{t('errors.request')}</p> : null}
        <div className="studio-mode-gate__choices" style={{ gridTemplateColumns:'1fr' }}>
          <button type="button" disabled={entering} onClick={() => onChoose('free')}>
            {enteringMode === 'free' ? <LoadingOutlined spin /> : <ApartmentOutlined />}
            <strong>{t('studio.canvas')}</strong>
            <span>{enteringMode === 'free' ? t('studio.entering') : t('studio.canvasIndependent')}</span>
          </button>
        </div>
      </div>
    </main>
  )
}
