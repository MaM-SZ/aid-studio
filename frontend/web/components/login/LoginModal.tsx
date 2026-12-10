'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { useState } from 'react'
import { ConfigProvider, message } from 'antd'
import { usePathname, useRouter } from 'next/navigation'
import SiteLogo from '@/components/atoms/SiteLogo'
import { LoginAltMethods } from './LoginAltMethods'
import { LoginCodePanel } from './LoginCodePanel'
import { LoginPasswordPanel } from './LoginPasswordPanel'
import { LoginWechatPanel } from './LoginWechatPanel'
import { useLoginModalFitScale } from '@/hooks/useLoginModalFitScale'
import { useLoginModalSession } from '@/hooks/useLoginModalSession'
import { closeLoginModal, enterForgotPasswordFlow } from '@/stores/loginModal'
import { LOGIN_MODAL_ANTD_THEME } from '~/utils/loginModalAntdTheme'
import {
  LOGIN_MODAL_BODY_CLASS,
  LOGIN_MODAL_BRAND_CLASS,
  LOGIN_MODAL_CLOSE_CLASS,
  LOGIN_MODAL_DESIGN_HEIGHT,
  LOGIN_MODAL_DESIGN_WIDTH,
  LOGIN_MODAL_FIT_SHELL_CLASS,
  LOGIN_MODAL_FORM_CLASS,
  LOGIN_MODAL_FRAME_CLASS,
  LOGIN_MODAL_OVERLAY_CLASS,
  LOGIN_MODAL_TITLE_CLASS,
  LOGIN_MODAL_VISUAL_CLASS
} from '~/utils/loginModalLayout'
import { LOGIN_VISUAL_VIDEO_URLS, nextLoginVisualVideoIndex } from '~/utils/loginVisualVideos'

const LOGIN_VISUAL_POSTER = '/media/login/poster.webp'

const TITLE_MAP = {
  code: 'auth.code',
  wechat: 'auth.wechat',
  password: 'auth.password'
} as const

function LoginModalVisual() {
  const [playlist, setPlaylist] = useState({ index: 0, consecutiveFailures: 0 })
  const src = LOGIN_VISUAL_VIDEO_URLS[playlist.index]
  const advance = (failed: boolean) => setPlaylist((current) => {
    if (current.index !== playlist.index) return current
    return {
      index: nextLoginVisualVideoIndex(current.index),
      consecutiveFailures: failed ? current.consecutiveFailures + 1 : 0
    }
  })

  return (
    <section className={LOGIN_MODAL_VISUAL_CLASS} aria-hidden="true" style={{ background: "center / cover no-repeat url(" + LOGIN_VISUAL_POSTER + ")" }}>
      {playlist.consecutiveFailures < LOGIN_VISUAL_VIDEO_URLS.length ? <video
        key={src}
        className="h-full w-full object-cover"
        src={src}
        poster={LOGIN_VISUAL_POSTER}
        autoPlay
        muted
        playsInline
        preload="auto"
        disablePictureInPicture
        controlsList="nodownload noplaybackrate nofullscreen noremoteplayback"
        onEnded={() => advance(false)}
        onError={() => advance(true)}
      /> : null}
    </section>
  )
}

interface LoginModalProps {
  /** Host 控制的进场可见态（退场时先 false 再卸载） */
  visible?: boolean
}

export function LoginModal({ visible = true }: LoginModalProps) {
  const { t } = useUiLanguage()
  const router = useRouter()
  const pathname = usePathname() ?? ''
  const mobile = pathname === '/mobile' || pathname === '/mobile/desktop'
  const session = useLoginModalSession({ smsOnly: mobile })
  const fitScale = useLoginModalFitScale()
  const {
    tab,
    selectTab,
    codeLoginPresentation,
    wechatLoginEnabled
  } = session

  function handleOverlayClick(e: React.MouseEvent<HTMLDivElement>) {
    if (e.target === e.currentTarget) closeLoginModal()
  }

  function handleForgotPassword() {
    if (!codeLoginPresentation.enabled) {
      message.warning(t('auth.forgotUnavailable'))
      return
    }
    enterForgotPasswordFlow(router)
  }

  if (mobile) return (
    <div className="login-modal-overlay mobile-login-overlay fixed inset-0 z-[5000] flex items-center justify-center" data-state={visible ? 'open' : 'closed'} role="presentation" onClick={handleOverlayClick}>
      <section className="mobile-login-card" role="dialog" aria-modal="true" aria-label={t('auth.signIn')} onClick={(event) => event.stopPropagation()}>
        <button type="button" className="mobile-login-close" aria-label={t('auth.close')} onClick={closeLoginModal}>×</button>
        <div className="mobile-login-brand">
          <SiteLogo size={56} />
        </div>
        <h2>{t('auth.welcome')}</h2>
        <p className="mobile-login-subtitle">{t('auth.subtitle')}</p>
        <div className="mobile-login-tabs" role="tablist" aria-label={t('auth.methods')}>
          <button type="button" role="tab" aria-selected={tab === 'password'} onClick={() => selectTab('password')}>{t('auth.accountPassword')}</button>
          <button type="button" role="tab" aria-selected={tab === 'code' && codeLoginPresentation.enabled} disabled={!codeLoginPresentation.enabled} onClick={() => selectTab('code')}>{t('auth.sms')}</button>
        </div>
        <ConfigProvider theme={LOGIN_MODAL_ANTD_THEME} wave={{ disabled: true }}>
          <div id="login-captcha-box" className="mobile-login-captcha" aria-hidden="true" />
          {tab === 'code' && codeLoginPresentation.enabled ? <LoginCodePanel
            account={session.account} code={session.code} accountPlaceholder={t('auth.enterPhone')} registrationHint={codeLoginPresentation.registrationHint}
            loading={session.loading} sendCodeLoading={session.sendCodeLoading} sendCodeCountdown={session.sendCodeCountdown} codeMaxLength={session.loginCodeMaxLength}
            termsOfServiceUrl={session.termsOfServiceUrl} privacyPolicyUrl={session.privacyPolicyUrl}
            onAccountChange={session.setAccount} onCodeChange={session.setCode} onSendCode={() => void session.handleSendCode()}
            onSubmit={() => void session.handleSubmit()} onUnlockAutofill={session.clearLoginInputReadonly} mobileOnly
          /> : <LoginPasswordPanel
            account={session.account} password={session.password} loading={session.loading} showRegister={false} mobileOnly
            termsOfServiceUrl={session.termsOfServiceUrl} privacyPolicyUrl={session.privacyPolicyUrl}
            onAccountChange={session.setAccount} onPasswordChange={session.setPassword} onSubmit={() => void session.handleSubmit()}
            onRegister={() => selectTab('code')} onForgotPassword={handleForgotPassword} onUnlockAutofill={session.clearLoginInputReadonly}
          />}
        </ConfigProvider>
      </section>
    </div>
  )

  return (
    <div
      className={LOGIN_MODAL_OVERLAY_CLASS}
      data-state={visible ? 'open' : 'closed'}
      role="presentation"
      onClick={handleOverlayClick}
    >
      <div
        className={LOGIN_MODAL_FIT_SHELL_CLASS}
        style={{
          width: LOGIN_MODAL_DESIGN_WIDTH * fitScale,
          height: LOGIN_MODAL_DESIGN_HEIGHT * fitScale
        }}
        onClick={(e) => e.stopPropagation()}
      >
      <div
        className={LOGIN_MODAL_FRAME_CLASS}
        role="dialog"
        aria-modal="true"
        aria-label={t(TITLE_MAP[tab])}
        style={{
          transform: `scale(${fitScale})`,
          transformOrigin: 'top left'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <LoginModalVisual />

        <section className={LOGIN_MODAL_FORM_CLASS}>
          <ConfigProvider theme={LOGIN_MODAL_ANTD_THEME} wave={{ disabled: true }}>
          <button
            type="button"
            aria-label={t('common.close')}
            className={LOGIN_MODAL_CLOSE_CLASS}
            onClick={() => closeLoginModal()}
          >
            <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>

          <div
            id="login-captcha-box"
            className="absolute left-1/2 top-28 z-20 -translate-x-1/2"
            aria-hidden="true"
          />

          <div className={LOGIN_MODAL_BODY_CLASS}>
            <div className={LOGIN_MODAL_BRAND_CLASS}>
              <SiteLogo size={64} className="h-16 w-16" />
              <h2 className={LOGIN_MODAL_TITLE_CLASS}>{t(TITLE_MAP[tab])}</h2>
            </div>
            <div className="flex w-full justify-center">
              {tab === 'code' && (
                <LoginCodePanel
                  account={session.account}
                  code={session.code}
                  accountPlaceholder={codeLoginPresentation.accountPlaceholder}
                  registrationHint={codeLoginPresentation.registrationHint}
                  loading={session.loading}
                  sendCodeLoading={session.sendCodeLoading}
                  sendCodeCountdown={session.sendCodeCountdown}
                  codeMaxLength={session.loginCodeMaxLength}
                  termsOfServiceUrl={session.termsOfServiceUrl}
                  privacyPolicyUrl={session.privacyPolicyUrl}
                  onAccountChange={session.setAccount}
                  onCodeChange={session.setCode}
                  onSendCode={() => void session.handleSendCode()}
                  onSubmit={() => void session.handleSubmit()}
                  onUnlockAutofill={session.clearLoginInputReadonly}
                />
              )}
              {tab === 'password' && (
                <LoginPasswordPanel
                  account={session.account}
                  password={session.password}
                  loading={session.loading}
                  showRegister={codeLoginPresentation.enabled}
                  termsOfServiceUrl={session.termsOfServiceUrl}
                  privacyPolicyUrl={session.privacyPolicyUrl}
                  onAccountChange={session.setAccount}
                  onPasswordChange={session.setPassword}
                  onSubmit={() => void session.handleSubmit()}
                  onRegister={() => selectTab('code')}
                  onForgotPassword={handleForgotPassword}
                  onUnlockAutofill={session.clearLoginInputReadonly}
                />
              )}
              {tab === 'wechat' && (
                <LoginWechatPanel
                  state={session.wechat.state}
                  enabled={wechatLoginEnabled}
                  termsOfServiceUrl={session.termsOfServiceUrl}
                  privacyPolicyUrl={session.privacyPolicyUrl}
                  onRefresh={() => void session.wechat.openWechatLogin()}
                />
              )}
            </div>
          </div>

          <LoginAltMethods
            current={tab}
            onSelect={selectTab}
            showWechat={wechatLoginEnabled}
            showCode={codeLoginPresentation.enabled}
            showPassword
          />
          </ConfigProvider>
        </section>
      </div>
      </div>
    </div>
  )
}
