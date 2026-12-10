'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { DEFAULT_SITE_NAME } from '@/config/siteBrand'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSiteBrand } from '~/composables/useAuthPublicConfig'
import { getAidPortalRoot } from '~/utils/portalRoot'
import { AppLoadingIndicator } from './AppLoadingIndicator'
import './page-loading-overlay.css'

/** 复用跨流程导航的视觉，避免页面 transform 限制全屏遮罩。 */
export function PageLoadingOverlay({ label }: { label?: string }) {
  const { t } = useUiLanguage()
  const { name } = useSiteBrand()
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  if (!mounted) return null

  const portalRoot = getAidPortalRoot()
  if (!portalRoot) return null

  return createPortal(<RouteLoadingScreen label={label ?? t('common.pageLoading')} brand={name} />, portalRoot)
}

/** 新版分支的所有路由共用同一加载视觉，不按来源或目标路径切回旧版。 */
export function RouteLoadingScreen({ label, brand }: { label: string; brand?: string }) {
  return (
    <div className="route-overlay aid-loading-screen" role="status" aria-live="polite" aria-label={label}>
      <AppLoadingIndicator label={label} brand={brand || DEFAULT_SITE_NAME} />
    </div>
  )
}
