import { describe, expect, it } from 'vitest'
import { studioCameraMarkToken } from '@/utils/studio/studioCameraMark'
import { buildHomeMediaRequest, homeMediaTaskHref, isHomeMediaTaskActive } from './homeMediaGeneration'

describe('首页独立媒体生成', () => {
  it('独立生图单独保存风格和镜头的选择名称', () => {
    const mark = studioCameraMarkToken({ id: '1', kind: 'shot_size', optionKey: 'close', label: '特写', description: '特写镜头' })
    const input = buildHomeMediaRequest('image', `小猫 ${mark}`, 'model', 'req', { styleName: '写实', stylePrompt: '真实摄影' })
    expect(input).toMatchObject({
      prompt: '小猫 特写镜头\n风格：真实摄影',
      generationLabels: { style: '写实', camera: '特写' }
    })
  })
  it('提交文生图，保留画布参数和精确的任务标识，无需项目或节点', () => {
    const input = buildHomeMediaRequest('image', '  雨夜街道  ', 'image-model', 'req-1', {
      aspectRatio: '16:9', count: 1, quality: '2k'
    })
    expect(input).toEqual({
      clientRequestId: 'req-1', modelName: 'image-model', capabilityCode: 'text_to_image',
      prompt: '雨夜街道', size: '2K', expectedImageCount: 1, parameters: { aspectRatio: '16:9' }
    })
    expect(homeMediaTaskHref('image', '90071992547409937')).toBe('/images?task=90071992547409937')
  })

  it('提交文生视频，保留时长、比例和音频设置', () => {
    const input = buildHomeMediaRequest('video', '镜头缓慢推进', 'video-model', 'req-2', {
      aspectRatio: '9:16', duration: 5, quality: '720p', audioEnabled: false
    })
    expect(input).toMatchObject({
      clientRequestId: 'req-2', modelName: 'video-model', capabilityCode: 'text_to_video',
      prompt: '镜头缓慢推进', durationSeconds: 5, aspectRatio: '9:16', audio: false,
      parameters: { resolution: '720p' }
    })
    expect(homeMediaTaskHref('video', '9')).toBe('/videos?task=9')
  })

  it('用服务端上传回执提交图生视频，不需要画布工作区', () => {
    const input = buildHomeMediaRequest('video', '镜头推近', 'video-model', 'req-3', { duration: 5 }, undefined,
      '42b8c244-d539-4a3b-a734-14996d55b42f')
    expect(input).toMatchObject({ capabilityCode: 'image_to_video', referenceUploadId: '42b8c244-d539-4a3b-a734-14996d55b42f' })
    expect(input).not.toHaveProperty('workspaceId')
  })

  it('仅轮询未结束的生成任务', () => {
    for (const status of ['PENDING', 'QUEUED', 'PROCESSING', 'WAIT_POLL', 'WAIT_CALLBACK']) {
      expect(isHomeMediaTaskActive(status)).toBe(true)
    }
    for (const status of ['SUCCEEDED', 'FAILED', 'CANCELLED']) {
      expect(isHomeMediaTaskActive(status)).toBe(false)
    }
  })
})
