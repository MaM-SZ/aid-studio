'use client'

import { useHomeTheme } from '@/components/home/theme/HomeThemeProvider'
import { HOME_MEDIA } from '@/components/home/generation/homeMediaGeneration'
import { HomeLibraryCardSkeletons, HomeRecentSkeleton } from '@/components/home/HomeLoadingParts'
import { useUserStore } from '@/stores/user'
import '@/components/home/generation/home-media-generation.css'
import '@/components/home/home-ui-v4.css'
import './HomeRouteSkeleton.css'

const routeTitles = new Map([
  ['/', '首页'],
  [HOME_MEDIA.image.path, HOME_MEDIA.image.label],
  [HOME_MEDIA.video.path, HOME_MEDIA.video.label],
  ['/works', '我的作品'],
  ['/assets', '资产库']
])

export function HomeRouteSkeleton({ path }: { path: string }) {
  const theme = useHomeTheme()
  const signedIn = useUserStore(state => Boolean(state.token))
  const title = routeTitles.get(path)
  const media = path === HOME_MEDIA.image.path || path === HOME_MEDIA.video.path
  const status = <span className="home-route-skeleton__status" role="status">正在加载{path === '/' ? '首页' : `${title ?? ''}页面`}…</span>

  if (path === '/') {
    return (
      <section className="home-route-skeleton home-route-skeleton--index" data-home-theme={theme}>
        <div className="home-new-index home-ui-v4">
          <div className="home-composer-stage">
            <div className="home-hero-frame">
              <div className="home-title-row">
                {status}
                <span className="home-loading-block home-route-skeleton__mode" aria-hidden="true" />
              </div>
              <div className="home-composer-box" aria-hidden="true">
                <span className="home-loading-block home-route-skeleton__prompt" />
                <div className="home-route-skeleton__tools"><span className="home-loading-block" /><span className="home-loading-block" /></div>
              </div>
              <div className="home-composer-actions" aria-hidden="true">
                {Array.from({ length: 4 }, (_, index) => <div className="home-composer-action-card" key={index}><span className="home-loading-block" /></div>)}
              </div>
            </div>
          </div>
          <div className="home-page-wrap" aria-hidden="true">
            {signedIn && <HomeRecentSkeleton />}
            <section className="gallery-section">
              <header className="section-header">
                <h2 className="section-title">案例广场</h2><span className="home-loading-block home-route-skeleton__mode" />
              </header>
              <div className="home-route-skeleton__gallery">
                {Array.from({ length: 4 }, (_, index) => <span key={index} />)}
              </div>
            </section>
          </div>
        </div>
      </section>
    )
  }

  if (path === '/works' || path === '/assets') {
    const variant = path === '/assets' ? 'assets' : 'works'
    const assets = variant === 'assets'
    const library = `${variant}-library-figma`
    return (
      <section className={`home-route-skeleton home-new-sub-page ${variant}-page ${library}`} data-home-theme={theme}>
        <div className={`page-content ${library}__inner`}>
          <header className="works-lib-header"><h1 className="works-lib-header__title">{title}</h1>{status}</header>
          <div className={`works-lib-toolbar${assets ? ' assets-lib-toolbar' : ''}`} aria-hidden="true">
            <div className="works-lib-type-tabs">
              {Array.from({ length: assets ? 3 : 6 }, (_, index) => (
                <span className="works-lib-type-tabs__btn" key={index}>
                  {assets && <i className="home-loading-block home-route-skeleton__tab-icon" />}
                  <i className="home-loading-block home-route-skeleton__tab-line" />
                </span>
              ))}
            </div>
            <div className="works-lib-search"><span className="home-loading-block" /></div>
          </div>
          <div className={`works-lib-grid${assets ? '' : ' works-lib-grid--media'}`} aria-hidden="true">
            <HomeLibraryCardSkeletons count={4} variant={variant} addCard />
          </div>
        </div>
      </section>
    )
  }

  return (
    <section className={`home-route-skeleton${media ? ' home-media-page home-media-page--loading' : ' home-route-skeleton--generic'}`} data-home-theme={theme}>
      <header className="home-media-heading">
        {title && <h1>{title}</h1>}
        {status}
      </header>
      {media ? <MediaPlaceholder /> : (
        <div className="home-route-skeleton__cards" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => <span key={index} />)}
        </div>
      )}
    </section>
  )
}

function MediaPlaceholder() {
  return (
    <div className="home-media-columns" aria-hidden="true">
      <div className="home-media-history">
        <div className="home-media-panel-heading"><h2>最近任务</h2></div>
        <div className="home-media-history-skeleton">
          <span /><span /><span />
        </div>
      </div>
      <div className="home-media-workspace">
        <div className="home-media-result home-media-loading-result">
          <div className="home-media-loading-lines"><span /><span /></div>
        </div>
        <div className="home-media-loading-composer">
          <div className="home-media-loading-lines"><span /><span /></div>
        </div>
      </div>
    </div>
  )
}
