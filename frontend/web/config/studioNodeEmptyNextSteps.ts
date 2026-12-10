import type { MessageKey } from '@/i18n/messages'
import type { StudioNodeKind } from '@/types/studio'

export type StudioEmptyPresetId =
  | 'text-to-video'
  | 'image-to-prompt'
  | 'text-to-audio'
  | 'image-to-image'
  | 'image-hd'
  | 'image-to-video'
  | 'first-frame-to-video'
  | 'first-last-frame-to-video'
  | 'audio-image-to-video'
  | 'script-to-storyboard'
  | 'characters-to-storyboard'

export type StudioNodeEmptyNextStepAction =
  | { type: 'enter-text-rich-edit' }
  | { type: 'apply-preset'; presetId: StudioEmptyPresetId }
  | { type: 'upload-then-link-img2img' }
  | { type: 'open-storyboard-workflow' }

export interface StudioNodeEmptyNextStep {
  id: string
  label: MessageKey
  action: StudioNodeEmptyNextStepAction
}

const NEXT_STEPS: Partial<Record<StudioNodeKind, readonly StudioNodeEmptyNextStep[]>> = {
  text: [
    { id: 'write', label: 'node.write', action: { type: 'enter-text-rich-edit' } },
    { id: 'text-video', label: 'node.textVideo', action: { type: 'apply-preset', presetId: 'text-to-video' } },
    { id: 'image-prompt', label: 'node.imagePrompt', action: { type: 'apply-preset', presetId: 'image-to-prompt' } },
    { id: 'text-audio', label: 'node.textAudio', action: { type: 'apply-preset', presetId: 'text-to-audio' } }
  ],
  image: [
    { id: 'image-image', label: 'node.imageImage', action: { type: 'upload-then-link-img2img' } },
    { id: 'image-hd', label: 'node.imageHd', action: { type: 'apply-preset', presetId: 'image-hd' } }
  ],
  video: [
    { id: 'image-video', label: 'node.imageVideo', action: { type: 'apply-preset', presetId: 'image-to-video' } },
    { id: 'first-video', label: 'node.firstVideo', action: { type: 'apply-preset', presetId: 'first-frame-to-video' } },
    { id: 'first-last-video', label: 'node.firstLastVideo', action: { type: 'apply-preset', presetId: 'first-last-frame-to-video' } }
  ],
  voice: [
    { id: 'audio-video', label: 'node.audioVideo', action: { type: 'apply-preset', presetId: 'audio-image-to-video' } }
  ],
  storyboard_script: [
    { id: 'write-storyboard', label: 'node.writeStoryboard', action: { type: 'open-storyboard-workflow' } },
    { id: 'script-storyboard', label: 'node.scriptStoryboard', action: { type: 'apply-preset', presetId: 'script-to-storyboard' } },
    { id: 'characters-storyboard', label: 'node.charactersStoryboard', action: { type: 'apply-preset', presetId: 'characters-to-storyboard' } }
  ]
}

export function studioNodeEmptyNextSteps(kind: StudioNodeKind): readonly StudioNodeEmptyNextStep[] {
  return NEXT_STEPS[kind] ?? []
}
