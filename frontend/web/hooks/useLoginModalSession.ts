'use client'

import { localizeRequestError } from '@/i18n/locale'
import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { message } from 'antd'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuthPublicConfig } from '@/hooks/useAuthPublicConfig'
import { useAuthSendCode } from '@/hooks/useAuthSendCode'
import { useWechatLogin } from '@/components/login/useWechatLogin'
import { ONBOARDING_PENDING_WELCOME_KEY } from '~/config/onboarding'
import { closeLoginModal, useLoginModalStore, type LoginModalTab } from '@/stores/loginModal'
import { useUserStore } from '@/stores/user'
import type { LoginData } from '~/types/business-api'
import { setAuthLoginChannel, type AuthLoginChannel } from '~/utils/authLoginChannel'
import { normalizeInviteCode, withLoginInviteCode } from '~/utils/authLoginInvite'
import { waitForLoginMinimumLoading } from '~/utils/loginSubmitTiming'
import {
  getCodeLoginPresentation,
  isValidCodeLoginTarget
} from '~/utils/authLoginMethods'
import { unlockAuthInputAutofill } from '~/utils/authUnlockAutofill'
import { authLogin } from '~/utils/businessApi'
import { loadTacScriptFallback } from '~/utils/tacAssets'
import { mapLoginDataToUser } from '~/utils/userProfile'

const LOGIN_SEND_CODE_COUNTDOWN_SCOPE = 'login-send-code'
const LOGIN_CAPTCHA_EL = '#login-captcha-box'
function markPendingWelcomeTour() {
  if (typeof window === 'undefined') return
  sessionStorage.setItem(ONBOARDING_PENDING_WELCOME_KEY, '1')
}

export function useLoginModalSession({ smsOnly = false }: { smsOnly?: boolean } = {}) {
  const { t } = useUiLanguage()
  const router = useRouter()
  const tab = useLoginModalStore((s) => s.tab)
  const inviteCode = useLoginModalStore((s) => s.inviteCode)
  const redirect = useLoginModalStore((s) => s.redirect)
  const setTab = useLoginModalStore((s) => s.setTab)

  const {
    wechatLoginEnabled,
    termsOfServiceUrl,
    privacyPolicyUrl,
    loadPublicConfig,
    getCodeMaxLength
  } = useAuthPublicConfig()

  const [account, setAccount] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const loadingRef = useRef(false)
  const readyRef = useRef(false)

  const authSend = useAuthSendCode({
    scene: 'login',
    countdownScope: LOGIN_SEND_CODE_COUNTDOWN_SCOPE,
    captchaBindEl: LOGIN_CAPTCHA_EL,
    account,
    inviteCode,
    smsOnly
  })

  const codeLoginPresentation = authSend.codeLoginPresentation
  const activeCodeLoginChannel = authSend.activeChannel
  const loginCodeMaxLength = activeCodeLoginChannel ? getCodeMaxLength(activeCodeLoginChannel) : 6

  const completeLoginRef = useRef<(data: LoginData, channel: AuthLoginChannel) => void>(() => {})

  const wechat = useWechatLogin({
    enabled: wechatLoginEnabled,
    getInviteCode: () => normalizeInviteCode(inviteCode),
    onLoginSuccess: (data) => completeLoginRef.current(data, 'wechat')
  })

  const completeLogin = useCallback(
    (data: LoginData, channel: AuthLoginChannel) => {
      setAuthLoginChannel(channel)
      const userStore = useUserStore.getState()
      userStore.login(mapLoginDataToUser(data, account.trim()), data.token)
      void useUserStore.getState().fetchProfile()
      markPendingWelcomeTour()
      message.success(t('auth.signedIn'), 2)
      const next = redirect && redirect !== '/' ? redirect : ''
      closeLoginModal()
      if (next) {
        setTimeout(() => router.replace(next), 0)
      }
    },
    [account, redirect, router, t]
  )
  useEffect(() => {
    completeLoginRef.current = completeLogin
  }, [completeLogin])

  const handleCodeLogin = useCallback(async (): Promise<{
    data: LoginData
    channel: AuthLoginChannel
  } | null> => {
    const loginType = activeCodeLoginChannel
    if (!loginType) return null
    const data = await authLogin(
      withLoginInviteCode(
        {
          loginType,
          account: account.trim(),
          code: code.trim()
        },
        normalizeInviteCode(inviteCode)
      )
    )
    return { data, channel: loginType }
  }, [account, activeCodeLoginChannel, code, inviteCode])

  const handlePasswordLogin = useCallback(async (): Promise<LoginData | null> => {
    const data = await authSend.withCaptchaToken((captchaToken) =>
      authLogin(
        {
          loginType: 'password',
          account: account.trim(),
          password
        },
        captchaToken || undefined
      )
    )
    return data
  }, [account, authSend, password])

  const handleSubmit = useCallback(async () => {
    if (loadingRef.current || authSend.isCaptchaOpening()) return
    if (tab === 'code') {
      if (!activeCodeLoginChannel) {
        message.error(t('auth.codeUnavailable'))
        return
      }
      if (!isValidCodeLoginTarget(account.trim(), activeCodeLoginChannel)) {
        message.error(t(activeCodeLoginChannel === 'sms' ? 'auth.badPhone' : 'auth.badEmail'))
        return
      }
    }
    const startedAt = Date.now()
    loadingRef.current = true
    setLoading(true)
    try {
      if (tab === 'code') {
        const result = await handleCodeLogin()
        if (!result) return
        await waitForLoginMinimumLoading(startedAt)
        completeLogin(result.data, result.channel)
      } else if (tab === 'password') {
        const data = await handlePasswordLogin()
        if (data) {
          await waitForLoginMinimumLoading(startedAt)
          completeLogin(data, 'password')
        }
      }
    } catch (e: unknown) {
      message.error(localizeRequestError(e, t, t('auth.failed')))
    } finally {
      loadingRef.current = false
      setLoading(false)
    }
  }, [account, activeCodeLoginChannel, authSend, completeLogin, handleCodeLogin, handlePasswordLogin, t, tab])

  useEffect(() => {
    void loadTacScriptFallback()
    let cancelled = false
    void loadPublicConfig().then((cfg) => {
      if (cancelled) return
      const codeEnabled = getCodeLoginPresentation(
        cfg?.login?.smsEnabled === true,
        !smsOnly && cfg?.login?.emailEnabled === true
      ).enabled
      const wechatEnabled = cfg?.login?.wechatEnabled === true
      const current = useLoginModalStore.getState().tab
      if (current === 'code' && !codeEnabled) {
        setTab(!smsOnly && wechatEnabled ? 'wechat' : 'password')
      } else if (current === 'wechat' && !wechatEnabled) {
        setTab(codeEnabled ? 'code' : 'password')
      }
      readyRef.current = true
      if (cfg?.login?.wechatEnabled === true && useLoginModalStore.getState().tab === 'wechat') {
        void wechat.openWechatLogin()
      }
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!readyRef.current) return
    if (tab === 'wechat' && wechatLoginEnabled) {
      void wechat.openWechatLogin()
      return
    }
    wechat.resetOnDisabled()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, wechatLoginEnabled])

  const selectTab = useCallback(
    (next: LoginModalTab) => {
      if (next === 'code' && !codeLoginPresentation.enabled) return
      if (next === 'wechat' && !wechatLoginEnabled) return
      setTab(next)
    },
    [codeLoginPresentation.enabled, setTab, wechatLoginEnabled]
  )

  return {
    tab,
    selectTab,
    account,
    setAccount,
    code,
    setCode,
    password,
    setPassword,
    loading: loading || authSend.captchaOpening,
    sendCodeLoading: authSend.sendCodeLoading,
    sendCodeCountdown: authSend.sendCodeCountdown,
    handleSendCode: authSend.handleSendCode,
    handleSubmit,
    clearLoginInputReadonly: unlockAuthInputAutofill,
    codeLoginPresentation,
    wechatLoginEnabled,
    wechat,
    loginCodeMaxLength,
    termsOfServiceUrl,
    privacyPolicyUrl
  }
}
