import { describe, expect, it } from 'vitest'
import { buildWorksPageHref, isWorksProjectTab, resolveWorksPageTab } from '@/utils/worksPageTab'
import { buildHomeMediaRequest } from './homeMediaGeneration'

describe('独立生成的作品', () => {
  it('打开没有分类参数的作品页时默认显示图片', () => {
    expect(resolveWorksPageTab()).toBe('image')
  })

  it('选择电影/短片时在链接中保留该分类', () => {
    const href = buildWorksPageHref('?type=tv&from=studio', 'film')
    const { searchParams } = new URL(href, 'https://example.test')
    expect(searchParams.get('from')).toBe('studio')
    expect(searchParams.has('type')).toBe(false)
    expect(resolveWorksPageTab(searchParams.get('tab'))).toBe('film')
    expect(resolveWorksPageTab(null, 'movie')).toBe('film')
  })

  it.each(['image', 'video'] as const)('通过 URL 切换到 %s 作品分类', kind => {
    const tab = resolveWorksPageTab(kind)
    expect(tab).toBe(kind)
    expect(isWorksProjectTab(tab)).toBe(false)
    expect(buildWorksPageHref('?tab=canvas', tab)).toBe(`/works?tab=${kind}`)
  })

  it('按成品 ID 报价和提交，视频成品使用参考生视频能力', () => {
    expect(buildHomeMediaRequest('video', '继续创作', 'model', 'request', {}, undefined, undefined,
      { id: '987654321012345678', mediaType: 'VIDEO' })).toMatchObject({
      capabilityCode: 'reference_to_video', savedWorkId: '987654321012345678'
    })
  })

  it('把保存的图片用作生图参考或视频首帧', () => {
    const work = { id: '123', mediaType: 'IMAGE' } as const
    expect(buildHomeMediaRequest('image', '继续创作', 'model', 'request', {}, undefined, undefined, work)).toMatchObject({
      capabilityCode: 'image_to_image', savedWorkId: '123'
    })
    expect(buildHomeMediaRequest('video', '继续创作', 'model', 'request', {}, undefined, undefined, work)).toMatchObject({
      capabilityCode: 'image_to_video', savedWorkId: '123'
    })
  })
})
