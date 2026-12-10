'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import type { UiLanguage } from '@/i18n/locale'
import type { Translate } from '@/i18n/messages'
import { LanguageSelect } from '@/i18n/LanguageSelect'

/* eslint-disable @next/next/no-img-element -- 用户头像来自运行时账户资料。 */

import {
  BgColorsOutlined,
  BellOutlined,
  CreditCardOutlined,
  FolderOpenOutlined,
  LogoutOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  UserOutlined,
  WalletOutlined
} from '@ant-design/icons'
import { Modal } from 'antd'
import { useRouter } from 'next/navigation'
import { useState, type RefObject } from 'react'
import defaultAvatarRaw from '@/assets/img/home/Group-avtor.svg'
import { StudioCanvasPopover } from '@/components/studio/canvas/StudioCanvasPopover'
import { useStudioFreeTheme } from '@/components/studio/theme/StudioFreeThemeProvider'
import type { CanvasProjectWorkspaceRuntime } from '@/hooks/studio/useCanvasProjectWorkspace'
import { openAccountSettings } from '@/stores/accountSettings'
import { useUserStore } from '@/stores/user'
import { assetUrl } from '@/utils/assetUrl'
import './studio-user-menu.css'
import { useStudioSkillWorkspace } from '@/components/studio/skills/StudioSkillWorkspaceProvider'
import { StudioIconGlyph } from '@/components/studio/theme/StudioIconGlyph'
import { useStudioNotifications, useUnreadStudioNotifications } from '@/hooks/studio/useStudioNotifications'
import { NotificationBadge } from '@/components/common/NotificationBadge'
import { StudioCanvasTooltip } from '@/components/studio/canvas/StudioCanvasTooltip'

function userDisplayName(user: ReturnType<typeof useUserStore.getState>['user'], t: Translate) {
  return user?.nickName?.trim() || user?.username?.trim() || user?.email?.trim() || (user?.id ? t('account.userId', { id: user.id }) : t('common.user'))
}

function expiryText(t: Translate, language: UiLanguage, value?: string | null) {
  if (!value) return t('account.currentBenefits')
  const date = new Date(value.replace(/-/g, '/'))
  return t('account.validUntil', {
    date: Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(language),
  })
}

export function StudioUserMenu({
  canvasRuntime,
  triggerRef,
  onOpenCollaboration
}: {
  canvasRuntime?: CanvasProjectWorkspaceRuntime | null
  triggerRef: RefObject<HTMLButtonElement | null>
  onOpenCollaboration: () => void
}) {
  const { language, t } = useUiLanguage()
  const router = useRouter()
  const user = useUserStore((state) => state.user)
  const { theme, isAutomatic, toggleTheme } = useStudioFreeTheme()
  const [open, setOpen] = useState(false)
  const skills = useStudioSkillWorkspace()
  const notifications = useStudioNotifications()
  const unreadCount = useUnreadStudioNotifications()
  const avatarUrl = user?.avatar?.trim() || assetUrl(defaultAvatarRaw)
  const name = userDisplayName(user, t)
  const accountLabel = user?.email?.trim() || user?.username?.trim() || (user?.id ? `ID ${user.id}` : t('account.signedIn'))
  const currentThemeName = t(theme === 'opal' ? 'account.lightTheme' : 'account.darkTheme')
  const themeName = isAutomatic ? t('account.automaticTheme', { theme: currentThemeName }) : currentThemeName
  const onlineCount = canvasRuntime?.collaboration?.onlineUsers?.length || 0

  const closeThen = (action: () => void) => {
    setOpen(false)
    action()
  }

  const logout = () => {
    setOpen(false)
    Modal.confirm({
      className: 'create-flow-modal',
      title: t('common.confirmSignOut'),
      content: t('common.signOutDescription'),
      okText: t('common.signOut'),
      cancelText: t('common.cancel'),
      centered: true,
      onOk: () => {
        useUserStore.getState().logout()
        router.push('/')
      }
    })
  }

  const panel = (
    <section className="studio-user-menu" aria-label={t('account.menu')}>
      <header className="studio-user-menu__profile">
        <span className="studio-user-menu__avatar studio-user-menu__avatar--large" aria-hidden="true">
          <img src={avatarUrl} alt="" />
        </span>
        <span className="studio-user-menu__identity">
          <strong title={name}>{name}</strong>
          <small title={accountLabel}>{accountLabel}</small>
        </span>
        <button
          type="button"
          className="studio-user-menu__account-shortcut"
          onClick={() => closeThen(() => openAccountSettings())}
        >
          {t('account.settings')}
        </button>
      </header>

      <div className="studio-user-menu__benefits">
        <span>
          <small>{t('account.benefits')}</small>
          <strong>{user?.memberLevelName?.trim() || t('account.free')}</strong>
          <em>{expiryText(t, language, user?.memberExpireTime)}</em>
        </span>
        <span>
          <small>{t('account.balance')}</small>
          <strong>{Number(user?.balance ?? 0).toLocaleString(language)}</strong>
          <button type="button" onClick={() => closeThen(() => window.dispatchEvent(new Event('open-recharge-modal')))}>{t('account.recharge')}</button>
        </span>
      </div>

      <LanguageSelect />
      <nav className="studio-user-menu__list" aria-label={t('account.functions')}>
        <StudioCanvasTooltip title={!notifications.connected ? t('account.notificationUnavailable') : t('account.notificationTooltip')}>
          <button type="button" disabled={!notifications.connected} onClick={() => closeThen(notifications.client.open)}>
            <span className="studio-user-menu__item-icon" aria-hidden><BellOutlined /></span><span className="studio-user-menu__item-copy"><strong>{t('account.notifications')}</strong><small>{t('account.notificationDetail')}</small></span>
            <NotificationBadge count={unreadCount} />
          </button>
        </StudioCanvasTooltip>
        {skills ? <button type="button" onClick={() => closeThen(skills.openManager)}><span className="studio-user-menu__item-icon" aria-hidden><StudioIconGlyph name="skill" /></span><span className="studio-user-menu__item-copy"><strong>{t('account.skills')}</strong><small>{t('account.skillsDetail')}</small></span></button> : null}
        {canvasRuntime?.project ? (
          <button type="button" onClick={() => closeThen(onOpenCollaboration)}>
            <span className="studio-user-menu__item-icon" aria-hidden><TeamOutlined /></span><span className="studio-user-menu__item-copy"><strong>{t('account.collaboration')}</strong><small>{t('account.collaborationDetail')}</small></span>
            {onlineCount ? <em>{onlineCount}</em> : null}
          </button>
        ) : null}
        <button type="button" onClick={() => closeThen(() => openAccountSettings())}>
          <span className="studio-user-menu__item-icon" aria-hidden><UserOutlined /></span><span className="studio-user-menu__item-copy"><strong>{t('account.profile')}</strong><small>{t('account.security')}</small></span>
        </button>
        <button type="button" onClick={() => closeThen(() => router.push('/works?tab=canvas&from=studio'))}>
          <span className="studio-user-menu__item-icon" aria-hidden><FolderOpenOutlined /></span><span className="studio-user-menu__item-copy"><strong>{t('nav.works')}</strong><small>{t('account.projectsDetail')}</small></span>
        </button>
        <button type="button" onClick={() => closeThen(() => router.push('/billing'))}>
          <span className="studio-user-menu__item-icon" aria-hidden><CreditCardOutlined /></span><span className="studio-user-menu__item-copy"><strong>{t('nav.billing')}</strong><small>{t('account.billingDetail')}</small></span>
        </button>
        <button type="button" onClick={toggleTheme}>
          <span className="studio-user-menu__item-icon" aria-hidden><BgColorsOutlined /></span><span className="studio-user-menu__item-copy"><strong>{t('account.theme')}</strong><small>{themeName}</small></span>
          <i aria-hidden>{theme === 'opal' ? t('account.light') : t('account.dark')}</i>
        </button>
        <button type="button" onClick={() => closeThen(() => openAccountSettings('sessions'))}>
          <span className="studio-user-menu__item-icon" aria-hidden><SafetyCertificateOutlined /></span><span className="studio-user-menu__item-copy"><strong>{t('account.devices')}</strong><small>{t('account.sessions')}</small></span>
        </button>
        <button type="button" onClick={() => closeThen(() => window.dispatchEvent(new Event('open-recharge-modal')))}>
          <span className="studio-user-menu__item-icon" aria-hidden><WalletOutlined /></span><span className="studio-user-menu__item-copy"><strong>{t('nav.topUp')}</strong><small>{t('account.topUpDetail')}</small></span>
        </button>
        <button type="button" className="studio-user-menu__logout" onClick={logout}>
          <span className="studio-user-menu__item-icon" aria-hidden><LogoutOutlined /></span><span className="studio-user-menu__item-copy"><strong>{t('common.signOut')}</strong></span>
        </button>
      </nav>
    </section>
  )

  return (
    <StudioCanvasPopover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement="bottomRight"
      arrow={false}
      content={panel}
      classNames={{ root: 'studio-user-menu-popover' }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="studio-topbar__avatar-trigger"
        aria-label={t('account.openMenu')}
        aria-description={unreadCount > 0 ? t('common.unread', { count: unreadCount }) : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className="studio-user-menu__avatar" aria-hidden="true"><img src={avatarUrl} alt="" /></span>
        <NotificationBadge count={unreadCount} dot />
      </button>
    </StudioCanvasPopover>
  )
}
