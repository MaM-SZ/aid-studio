import { catalogs, type Translate } from '@/i18n/messages'
import type { CanvasPublicationState } from '@/types/canvas-api'
export function canvasPublicationStateLabel(
  state?: CanvasPublicationState,
  t: Translate = (key) => catalogs['zh-CN'][key],
): string {
  if (!state) return t('canvas.unpublished')
  if (state.visibility === 'ADMIN_OFFLINE') return t('canvas.offline')
  if (state.pendingId)
    return state.isPublic ? t('canvas.oldPending') : t('canvas.pending')
  if (state.reviewStatus === 'REJECTED')
    return state.isPublic ? t('canvas.oldRejected') : t('canvas.rejected')
  if (state.isPublic)
    return state.hasUnpublishedChanges ? t('canvas.unpublishedChanges') : t('canvas.public')
  return state.hasApprovedVersion ? t('canvas.withdrawn') : t('canvas.unpublished')
}
