/* @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { HomeComposerStyleField } from '@/components/home/composer/HomeComposerStyleField'
import { useCreationStore } from '@/stores/creation'
import { StudioParamsPopover } from '@/components/studio/composer/StudioParamsPopover'
import { LanguageSelect } from './LanguageSelect'
import { UiLanguageProvider } from './UiLanguageProvider'
import { LANGUAGE_STORAGE_KEY } from './locale'

vi.mock('@/components/steps/global-setting/useGlobalSettingStyleLibrary', () => ({
  useGlobalSettingStyleLibrary: () => ({
    isStylePanelOpen: true,
    mergedStyleList: [],
    styleScrollRootRef: { current: null },
    styleCategories: [],
    styleCategoriesError: true,
    styleLoadError: true,
    changeStylePanelOpen: () => {},
  })
}))

it('updates the homepage style control and its open dialog in place', async () => {
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const getComputedStyle = window.getComputedStyle.bind(window)
  const styleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => getComputedStyle(element))
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en')
  try {
    await act(async () => root.render(<UiLanguageProvider>
      <LanguageSelect />
      <HomeComposerStyleField modelValue={useCreationStore.getState().formData.globalSetting} onModelValueChange={() => {}} />
    </UiLanguageProvider>))
    const trigger = container.querySelector('button[aria-haspopup="dialog"]')
    expect(trigger?.textContent).toBe('Choose a style')
    expect(trigger?.getAttribute('aria-label')).toBe('Choose a style')
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog?.textContent).toContain('More styles')
    expect(dialog?.textContent).toContain('Could not load style categories')
    expect(dialog?.textContent).toContain('Could not load styles')

    await act(async () => {
      const select = container.querySelector('select')!
      select.value = 'zh-HK'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(container.querySelector('button[aria-haspopup="dialog"]')).toBe(trigger)
    expect(document.querySelector('[role="dialog"]')).toBe(dialog)
    expect(trigger?.textContent).toBe('選擇風格')
    expect(dialog?.textContent).toContain('更多風格')
    expect(dialog?.querySelector('button[aria-label="關閉"]')).not.toBeNull()
    expect(dialog?.textContent).toContain('未能載入風格分類')
  } finally {
    await act(async () => root.unmount())
    container.remove()
    localStorage.clear()
    document.documentElement.lang = 'zh-CN'
    styleSpy.mockRestore()
    vi.unstubAllGlobals()
  }
})

it('uses translated canvas parameter controls with an existing quantity', async () => {
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en')
  try {
    await act(async () => root.render(<UiLanguageProvider>
      <LanguageSelect />
      <StudioParamsPopover mode="image" modelOptions={[]} value={{ count: 2 }} syncDefaults={false} onChange={() => {}} />
    </UiLanguageProvider>))
    const trigger = container.querySelector('button[aria-haspopup="dialog"]')
    expect(trigger?.getAttribute('aria-label')).toMatch(/^Generation settings: .*×2/)
    await act(async () => {
      const select = container.querySelector('select')!
      select.value = 'zh-HK'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(trigger?.getAttribute('aria-label')).toMatch(/^生成設定：.*2 張/)
  } finally {
    await act(async () => root.unmount())
    container.remove()
    localStorage.clear()
    document.documentElement.lang = 'zh-CN'
    vi.unstubAllGlobals()
  }
})
