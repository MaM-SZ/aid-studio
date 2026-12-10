// @vitest-environment jsdom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { LanguageSelect } from '@/i18n/LanguageSelect'
import { LANGUAGE_STORAGE_KEY } from '@/i18n/locale'
import { UiLanguageProvider } from '@/i18n/UiLanguageProvider'
import type { CasePlazaCardItem } from '@/types/case-plaza'
import CasePlazaCard from './CasePlazaCard'

it('translates a discovery card label without changing its title or link', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en')
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const item: CasePlazaCardItem = {
    id: 25, title: '梦境少女', coverImage: '/test-cover.png', previewVideoUrl: '', authorName: '作者',
    projectDesc: '', viewCount: 0, categoryLabel: '视频', sourceKind: 'discovery', mediaType: 'video', sourceType: 'ADMIN',
  }
  try {
    await act(async () => root.render(<UiLanguageProvider>
      <LanguageSelect />
      <CasePlazaCard item={item} appearance="home-v4" />
    </UiLanguageProvider>))
    const card = container.querySelector('a')!
    expect(card.getAttribute('aria-label')).toBe('View project: 梦境少女')
    expect(card.querySelector('.home-case__tag')?.textContent).toBe('Video')
    const link = card.getAttribute('href')

    await act(async () => {
      const select = container.querySelector('select')!
      select.value = 'zh-HK'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(container.querySelector('a')).toBe(card)
    expect(card.getAttribute('href')).toBe(link)
    expect(card.getAttribute('aria-label')).toBe('查看作品：梦境少女')
    expect(card.querySelector('.home-case__tag')?.textContent).toBe('影片')
  } finally {
    await act(async () => root.unmount())
    container.remove()
    localStorage.removeItem(LANGUAGE_STORAGE_KEY)
    document.documentElement.lang = 'zh-CN'
    vi.unstubAllGlobals()
  }
})
