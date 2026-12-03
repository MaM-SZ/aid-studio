'use client'

/* eslint-disable @next/next/no-img-element -- Generated OSS images are runtime URLs. */
import { DownloadOutlined, FullscreenExitOutlined, PictureOutlined } from '@ant-design/icons'
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react'
import type { CanvasImageGalleryResult } from '@/utils/canvas/canvasImageGallery'

export function StudioImageResultGallery({
  results, mainResultId, title, collapsed, canEdit, selectingResultId,
  onCollapse, onExpand, onSelect, onSelectMain, onDownload, onPreview, onMainIntrinsicSize
}: {
  results: CanvasImageGalleryResult[]
  mainResultId?: string
  title: string
  collapsed: boolean
  canEdit: boolean
  selectingResultId: string | null
  onCollapse: () => void
  onExpand: () => void
  onSelect: () => void
  onSelectMain: (resultId: string) => void
  onDownload: (result: CanvasImageGalleryResult) => void
  onPreview: (result: CanvasImageGalleryResult) => void
  onMainIntrinsicSize?: (width: number, height: number) => void
}) {
  const mainIndex = Math.max(0, results.findIndex(result => result.resultId === mainResultId))
  const main = results[mainIndex]
  const mainImage = useRef<HTMLImageElement>(null)
  const toggleButton = useRef<HTMLButtonElement>(null)
  const restoreToggleFocus = useRef(false)
  const columns = Math.ceil(Math.sqrt(results.length))
  const rows = Math.ceil(results.length / columns)

  useEffect(() => {
    const image = mainImage.current
    if (image?.naturalWidth) onMainIntrinsicSize?.(image.naturalWidth, image.naturalHeight)
  }, [main?.resultUrl, onMainIntrinsicSize])

  useLayoutEffect(() => {
    if (!restoreToggleFocus.current) return
    restoreToggleFocus.current = false
    toggleButton.current?.focus({ preventScroll: true })
  }, [collapsed])

  if (!main) return null

  return (
    <div
      className={`studio-image-gallery studio-image-gallery--${collapsed ? 'collapsed' : 'expanded'}`}
      style={{ '--gallery-columns': columns, '--gallery-rows': rows } as CSSProperties}
      onClick={onSelect}
    >
      {results.map((result, index) => {
        const primary = result.resultId === main.resultId
        const covered = collapsed && !primary
        // Keep every result in the stack. Distribute the offsets within a compact footprint.
        const depth = primary ? 0 : index + (index < mainIndex ? 1 : 0)
        const spread = Math.min(depth, depth * 3 / Math.max(1, results.length - 1))
        return (
          <div
            className={`studio-image-gallery__tile${primary ? ' is-primary' : ''}`}
            key={result.resultId}
            aria-hidden={covered || undefined}
            style={{
              '--gallery-column': index % columns,
              '--gallery-row': Math.floor(index / columns),
              '--gallery-depth': depth,
              '--gallery-spread': spread
            } as CSSProperties}
          >
            <img
              ref={primary ? mainImage : undefined}
              data-studio-source-image={primary ? 'true' : undefined}
              src={result.resultUrl}
              alt={covered ? '' : collapsed ? `${title}主图` : `${title}第${index + 1}张${primary ? '，主图' : ''}`}
              draggable={false}
              loading={primary || collapsed ? 'eager' : 'lazy'}
              decoding="async"
              onLoad={primary ? (event) => onMainIntrinsicSize?.(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight) : undefined}
              onDoubleClick={(event) => { event.stopPropagation(); onPreview(result) }}
            />
            {!collapsed && primary ? <span className="studio-image-gallery__primary-label">主图</span> : null}
            {!collapsed ? (
              <div className="studio-image-gallery__actions nodrag">
                <button type="button" aria-label={`下载第${index + 1}张图片`} onClick={(event) => { event.stopPropagation(); onDownload(result) }}><DownloadOutlined aria-hidden="true" /><span>下载</span></button>
                {primary ? (
                  <button ref={toggleButton} type="button" aria-label="收起多图结果" onClick={(event) => {
                    event.stopPropagation()
                    restoreToggleFocus.current = event.detail === 0
                    onSelect()
                    onCollapse()
                  }}><FullscreenExitOutlined aria-hidden="true" /><span>收起</span></button>
                ) : canEdit ? (
                  <button type="button" aria-label={`将第${index + 1}张设为主图`} disabled={selectingResultId !== null} onClick={(event) => { event.stopPropagation(); onSelect(); onSelectMain(result.resultId) }}>
                    {selectingResultId === result.resultId ? '设置中…' : '设为主图'}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        )
      })}
      {collapsed ? (
        <button ref={toggleButton} type="button" className="studio-image-gallery__count nodrag" aria-label={`展开${results.length}张生成图片`} onClick={(event) => {
          event.stopPropagation()
          restoreToggleFocus.current = event.detail === 0
          onSelect()
          onExpand()
        }}>
          <PictureOutlined aria-hidden="true" /> {results.length}张
        </button>
      ) : null}
    </div>
  )
}
