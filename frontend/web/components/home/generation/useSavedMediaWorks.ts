import { useEffect, useState } from 'react'
import type { UserSavedMediaWork } from '@/types/generation-api'
import { apiErrorMessage } from '@/utils/apiError'
import { userSavedMediaWorks } from '@/utils/business/generation'

const SAVED_MEDIA_WORK = 'aid-saved-media-work'

export function announceSavedMediaWork(mediaType: UserSavedMediaWork['mediaType']) {
  window.dispatchEvent(new CustomEvent(SAVED_MEDIA_WORK, { detail: mediaType }))
}

type PageState = {
  token: string
  mediaType: UserSavedMediaWork['mediaType']
  query: string
  items: UserSavedMediaWork[]
  nextCursor?: string
  error?: string
}

export function useSavedMediaWorks(token: string, mediaType: UserSavedMediaWork['mediaType'], query: string, enabled = true) {
  const [page, setPage] = useState<PageState>()
  const [request, setRequest] = useState<{ token: string; mediaType: PageState['mediaType']; query: string; cursor?: string }>()
  const latest = page?.token === token && page.mediaType === mediaType && page.query === query ? page : undefined
  const currentRequest = request?.token === token && request.mediaType === mediaType && request.query === query ? request : undefined
  if (request && !currentRequest) setRequest(undefined)
  const cursor = currentRequest?.cursor
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (!token || !enabled) return
    function refresh(event: Event) {
      if ((event as CustomEvent).detail === mediaType) setRequest({ token, mediaType, query })
    }
    window.addEventListener(SAVED_MEDIA_WORK, refresh)
    return () => window.removeEventListener(SAVED_MEDIA_WORK, refresh)
  }, [token, mediaType, query, enabled])

  useEffect(() => {
    if (!token || !enabled) return
    let active = true
    setPending(true)
    void userSavedMediaWorks(mediaType, query, cursor).then(data => {
      if (!active) return
      setPage(previous => ({ token, mediaType, query, items: cursor ? [...(previous?.items ?? []), ...data.items] : data.items,
        nextCursor: data.nextCursor ?? undefined }))
    }).catch(error => {
      if (!active) return
      const failure = error as { code?: number; status?: number } | null | undefined
      const unavailable = failure?.code === 404 || failure?.status === 404
      setPage(previous => ({ token, mediaType, query, items: cursor ? previous?.items ?? [] : [], nextCursor: cursor,
        error: unavailable ? '当前环境的作品服务尚未部署，更新后端后即可使用' : apiErrorMessage(error, '作品加载失败') }))
    }).finally(() => { if (active) setPending(false) })
    return () => { active = false }
  }, [token, mediaType, query, enabled, currentRequest, cursor])

  return {
    items: latest?.items ?? [], error: latest?.error,
    loading: Boolean(token && enabled && (!latest || pending)), hasMore: Boolean(latest?.nextCursor),
    loadMore: () => setRequest({ token, mediaType, query, cursor: latest?.nextCursor }),
    retry: () => setRequest({ token, mediaType, query, cursor })
  }
}
