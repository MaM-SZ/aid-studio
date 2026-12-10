import { describe, expect, it } from 'vitest'
import type { UserModelListItem } from '@/types/business-api'
import { buildStudioCanvasGenerationQuote } from './studioCanvasGenerationQuote'
import { studioExplicitModelSelection } from './studioExplicitModelSelection'
import { createStudioNode } from './studioGraph'

const model: UserModelListItem = {
  id: 1,
  modelCode: 'video-model',
  modelName: '测试视频模型',
  modelType: 'video',
  capabilityCode: 'text_to_video',
  sizeOptions: ['720p', '1080p'],
  defaultSizeCode: '720p'
}

describe('画布视频节点的默认清晰度', () => {
  it.each([
    { name: '新建节点采用模型默认清晰度', quality: undefined, expected: '720p' },
    { name: '已保存的清晰度继续用于报价', quality: '1080p', expected: '1080p' }
  ])('$name', ({ quality, expected }) => {
    const draft = createStudioNode('video', { x: 0, y: 0 }, quality ? { generationOptions: { quality } } : {})
    const selection = studioExplicitModelSelection('video', model, draft.data.generationOptions ?? {})
    const node = { ...draft, data: { ...draft.data, ...selection } }

    expect(node.data.generationOptions?.quality).toBe(expected)
    expect(buildStudioCanvasGenerationQuote({
      kind: 'video', node, model, prompt: '',
      snapshot: { projectId: '1', workspaceId: '2', nodes: [node], resource: () => undefined, version: () => undefined }
    })).toMatchObject({ parameters: { resolution: expected } })
  })
})
