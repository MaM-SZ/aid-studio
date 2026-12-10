'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { LOGIN_MODAL_HINT_CLASS } from '~/utils/loginModalLayout'

interface LoginAgreementHintProps {
  extra?: string
  termsOfServiceUrl?: string | null
  privacyPolicyUrl?: string | null
}

function PolicyLink({
  href,
  children
}: {
  href?: string | null
  children: string
}) {
  if (!href) {
    return <span className="text-[var(--home-cyan)]">{children}</span>
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="cursor-pointer text-[var(--home-cyan)] hover:underline"
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </a>
  )
}

export function LoginAgreementHint({
  extra = '',
  termsOfServiceUrl,
  privacyPolicyUrl
}: LoginAgreementHintProps) {
  const { language, t } = useUiLanguage()
  const space = language === 'en' ? ' ' : ''
  return (
    <p className={LOGIN_MODAL_HINT_CLASS}>
      {t('auth.agreement')}{space}
      <PolicyLink href={termsOfServiceUrl}>{t('auth.terms')}</PolicyLink>
      {space}{t('auth.agreementAnd')}{space}
      <PolicyLink href={privacyPolicyUrl}>{t('auth.privacy')}</PolicyLink>
      {extra}
    </p>
  )
}
