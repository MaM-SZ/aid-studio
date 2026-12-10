'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { LoadingOutlined } from '@ant-design/icons'
import { LoginAgreementHint } from './LoginAgreementHint'
import { LoginModalField } from './LoginModalField'
import {
  LOGIN_MODAL_AUX_ROW_CLASS,
  LOGIN_MODAL_FIELDS_CLASS,
  LOGIN_MODAL_STACK_CLASS,
  LOGIN_MODAL_SUBMIT_CLASS
} from '~/utils/loginModalLayout'

interface LoginCodePanelProps {
  account: string
  code: string
  accountPlaceholder: string
  registrationHint: string
  loading: boolean
  sendCodeLoading: boolean
  sendCodeCountdown: number
  codeMaxLength: number
  termsOfServiceUrl?: string | null
  privacyPolicyUrl?: string | null
  onAccountChange: (value: string) => void
  onCodeChange: (value: string) => void
  onSendCode: () => void
  onSubmit: () => void
  onUnlockAutofill: (e: React.SyntheticEvent) => void
  mobileOnly?: boolean
}

export function LoginCodePanel({
  account,
  code,
  accountPlaceholder,
  registrationHint,
  loading,
  sendCodeLoading,
  sendCodeCountdown,
  codeMaxLength,
  termsOfServiceUrl,
  privacyPolicyUrl,
  onAccountChange,
  onCodeChange,
  onSendCode,
  onSubmit,
  onUnlockAutofill,
  mobileOnly = false
}: LoginCodePanelProps) {
  const { t } = useUiLanguage()
  return (
    <form
      className={LOGIN_MODAL_STACK_CLASS}
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
    >
      <div className={LOGIN_MODAL_FIELDS_CLASS}>
        <LoginModalField
          name="login-account"
          value={account}
          placeholder={accountPlaceholder}
          onChange={onAccountChange}
          onUnlockAutofill={onUnlockAutofill}
        />
        <LoginModalField
          name="login-code"
          inputMode="numeric"
          maxLength={codeMaxLength}
          value={code}
          placeholder={t('auth.enterCode')}
          onChange={onCodeChange}
          onUnlockAutofill={onUnlockAutofill}
          suffix={
            <button
              type="button"
              disabled={sendCodeLoading || sendCodeCountdown > 0}
              className="cursor-pointer text-sm text-[var(--login-modal-muted)] transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
              onClick={onSendCode}
            >
              {sendCodeCountdown > 0 ? `${sendCodeCountdown}s` : t('auth.sendCode')}
            </button>
          }
        />
      </div>
      {!mobileOnly && <div className={LOGIN_MODAL_AUX_ROW_CLASS} aria-hidden="true" />}
      <button
        type="submit"
        disabled={loading}
        aria-busy={loading}
        className={LOGIN_MODAL_SUBMIT_CLASS}
      >
        {loading ? (
          <span className="inline-flex items-center gap-2" role="status">
            <LoadingOutlined spin />
            {t('auth.signingIn')}
          </span>
        ) : (
          t('auth.signIn')
        )}
      </button>
      <LoginAgreementHint
        extra={registrationHint}
        termsOfServiceUrl={termsOfServiceUrl}
        privacyPolicyUrl={privacyPolicyUrl}
      />
    </form>
  )
}
