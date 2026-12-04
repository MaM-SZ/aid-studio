import { describe, expect, it } from 'vitest'
import { resolveStudioMentionRectAnchor } from './studioMentionAnchor'

describe('素材引用菜单定位', () => {
  it('在画布中有足够空间时从光标下方展开', () => {
    expect(resolveStudioMentionRectAnchor({ left: 100, top: 160, bottom: 180 }, 800))
      .toEqual({ left: 100, top: 186, maxHeight: 606, placement: 'below' })
  })

  it('在页面底部改为朝上展开', () => {
    expect(resolveStudioMentionRectAnchor({ left: 100, top: 640, bottom: 660 }, 800))
      .toEqual({ left: 100, top: 634, maxHeight: 626, placement: 'above' })
  })

  it('在上下都紧张时使用空间较多的一侧，并限制菜单高度', () => {
    expect(resolveStudioMentionRectAnchor({ left: 100, top: 100, bottom: 120 }, 260))
      .toEqual({ left: 100, top: 126, maxHeight: 126, placement: 'below' })
  })
})
