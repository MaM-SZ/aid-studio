'use client'

import { useHomeTheme } from '@/components/home/theme/HomeThemeProvider'
import { HOME_MEDIA } from '@/components/home/generation/homeMediaGeneration'
import '@/components/home/generation/home-media-generation.css'

const routeTitles = new Map([
  ['/', '首页'],
  [HOME_MEDIA.image.path, HOME_MEDIA.image.label],
  [HOME_MEDIA.video.path, HOME_MEDIA.video.label],
  ['/works', '我的作品'],
  ['/assets', '资产库']
])

export function HomeRouteSkeleton({ path }: { path: string }) {
  const theme = useHomeTheme()
  const title = routeTitles.get(path)
  const media = path === HOME_MEDIA.image.path || path === HOME_MEDIA.video.path

  return (
    <section className={`home-route-skeleton${media ? ' home-media-page home-media-page--loading' : ''}`} data-home-theme={theme}>
      <header className="home-media-heading">
        {title && <h1>{title}</h1>}
        <span className="home-route-skeleton__status" role="status">正在加载{path === '/' ? '首页' : `${title ?? ''}页面`}…</span>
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
