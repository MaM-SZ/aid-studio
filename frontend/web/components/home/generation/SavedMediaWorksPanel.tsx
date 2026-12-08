'use client'

import { Button, Empty, Image, Spin } from 'antd'
import { useRef, useState } from 'react'
import WorksLibraryAddCard from '@/components/home/WorksLibraryAddCard'
import { HomeLibraryCardSkeletons } from '@/components/home/HomeLoadingParts'
import { openLoginModal } from '@/stores/loginModal'
import { useUserStore } from '@/stores/user'
import { apiErrorMessage } from '@/utils/apiError'
import { ossRemoteUploadSingle } from '@/utils/business/asset'
import { checkFileAgainstUploadLimits } from '@/utils/uploadLimitCheck'
import { loadPublicConfig } from '~/composables/useAuthPublicConfig'
import type { HomeMediaKind } from './homeMediaGeneration'
import { announceSavedMediaWork, useSavedMediaWorks } from './useSavedMediaWorks'

export function SavedMediaWorksPanel({ kind, query, onUploaded }: {
  kind: HomeMediaKind
  query: string
  onUploaded?: () => void
}) {
  const token = useUserStore(state => state.token)
  const mediaType = kind === 'image' ? 'IMAGE' : 'VIDEO'
  const works = useSavedMediaWorks(token || '', mediaType, query.trim())
  const typeLabel = kind === 'image' ? '图片' : '视频'
  const fileInput = useRef<HTMLInputElement>(null)
  const uploadPending = useRef(false)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState('')

  function openFilePicker() {
    if (!token) {
      openLoginModal({ redirect: `/works?tab=${kind}` })
      return
    }
    fileInput.current?.click()
  }

  async function uploadFile(file?: File) {
    if (!file || !token || works.loading || works.error || uploadPending.current) return
    uploadPending.current = true
    setUploading(true)
    setUploadError('')
    const sameAccount = () => useUserStore.getState().token === token
    try {
      const config = await loadPublicConfig()
      if (!sameAccount()) return
      const check = checkFileAgainstUploadLimits(file, config?.upload)
      if (!check.ok) throw new Error(check.message)
      const { savedMediaWork } = await ossRemoteUploadSingle(file, undefined, undefined, { savedMediaType: mediaType })
      if (!sameAccount()) return
      if (!savedMediaWork?.id || savedMediaWork.mediaType !== mediaType) {
        throw new Error('未收到作品保存回执，请确认后端版本后重试')
      }
      if (fileInput.current) onUploaded?.()
      announceSavedMediaWork(mediaType)
    } catch (error) {
      if (sameAccount() && fileInput.current) setUploadError(apiErrorMessage(error, `${typeLabel}上传失败`))
    } finally {
      uploadPending.current = false
      if (fileInput.current) setUploading(false)
    }
  }

  return <section aria-label={`已保存的${typeLabel}`} aria-busy={works.loading || uploading}>
    <input ref={fileInput} type="file" accept={`${kind}/*`} hidden onChange={event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      void uploadFile(file)
    }} />
    <Image.PreviewGroup>
      <div className="works-lib-grid works-lib-grid--media">
        <WorksLibraryAddCard label={uploading ? '上传中…' : `新建${typeLabel}`} hint="上传本地素材"
          disabled={uploading || works.loading || Boolean(works.error)} onClick={openFilePicker} />
        {works.loading && !works.items.length && <HomeLibraryCardSkeletons label="正在加载作品" />}
        {works.items.map(work => <article className="works-lib-card" key={work.id}>
          <div className="works-lib-card__cover">
            {kind === 'image' ? <Image src={work.url} alt={work.title} />
              : <video src={work.url} aria-label={work.title} playsInline controls preload="metadata" />}
          </div>
          <div className="works-lib-card__body"><div className="works-lib-card__title" title={work.title}>{work.title}</div></div>
        </article>)}
      </div>
    </Image.PreviewGroup>
    {works.loading && works.items.length > 0 && <Spin aria-label="正在加载更多作品" />}
    {!works.loading && works.error && <p role="alert">{works.error} <Button type="link" onClick={works.retry}>重试</Button></p>}
    {uploadError && <p role="alert">{uploadError}</p>}
    {!works.loading && !works.error && works.hasMore && <Button onClick={works.loadMore}>加载更多</Button>}
    {!works.loading && !works.error && !works.items.length && query.trim() && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
      description="没有找到匹配的作品" />}
  </section>
}
