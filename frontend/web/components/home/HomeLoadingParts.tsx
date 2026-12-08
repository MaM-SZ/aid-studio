import './home-loading-parts.css'

/** 可放在作品或资产的实际网格中，沿用封面和信息区的尺寸。 */
export function HomeLibraryCardSkeletons({ label, count = 3, variant = 'works', addCard = false }: {
  label?: string
  count?: number
  variant?: 'works' | 'assets'
  addCard?: boolean
}) {
  return Array.from({ length: count }, (_, index) => (
    <div
      key={index}
      className={`works-lib-card home-library-skeleton-card${addCard && index === 0 ? ' home-library-skeleton-card--add' : ''}`}
      role={index === 0 && label ? 'status' : undefined}
      aria-label={index === 0 ? label : undefined}
      aria-hidden={index !== 0 || !label ? true : undefined}
    >
      <div className="works-lib-card__cover" />
      <div className="works-lib-card__body">
        <span className="home-loading-block" />
        {variant === 'assets' && <div className="home-library-skeleton-card__meta">
          <span className="home-loading-block" /><span className="home-loading-block" />
        </div>}
      </div>
    </div>
  ))
}

export function HomeRecentSkeleton() {
  return (
    <section className="home-recent-section home-recent-skeleton" aria-busy="true" aria-label="正在加载最近画布">
      <div className="home-recent-section__heading">
        <h2>最近画布</h2><span className="home-loading-block" aria-hidden="true" />
      </div>
      <div className="home-recent" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => <div key={index} className="home-recent-card home-recent-card--new" />)}
      </div>
    </section>
  )
}
