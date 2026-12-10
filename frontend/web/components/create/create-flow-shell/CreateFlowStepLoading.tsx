'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { AppLoadingIndicator } from '~/components/common/AppLoadingIndicator'

interface CreateFlowStepLoadingProps {
  label?: string
}

export function CreateFlowStepLoading({
  label
}: CreateFlowStepLoadingProps) {
  const { t } = useUiLanguage()
  return (
    <div
      className="create-step-swap-placeholder"
      role="status"
      aria-live="polite"
      aria-label={label ?? t('flow.loadingPage')}
    >
      <AppLoadingIndicator label={label ?? t('flow.loadingPage')} inline />
    </div>
  )
}
