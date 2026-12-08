import type { UserModelListItem } from '@/types/business-api'
import type { UserGenerationTask, UserImageGenerationRequest, UserVideoGenerationRequest, UserSavedMediaWork } from '@/types/generation-api'
import type { StudioNodeData } from '@/types/studio'
import { canvasGenerationCapability } from '@/utils/studio/canvasGenerationModels'
import { listStudioCameraMarks, readStudioCameraMarkAt } from '@/utils/studio/studioCameraMark'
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

export function homeMediaSessionHref(kind: HomeMediaKind, sessionId: string) {
  return `${HOME_MEDIA[kind].path}?${new URLSearchParams({ session: sessionId })}`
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
  const camera = [...new Set(listStudioCameraMarks(prompt).map(mark => mark.label))].join('、').slice(0, 512).replace(/[\uD800-\uDBFF]$/, '')
  const modelLabel = model?.modelName?.trim()
  const style = kind === 'image' ? generationOptions.styleName?.trim() : undefined
  const labels = {
    modelLabel, style, camera: camera || undefined,
    editorPrompt: camera || style ? prompt.trim() : undefined,
    styleId: kind === 'image' ? generationOptions.styleId : undefined,
    stylePrompt: kind === 'image' ? generationOptions.stylePrompt?.trim() || undefined : undefined
  }
  const hasLabels = Object.values(labels).some(Boolean)
  const common = {
    clientRequestId, modelName, capabilityCode: homeMediaCapability(kind, referenceUploadId, savedWork),
    ...(referenceUploadId ? { referenceUploadId } : {}),
    ...(savedWork ? { savedWorkId: savedWork.id } : {})
  }
  if (kind === 'video') return {
    ...common, ...studioCanvasVideoParameters(source, prompt.trim(), model),
    ...(hasLabels ? { generationLabels: labels } : {})
  }

  const settings = studioCanvasImageParameters(source, model)
  // Fixed-pixel models may submit dimensions while the picker shows a tier such as 2K.
  const quality = settings.size && generationOptions.quality?.trim()
  const imageLabels = model && quality && quality.toLowerCase() !== settings.size?.toLowerCase()
    ? { ...labels, quality } : labels
  return {
    ...common,
    prompt: studioCanvasImagePrompt(source, prompt.trim()),
    size: settings.size,
    expectedImageCount: settings.expectedImageCount,
    parameters: settings.aspectRatio ? { aspectRatio: settings.aspectRatio } : undefined,
    ...(hasLabels || 'quality' in imageLabels ? { generationLabels: imageLabels } : {})
  }
}

export function homeMediaResultPrompt(task: UserGenerationTask | undefined, prompt: string) {
  const original = task?.generationInput?.generationLabels?.editorPrompt ?? task?.generationInput?.prompt ?? prompt
  return original.replace(/\{\{camera:[^{}]+\}\}/g, token => {
    const mark = readStudioCameraMarkAt(token, 0)
    return mark && 'mark' in mark ? mark.mark.label : token
  })
}

export function homeMediaEditDraft(kind: HomeMediaKind, task: UserGenerationTask, prompt: string): Partial<StudioNodeData> {
  const input = task.generationInput
  const settings = task.generationSettings
  const labels = input?.generationLabels
  const savedWorkId = input?.savedWorkId != null ? String(input.savedWorkId) : undefined
  const image = kind === 'image'
  return {
    model: input?.modelName ?? task.modelName ?? undefined,
    modelName: labels?.modelLabel ?? settings?.modelLabel,
    prompt: labels?.editorPrompt ?? input?.prompt ?? prompt,
    generationOptions: {
      aspectRatio: typeof input?.parameters?.aspectRatio === 'string' ? input.parameters.aspectRatio : input?.aspectRatio ?? settings?.aspectRatio,
      quality: labels?.quality ?? (image ? input?.size : typeof input?.parameters?.resolution === 'string' ? input.parameters.resolution : undefined) ?? settings?.quality,
      count: input?.expectedImageCount ?? settings?.imageCount ?? 1,
      duration: input?.durationSeconds ?? settings?.durationSeconds,
      audioEnabled: input?.audio ?? settings?.audio,
      styleName: labels?.stylePrompt ? labels.style : undefined,
      styleId: labels?.styleId,
      stylePrompt: labels?.stylePrompt,
      motion: typeof input?.parameters?.motion === 'string' ? input.parameters.motion : undefined,
      shootingTechnique: typeof input?.parameters?.shootingTechnique === 'string' ? input.parameters.shootingTechnique : undefined
    },
    composerRefs: input?.referenceUploadId ? [{ id: input.referenceUploadId, assetId: input.referenceUploadId,
      kind: 'upload', channel: 'attachment', title: '原参考图', mediaKind: 'image' }]
      : savedWorkId ? [{ id: `saved-work:${savedWorkId}`, sourceKey: `saved-work:${savedWorkId}`, assetId: savedWorkId,
        kind: 'asset', channel: 'mention', title: '原参考作品', mediaKind: input?.capabilityCode === 'reference_to_video' ? 'video' : 'image' }] : undefined
  }
}

export function isHomeMediaTaskActive(status: string) {
  return ['PENDING', 'QUEUED', 'PROCESSING', 'WAIT_POLL', 'WAIT_CALLBACK'].includes(status)
}
