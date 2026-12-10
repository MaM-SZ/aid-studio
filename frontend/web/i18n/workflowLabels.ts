import type { CreationStep } from '@/types'
import type { MessageKey } from './messages'

export const workflowLabels = {
  'global-setting': ['flow.settings', 'flow.settingsDescription'],
  'story-script': ['flow.storyScript', 'flow.scriptDescription'],
  'scene-character': ['flow.assets', 'flow.assetsDescription'],
  'storyboard-script': ['flow.storyboard', 'flow.storyboardDescription'],
  'storyboard-video': ['flow.generateVideo', 'flow.videoDescription'],
  dubbing: ['flow.dubbing', 'flow.dubbingDescription'],
  preview: ['flow.preview', 'flow.previewDescription'],
} as const satisfies Record<CreationStep, readonly [MessageKey, MessageKey]>

export const scriptTypeLabels = { plot: 'flow.plot', monologue: 'flow.monologue' } as const
export const modelStrategyLabels = { economy: 'flow.economy', performance: 'flow.performance' } as const
export const creationModeLabels = { i2v: 'flow.i2v', multi: 'flow.multi', pro: 'flow.pro', auto_grid: 'flow.autoGrid' } as const
