import { describe, expect, it } from 'vitest'
import { createStudioComposerDraft, useStudioUiStore } from '@/stores/studioUi'

describe('独立生成复用画布输入组件的草稿', () => {
  it('复用画布编辑操作并隔离首页草稿和画布节点', () => {
    const canvas = useStudioUiStore.getState()
    const image = createStudioComposerDraft('image')
    const video = createStudioComposerDraft('video')
    const node = image.getState().nodes[0]
    expect(image.getState().activeNodeId).toBe(node.id)
    image.getState().updateNodeData(node.id, {
      prompt: '窗边的猫', generationOptions: { stylePrompt: '水彩' },
      composerRefs: [{ id: 'image-1', kind: 'upload', title: '参考图', mediaKind: 'image' }]
    })
    expect(image.getState().nodes[0].data).toMatchObject({ prompt: '窗边的猫', generationOptions: { stylePrompt: '水彩' } })
    expect(image.getState().removeComposerReference(node.id, 'image-1')?.title).toBe('参考图')
    expect(image.getState().nodes[0].data.composerRefs).toEqual([])
    expect(video.getState().nodes[0].data.prompt).toBe('')
    expect(useStudioUiStore.getState()).toBe(canvas)
  })
})
