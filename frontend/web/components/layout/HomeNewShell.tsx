'use client'

import { HtmlShellClass } from '@/components/app/HtmlShellClass'
import { useRouteNavigation } from '~/hooks/useRouteNavigation'
import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { AppSidebar } from './AppSidebar'
import { useHomeShellCreateModal } from '~/composables/useHomeShellCreateModal'
import { HomeRouteSkeleton } from './HomeRouteSkeleton'
import { HomeThemeProvider } from '~/components/home/theme/HomeThemeProvider'
import { useV10Theme } from '~/utils/v10ThemePreference'
import '~/components/home/theme/home-theme.css'
import './HomeNewShell.css'

const CreateFirstStepModal = dynamic(() => import('~/components/steps/CreateFirstStepModal'), { ssr: false })

function routePath(href: string) {
  return href.split(/[?#]/, 1)[0].replace(/\/$/, '') || '/'
}

const ROUTE_SKELETON_DELAY_MS = 120

/**
 * home-new 壳层（原 layouts/home-new.vue）：
 * 左侧固定侧栏 + 右侧滚动主区，承载充值弹窗 / 用户菜单 / 创建作品弹窗。
 */
export function HomeNewShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? ''
  const currentPath = routePath(pathname)
  const { navigate, isPending: navigationPending, pendingHref } = useRouteNavigation()
  const pendingPath = pendingHref ? routePath(pendingHref) : undefined
  const changingPage = Boolean(pendingPath && pendingPath !== currentPath)
  const [slowNavigation, setSlowNavigation] = useState(false)
  useEffect(() => {
    if (!changingPage) return
    const timer = window.setTimeout(() => setSlowNavigation(true), ROUTE_SKELETON_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [changingPage])
  if (!changingPage && slowNavigation) setSlowNavigation(false)
  const showPending = changingPage && slowNavigation
  const homeCreateModal = useHomeShellCreateModal()
  const createOpen = homeCreateModal.showCreateFirstStepModal
  const [createReady, setCreateReady] = useState(false)
  useEffect(() => {
    if (createOpen) setCreateReady(true)
  }, [createOpen])
  const homeTheme = useV10Theme()
  const isGalleryRoute = currentPath === '/'

  return (
    <div
      className={`home-layout-root${isGalleryRoute ? ' home-ui-v4-shell' : ''}`}
      data-home-theme={isGalleryRoute ? homeTheme : undefined}
    >
      <HtmlShellClass classes="home-page-shell app-shell-create layout-home-new" />
      <div className="home-new-page">
        <AppSidebar navigate={navigate} />

        <div className="home-new-main-wrap">
          <main className="home-new-main">
            <div className="home-route-transition-host">
              <HomeThemeProvider theme={homeTheme}>
                <div key={currentPath} className="home-main-route" hidden={showPending} aria-busy={navigationPending}>
                  {/* 共用边界同时承接依赖 useSearchParams 的页面在静态导出时的回退。 */}
                  <Suspense fallback={<HomeRouteSkeleton path={currentPath} />}>{children}</Suspense>
                </div>
                {showPending && pendingPath && <HomeRouteSkeleton path={pendingPath} />}
              </HomeThemeProvider>
            </div>
          </main>
        </div>
      </div>

      {createReady ? <CreateFirstStepModal
        open={createOpen}
        confirmLoading={homeCreateModal.createConfirmLoading}
        title={homeCreateModal.creationTitleDraft}
        projectType={homeCreateModal.creationProjectTypeDraft}
        syncProjectTypeFromParent={homeCreateModal.syncProjectTypeFromParent}
        hideProjectType={homeCreateModal.hideProjectType}
        aspectRatio={homeCreateModal.creationGlobalSettingDraft.aspectRatio}
        scriptType={homeCreateModal.creationGlobalSettingDraft.scriptType}
        modelStrategy={homeCreateModal.creationGlobalSettingDraft.modelStrategy}
        creationMode={homeCreateModal.creationGlobalSettingDraft.creationMode}
        modelValue={homeCreateModal.creationGlobalSettingDraft}
        onOpenChange={homeCreateModal.setShowCreateFirstStepModal}
        onTitleChange={homeCreateModal.setCreationTitleDraft}
        onProjectTypeChange={homeCreateModal.setCreationProjectTypeDraft}
        onAspectRatioChange={(v) => homeCreateModal.updateGlobalSettingDraftField('aspectRatio', v)}
        onScriptTypeChange={(v) => homeCreateModal.updateGlobalSettingDraftField('scriptType', v)}
        onModelStrategyChange={(v) => homeCreateModal.updateGlobalSettingDraftField('modelStrategy', v)}
        onCreationModeChange={(v) => homeCreateModal.updateGlobalSettingDraftField('creationMode', v)}
        onModelValueChange={homeCreateModal.patchGlobalSettingDraftStyle}
        onConfirm={() => homeCreateModal.handleCreateConfirm()}
      /> : null}
    </div>
  )
}

export default HomeNewShell
