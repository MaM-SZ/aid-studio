'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { Dropdown } from 'antd'
import { DownOutlined, HomeOutlined, UserOutlined } from '@ant-design/icons'
import { useRouter } from 'next/navigation'
import SiteLogo from '@/components/atoms/SiteLogo'
import { openLoginModal } from '@/stores/loginModal'
import { StudioFreeThemeProvider } from '@/components/studio/theme/StudioFreeThemeProvider'
import './canvas-signed-out.css'

export function CanvasSignedOutView() {
  const { t } = useUiLanguage()
  const router = useRouter()

  return <StudioFreeThemeProvider enabled syncWithSiteTheme>
    <main className="studio-workspace studio-workspace--free canvas-signed-out h-dvh w-full" aria-label={t('studio.signedOutCanvas')}>
      <header className="studio-topbar">
        <div className="studio-topbar__left">
          <Dropdown trigger={['click']} placement="bottomLeft" menu={{
            className: 'studio-toolbar-more-menu studio-toolbar-more-menu--canvas',
            items: [{ key: 'home', label: t('nav.backHome'), icon: <HomeOutlined />, onClick: () => router.push('/') }]
          }}>
            <button type="button" className="studio-topbar__aid-trigger canvas-signed-out__home" aria-label={t('studio.projectMenu')}>
              <SiteLogo className="studio-topbar__aid-logo" size={36} />
              <DownOutlined className="studio-topbar__project-chevron" aria-hidden />
            </button>
          </Dropdown>
          <span className="studio-topbar__project-divider" aria-hidden />
          <span className="canvas-signed-out__title">{t('studio.canvas')}</span>
        </div>
        <div className="studio-topbar__right">
          <button type="button" className="canvas-signed-out__login" aria-label={t('studio.signInAccount')} onClick={() => openLoginModal({ tab: 'password', redirect: null })}>
            <UserOutlined aria-hidden /> <span>{t('auth.signIn')}</span>
          </button>
        </div>
      </header>
      <section className="canvas-signed-out__center" aria-live="polite">
        <p>{t('studio.signInRequired')}</p>
        <span>{t('studio.signedOutDescription')}</span>
      </section>
    </main>
  </StudioFreeThemeProvider>
}
