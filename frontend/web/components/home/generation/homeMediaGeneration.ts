import type { UserModelListItem } from '@/types/business-api'
import type { UserImageGenerationRequest, UserVideoGenerationRequest, UserSavedMediaWork } from '@/types/generation-api'
import type { StudioNodeData } from '@/types/studio'
import { canvasGenerationCapability } from '@/utils/studio/canvasGenerationModels'
import { studioCanvasImageParameters, studioCanvasImagePrompt, studioCanvasVideoParameters } from '@/utils/studio/studioCanvasGenerationParameters'

export type HomeMediaKind = 'image' | 'video'
export type HomeMediaOptions = NonNullable<StudioNodeData['generationOptions']>

export const HOME_MEDIA = {
  image: { label: '图片', path: '/images' },
  video: { label: '视频', path: '/videos' }
} as const

export function homeMediaTaskHref(kind: HomeMediaKind, taskId: string) {
  return `${HOME_MEDIA[kind].path}?${new URLSearchParams({ task: taskId })}`
}

export type SavedWorkReference = Pick<UserSavedMediaWork, 'id' | 'mediaType'>

export function homeMediaCapability(kind: HomeMediaKind, uploadId?: string, work?: SavedWorkReference) {
  if (kind === 'video' && work?.mediaType === 'VIDEO') return 'reference_to_video'
  return canvasGenerationCapability(kind, Boolean(uploadId || work))
}

export function buildHomeMediaRequest(
  kind: HomeMediaKind, prompt: string, modelName: string, clientRequestId: string,
  generationOptions: HomeMediaOptions, model?: UserModelListItem, referenceUploadId?: string, savedWork?: SavedWorkReference
): UserImageGenerationRequest | UserVideoGenerationRequest {
  const source = { data: { generationOptions } }
  const common = {
    clientRequestId, modelName, capabilityCode: homeMediaCapability(kind, referenceUploadId, savedWork),
    ...(referenceUploadId ? { referenceUploadId } : {}),
    ...(savedWork ? { savedWorkId: savedWork.id } : {})
  }
  if (kind === 'video') return { ...common, ...studioCanvasVideoParameters(source, prompt.trim(), model) }

  const settings = studioCanvasImageParameters(source, model)
  return {
    ...common,
    prompt: studioCanvasImagePrompt(source, prompt.trim()),
    size: settings.size,
    expectedImageCount: settings.expectedImageCount,
    parameters: settings.aspectRatio ? { aspectRatio: settings.aspectRatio } : undefined
  }
}

export function isHomeMediaTaskActive(status: string) {
  return ['PENDING', 'QUEUED', 'PROCESSING', 'WAIT_POLL', 'WAIT_CALLBACK'].includes(status)
}
