'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { GlobalOutlined, LinkOutlined, ShareAltOutlined } from '@ant-design/icons'
import { message } from 'antd'
import { lazy, Suspense, useState } from 'react'
import { StudioCanvasPopover } from '@/components/studio/canvas/StudioCanvasPopover'
import { StudioCanvasTooltip } from '@/components/studio/canvas/StudioCanvasTooltip'
import type { CanvasProjectWorkspaceRuntime } from '@/hooks/studio/useCanvasProjectWorkspace'
import { localizeRequestError } from '@/i18n/locale'
import { withAppBasePath } from '@/utils/appBasePath'
import { canvasShareCreate, canvasShareList } from '@/utils/business/canvas'
import { canvasAccessUncertaintyStore, createCanvasAccessLinkSafely } from '@/utils/canvas/canvasAccessCreation'
import { copyPlainText } from '@/utils/clipboard'
import './studio-publish-share.css'

const StudioCanvasPublicationModal = lazy(() => import('./StudioCanvasPublicationModal'))

/** 与协作面板「创建分享」的默认有效期一致。 */
const CANVAS_SHARE_VALID_DAYS = 7

export function StudioCanvasPublishShare({
  canvasRuntime
}: {
  canvasRuntime?: CanvasProjectWorkspaceRuntime | null
}) {
  const { t } = useUiLanguage()
  const [open, setOpen] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)
  const [sharing, setSharing] = useState(false)
  const canvasProjectId = canvasRuntime?.project ? String(canvasRuntime.project.projectId) : ''

  const publish = () => {
    setOpen(false)
    if (!canvasProjectId) {
      message.warning(t('share.saveToPublish'))
      return
    }
    if (canvasRuntime?.role !== 'OWNER') {
      message.warning(t('share.ownerPublish'))
      return
    }
    setPublishOpen(true)
  }

  const share = async () => {
    if (sharing) return
    if (!canvasProjectId) {
      message.warning(t('share.saveToShare'))
      return
    }
    if (canvasRuntime?.role !== 'OWNER') {
      message.warning(t('share.ownerShare'))
      return
    }
    if (canvasAccessUncertaintyStore.read(canvasProjectId, 'share')) {
      message.warning(t('share.checkPrevious'))
      return
    }
    setSharing(true)
    try {
      const result = await createCanvasAccessLinkSafely(
        async () => (await canvasShareList(canvasProjectId)).items || [],
        () => canvasShareCreate({ projectId: canvasProjectId, validDays: CANVAS_SHARE_VALID_DAYS })
      )
      if (result.status === 'created') {
        const token = result.value.shareToken || ''
        if (!token) {
          message.error(t('share.missingLink'))
          return
        }
        const link = `${window.location.origin}${withAppBasePath('/canvas/share')}#token=${encodeURIComponent(token)}`
        const copied = await copyPlainText(link)
        if (!copied) {
          message.error(t('share.copyFailed'))
          return
        }
        setOpen(false)
        message.success(t('share.copied'))
        return
      }
      if (result.status === 'uncertain') {
        canvasAccessUncertaintyStore.write(canvasProjectId, 'share', {
          beforeIds: result.beforeIds,
          newActiveIds: result.newActiveIds
        })
        message.warning(t('share.checkResult'))
        return
      }
      message.error(localizeRequestError(result.error, t, t('share.failed')))
    } finally {
      setSharing(false)
    }
  }

  const panel = (
    <section className="studio-publish-share" aria-label={t('share.title')}>
      <h2>{t('share.title')}</h2>
      <button type="button" className="studio-publish-share__action" onClick={publish}>
        <span className="studio-publish-share__icon" aria-hidden><GlobalOutlined /></span>
        <span>
          <strong>{t('share.showcase')}</strong>
          <small>{t('share.showcaseHint')}</small>
        </span>
      </button>
      <button type="button" className="studio-publish-share__action" disabled={sharing} onClick={() => void share()}>
        <span className="studio-publish-share__icon" aria-hidden><LinkOutlined /></span>
        <span>
          <strong>{t('share.link')}</strong>
          <small>{t('share.linkHint')}</small>
        </span>
      </button>
    </section>
  )

  return (
    <>
      <StudioCanvasTooltip title={t('share.title')} open={open ? false : undefined}>
        <StudioCanvasPopover
          open={open}
          onOpenChange={setOpen}
          trigger="click"
          placement="bottomRight"
          arrow={false}
          content={panel}
          classNames={{ root: 'studio-publish-share-popover' }}
        >
          <button
            type="button"
            className="studio-topbar__icon-trigger"
            aria-label={t('share.title')}
            aria-haspopup="dialog"
            aria-expanded={open}
          >
            <ShareAltOutlined />
          </button>
        </StudioCanvasPopover>
      </StudioCanvasTooltip>
      <Suspense fallback={null}>
        {canvasRuntime && <StudioCanvasPublicationModal
          open={publishOpen}
          runtime={canvasRuntime}
          onOpenChange={setPublishOpen}
          onSuccess={() => { void canvasRuntime?.refreshProject() }}
        />}
      </Suspense>
    </>
  )
}
