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

interface LoginPasswordPanelProps {
  account: string
  password: string
  loading: boolean
  showRegister: boolean
  termsOfServiceUrl?: string | null
  privacyPolicyUrl?: string | null
  onAccountChange: (value: string) => void
  onPasswordChange: (value: string) => void
  onSubmit: () => void
  onRegister: () => void
  onForgotPassword: () => void
  onUnlockAutofill: (e: React.SyntheticEvent) => void
  mobileOnly?: boolean
}

export function LoginPasswordPanel({
  account,
  password,
  loading,
  showRegister,
  termsOfServiceUrl,
  privacyPolicyUrl,
  onAccountChange,
  onPasswordChange,
  onSubmit,
  onRegister,
  onForgotPassword,
  onUnlockAutofill,
  mobileOnly = false
}: LoginPasswordPanelProps) {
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
          placeholder={t('auth.enterAccount')}
          onChange={onAccountChange}
          onUnlockAutofill={onUnlockAutofill}
        />
        <LoginModalField
          type="password"
          name="login-password"
          value={password}
          placeholder={t('auth.enterPassword')}
          onChange={onPasswordChange}
          onUnlockAutofill={onUnlockAutofill}
        />
      </div>
      {!mobileOnly && <div className={LOGIN_MODAL_AUX_ROW_CLASS}>
        {showRegister && (
          <>
            <button type="button" className="cursor-pointer hover:opacity-80" onClick={onRegister}>
              {t('auth.register')}
            </button>
            <span className="px-[0.2em]">｜</span>
          </>
        )}
        <button type="button" className="cursor-pointer hover:opacity-80" onClick={onForgotPassword}>
          {t('auth.forgot')}
        </button>
      </div>}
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
      <LoginAgreementHint termsOfServiceUrl={termsOfServiceUrl} privacyPolicyUrl={privacyPolicyUrl} />
    </form>
  )
}
