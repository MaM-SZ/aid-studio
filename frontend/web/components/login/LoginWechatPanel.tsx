'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { LoginAgreementHint } from './LoginAgreementHint'
import type { WechatLoginState } from './useWechatLogin'

interface LoginWechatPanelProps {
  state: WechatLoginState
  enabled: boolean
  termsOfServiceUrl?: string | null
  privacyPolicyUrl?: string | null
  onRefresh: () => void
}

export function LoginWechatPanel({
  state,
  enabled,
  termsOfServiceUrl,
  privacyPolicyUrl,
  onRefresh
}: LoginWechatPanelProps) {
  const { t } = useUiLanguage()
  const { qrUrl, loading, status, qrExpired } = state

  if (!enabled) {
    return (
      <div className="flex w-3/4 max-w-sm min-w-0 flex-col items-center gap-8">
        <p className="text-sm text-[var(--login-modal-muted)]">
          {t('auth.qrUnavailable')}
        </p>
      </div>
    )
  }

  return (
    <div className="flex w-3/4 max-w-sm min-w-0 flex-col items-center gap-8">
      <div className="relative size-52 overflow-hidden rounded bg-white">
        {qrUrl ? (
          <img src={qrUrl} alt={t('auth.qrAlt')} className="h-full w-full object-contain p-3" />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <span className="size-8 animate-spin rounded-full border-2 border-[var(--login-modal-muted)] border-t-[var(--home-cyan)]" />
          </div>
        )}
        {status === 'SCANNED' && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/55 px-3 text-center text-sm text-white">
            {t('auth.qrScanned')}
          </div>
        )}
        {qrUrl && (qrExpired || status === 'FAIL' || status === 'EXPIRED') && (
          <button
            type="button"
            disabled={loading || status === 'SCANNED'}
            className="absolute inset-0 flex items-center justify-center bg-black/60 px-3 text-center text-sm text-white"
            onClick={onRefresh}
          >
            {loading ? t('auth.qrRefreshing') : status === 'FAIL' ? t('auth.qrFailed') : t('auth.qrExpired')}
          </button>
        )}
      </div>
      <LoginAgreementHint termsOfServiceUrl={termsOfServiceUrl} privacyPolicyUrl={privacyPolicyUrl} />
    </div>
  )
}
