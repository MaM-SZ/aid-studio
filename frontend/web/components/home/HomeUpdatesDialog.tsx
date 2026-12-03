'use client'

import SiteLogo from '@/components/atoms/SiteLogo'
import { CloseOutlined, LeftOutlined } from '@ant-design/icons'
import Image from 'next/image'
import { useEffect, useId, useRef, useState } from 'react'
import type { UserNoticeDetail, UserNoticeListItem } from '~/types/business-api'
import { userNoticeDetail, userNoticeList } from '~/utils/businessApi'
import { isHomeCanvasLaunchAnnouncement } from '~/utils/homeAnnouncementBanners'
import { resolveMediaPlaybackUrl } from '~/utils/mediaFetch'
import { sanitizeDisplayHtml } from '~/utils/safeDisplayHtml'
import HomeCanvasTour from './HomeCanvasTour'
import './HomeUpdatesDialog.css'

const noticeTypeName = {
  system: '系统公告',
  activity: '活动公告',
  update: '更新公告',
}

function NoticeDate({ value }: { value?: string | null }) {
  if (!value) return null
  return <time>{value.slice(0, 10)}</time>
}

function NoticeDetail({ item }: { item: UserNoticeDetail }) {
  const [videoFailed, setVideoFailed] = useState(false)
  const [imageFailed, setImageFailed] = useState(false)
  const video = item.isVideo && !videoFailed ? resolveMediaPlaybackUrl(item.videoUrl ?? '') : ''
  const cover = !imageFailed ? resolveMediaPlaybackUrl(item.imageUrl ?? '') : ''
  const content = sanitizeDisplayHtml(item.content)
  const showTour = isHomeCanvasLaunchAnnouncement(item)
  return (
    <article className="home-updates-announcement">
      {video || cover ? (
        <div className="home-updates-media">
          {video ? (
            <video controls playsInline preload="metadata" poster={cover || undefined}
              src={video} aria-label={item.title} onError={() => setVideoFailed(true)} />
          ) : (
            <Image fill unoptimized sizes="(max-width: 740px) 100vw, 680px"
              src={cover} alt={item.title} onError={() => setImageFailed(true)} />
          )}
        </div>
      ) : null}
      <div className="home-updates-copy">
        <div className="home-updates-notice-meta">
          <span>{noticeTypeName[item.noticeType] ?? '公告'}</span>
          <NoticeDate value={item.publishTime} />
        </div>
        <h2>{item.title}</h2>
        {item.description ? <p className="home-updates-summary">{item.description}</p> : null}
        {content ? <div className="home-updates-notice-content" dangerouslySetInnerHTML={{ __html: content }} /> : null}
      </div>
      {showTour ? <HomeCanvasTour /> : null}
    </article>
  )
}

export default function HomeUpdatesDialog({ onDismiss }: { onDismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [page, setPage] = useState(1)
  const [list, setList] = useState<Awaited<ReturnType<typeof userNoticeList>> | null>(null)
  const [listError, setListError] = useState(false)
  const [listRetry, setListRetry] = useState(0)
  const [selected, setSelected] = useState<UserNoticeListItem | null>(null)
  const [detail, setDetail] = useState<UserNoticeDetail | null>(null)
  const [detailError, setDetailError] = useState(false)
  const [detailRetry, setDetailRetry] = useState(0)

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void userNoticeList(page, controller.signal).then(result => {
      if (!controller.signal.aborted) setList(result)
    }).catch(() => {
      if (!controller.signal.aborted) setListError(true)
    })
    return () => controller.abort()
  }, [page, listRetry])

  const selectedId = selected?.id
  useEffect(() => {
    if (selectedId == null) return
    const controller = new AbortController()
    void userNoticeDetail(selectedId, controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (String(result?.id) === String(selectedId)) setDetail(result)
      else setDetailError(true)
    }).catch(() => {
      if (!controller.signal.aborted) setDetailError(true)
    })
    return () => controller.abort()
  }, [selectedId, detailRetry])

  function openDetail(item: UserNoticeListItem) {
    setDetail(null)
    setDetailError(false)
    setSelected(item)
  }

  function changePage(next: number) {
    setList(null)
    setListError(false)
    setPage(next)
  }

  function close() {
    dialog.current?.close()
    onDismiss()
  }

  const showTour = detail != null && isHomeCanvasLaunchAnnouncement(detail)
  return (
    <dialog ref={dialog}
      className={showTour ? 'home-updates-dialog home-updates-dialog--tour' : 'home-updates-dialog'}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); close() }}>
      <header className="home-updates-header">
        <div>
          {selected ? (
            <button type="button" aria-label="返回公告列表" className="home-updates-icon" onClick={() => {
              setSelected(null)
              setDetail(null)
            }}>
              <LeftOutlined aria-hidden />
            </button>
          ) : <SiteLogo className="home-updates-mark" size={27} decorative />}
          <h2 id={titleId}>{selected ? '公告详情' : '最新公告'}</h2>
        </div>
        <button type="button" aria-label="关闭弹窗" className="home-updates-icon" onClick={close}>
          <CloseOutlined aria-hidden />
        </button>
      </header>

      <div className="home-updates-body">
        {selected ? (
          detail ? <NoticeDetail key={detail.id} item={detail} /> : (
            <div className="home-updates-copy" role="status">
              {detailError ? <>
                <p>无法读取公告，可能已下线。</p>
                <button type="button" className="home-updates-primary" onClick={() => {
                  setDetailError(false)
                  setDetailRetry(value => value + 1)
                }}>重试</button>
              </> : <p>正在读取公告…</p>}
            </div>
          )
        ) : list?.rows.length ? (
          <ul className="home-updates-notice-list">
            {list.rows.map(item => (
              <li key={item.id}>
                <button type="button" onClick={() => openDetail(item)}>
                  <span className="home-updates-notice-meta">
                    {item.isTop ? <span>置顶</span> : null}
                    <span>{noticeTypeName[item.noticeType] ?? '公告'}</span>
                    <NoticeDate value={item.publishTime} />
                  </span>
                  <strong>{item.title}</strong>
                  {item.description ? <span>{item.description}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="home-updates-copy" role="status">
            {listError ? <>
              <p>公告加载失败。</p>
              <button type="button" className="home-updates-primary" onClick={() => {
                setListError(false)
                setListRetry(value => value + 1)
              }}>重试</button>
            </> : <p>{list ? '暂无公告' : '正在加载公告…'}</p>}
          </div>
        )}
      </div>

      <footer className="home-updates-footer">
        {!selected && (page > 1 || list?.hasMore) ? (
          <nav className="home-updates-pagination" aria-label="公告分页">
            <button type="button" disabled={page <= 1 || (!list && !listError)}
              onClick={() => changePage(page - 1)}>上一页</button>
            <span>第 {page} 页</span>
            <button type="button" disabled={!list?.hasMore} onClick={() => changePage(page + 1)}>下一页</button>
          </nav>
        ) : null}
        <button type="button" className="home-updates-primary" onClick={close}>关闭</button>
      </footer>
    </dialog>
  )
}
