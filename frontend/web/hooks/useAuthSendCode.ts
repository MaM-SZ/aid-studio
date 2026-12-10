'use client'

import { localizeRequestError } from '@/i18n/locale'
import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { message } from 'antd'
import { useCallback, useEffect, useRef, useState } from 'react'
import { usePersistedCountdown } from '@/components/login/usePersistedCountdown'
import { useAuthPublicConfig } from '@/hooks/useAuthPublicConfig'
import { useBehaviorCaptcha } from '@/hooks/useBehaviorCaptcha'
import {
  getCodeLoginPresentation,
  isValidCodeLoginTarget,
  resolveCodeLoginChannel
} from '~/utils/authLoginMethods'
import { authSendCode } from '~/utils/businessApi'
import { clearPendingCaptchaToken, setPendingCaptchaToken } from '~/utils/captchaToken'
import { normalizeInviteCode } from '~/utils/authLoginInvite'

export type AuthSendCodeScene = 'login' | 'reset'

export interface UseAuthSendCodeOptions {
  scene: AuthSendCodeScene
  countdownScope: string
  captchaBindEl: string
  account: string
  /** 仅 login 场景携带 */
  inviteCode?: string
  smsOnly?: boolean
}

/**
 * 登录 / 找回密码共用：行为验证码 + 发码 + 持久倒计时。
 * 页面只负责传入 account / scene，不复制发码流程。
 */
export function useAuthSendCode({
  scene,
  countdownScope,
  captchaBindEl,
  account,
  inviteCode = '',
  smsOnly = false
}: UseAuthSendCodeOptions) {
  const { t } = useUiLanguage()
  const {
    captchaEnabled,
    captchaType,
    smsLoginEnabled,
    emailLoginEnabled,
    getSendCodeIntervalSeconds
  } = useAuthPublicConfig()

  const {
    opening: captchaOpening,
    isOpening: isCaptchaOpening,
    openBehaviorCaptcha,
    destroyActive: destroyCaptcha
  } = useBehaviorCaptcha()

  const countdown = usePersistedCountdown(countdownScope)
  const [sendCodeLoading, setSendCodeLoading] = useState(false)
  const sendCodeLoadingRef = useRef(false)

  const emailEnabled = !smsOnly && emailLoginEnabled
  const codeLoginPresentation = {
    ...getCodeLoginPresentation(smsLoginEnabled, emailEnabled),
    accountPlaceholder: t(smsLoginEnabled
      ? (emailEnabled ? 'auth.enterAccount' : 'auth.enterPhone')
      : (emailEnabled ? 'auth.enterEmail' : 'auth.enterAnyAccount')),
    registrationHint: smsLoginEnabled
      ? t(emailEnabled ? 'auth.hintBoth' : 'auth.hintSms')
      : emailEnabled ? t('auth.hintEmail') : '',
  }
  const activeChannel = resolveCodeLoginChannel(account.trim(), smsLoginEnabled, !smsOnly && emailLoginEnabled)

  useEffect(() => {
    countdown.restore(account.trim())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, scene])

  useEffect(() => {
    return () => {
      countdown.stop()
      destroyCaptcha()
      clearPendingCaptchaToken()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const withCaptchaToken = useCallback(
    async <T,>(action: (captchaToken: string) => Promise<T>): Promise<T | null> => {
      if (!captchaEnabled) return action('')
      if (isCaptchaOpening()) return null
      let result: T | null = null
      const captchaResult = await openBehaviorCaptcha({
        bindEl: captchaBindEl,
        captchaType,
        onSuccess: async (token) => {
          setPendingCaptchaToken(token)
          result = await action(token)
        }
      })
      if (captchaResult.error) throw captchaResult.error
      if (!captchaResult.ok) return null
      return result
    },
    [captchaBindEl, captchaEnabled, captchaType, isCaptchaOpening, openBehaviorCaptcha]
  )

  const handleSendCode = useCallback(async () => {
    if (sendCodeLoadingRef.current || countdown.remaining > 0 || isCaptchaOpening()) return
    const target = account.trim()
    const channel = activeChannel
    if (!channel) {
      message.error(t('auth.codeUnavailable'))
      return
    }
    if (!target) {
      message.error(codeLoginPresentation.accountPlaceholder)
      return
    }
    if (!isValidCodeLoginTarget(target, channel)) {
      message.error(channel === 'sms' ? t('auth.badPhone') : t('auth.badEmail'))
      return
    }

    sendCodeLoadingRef.current = true
    setSendCodeLoading(true)
    try {
      const sent = await withCaptchaToken(async (captchaToken) => {
        await authSendCode(
          {
            target,
            codeType: channel,
            scene,
            inviteCode: scene === 'login' ? normalizeInviteCode(inviteCode) : undefined
          },
          captchaToken || undefined
        )
        return true
      })
      if (!sent) return
      message.success(t('auth.codeSent'))
      countdown.start(target, getSendCodeIntervalSeconds(channel))
    } catch (e: unknown) {
      message.error(localizeRequestError(e, t, t('auth.sendFailed')))
    } finally {
      sendCodeLoadingRef.current = false
      setSendCodeLoading(false)
    }
  }, [
    account,
    activeChannel,
    codeLoginPresentation.accountPlaceholder,
    countdown,
    getSendCodeIntervalSeconds,
    inviteCode,
    isCaptchaOpening,
    scene,
    t,
    withCaptchaToken
  ])

  return {
    activeChannel,
    codeLoginPresentation,
    sendCodeLoading: sendCodeLoading || captchaOpening,
    sendCodeCountdown: countdown.remaining,
    handleSendCode,
    withCaptchaToken,
    isCaptchaOpening,
    captchaOpening,
    destroyCaptcha
  }
}
