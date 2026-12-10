import { useUiLanguage } from '@/i18n/UiLanguageProvider'
export function StudioModelMenuState({
  loading, error, hasModels, hasMatches, retry
}: {
  loading: boolean
  error: string
  hasModels: boolean
  hasMatches: boolean
  retry?: () => void
}) {
  const { t } = useUiLanguage()
  if (loading) return <p className="studio-model-menu__state" role="status">{t('media.loadingModels')}</p>
  if (error) return <div className="studio-model-menu__state is-error" role="alert">
    <span>{t('media.modelsFailed')}</span>
    {retry ? <button type="button" onClick={retry}>{t('common.retry')}</button> : null}
  </div>
  if (!hasModels) return <p className="studio-model-menu__state" role="status">{t('media.noModels')}</p>
  if (!hasMatches) return <p className="studio-model-menu__state" role="status">{t('media.noModelMatches')}</p>
  return null
}
