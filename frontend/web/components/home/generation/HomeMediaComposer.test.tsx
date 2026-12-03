// @vitest-environment jsdom

import { act, createElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomeMediaComposer } from './HomeMediaComposer'

vi.mock('@/components/studio/composer/StudioComposerFrame', () => ({
  StudioComposerFrame: ({ topLeft, attachmentControl }: { topLeft: ReactNode; attachmentControl: ReactNode }) =>
    createElement('div', null, topLeft, attachmentControl)
}))
vi.mock('@/hooks/studio/useCanvasQuote', () => ({ useCanvasQuote: () => ({ status: 'IDLE' }) }))
vi.mock('@/hooks/studio/useStudioCatalog', () => ({ useStudioModels: () => ({ data: [], loading: false }) }))
vi.mock('@/components/studio/theme/StudioFreeThemeProvider', () => ({
  StudioFreeThemeScope: ({ children }: { children: ReactNode }) => children
}))

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLDivElement | undefined

afterEach(async () => {
  if (root) await act(async () => root?.unmount())
  container?.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('独立生成输入面板', () => {
  it.each([
    ['image', '参考'],
    ['video', '首帧']
  ] as const)('%s 只通过底部上传素材按钮打开文件选择器', async (kind, redundantLabel) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(createElement(HomeMediaComposer, { kind, token: 'test-token', onAccepted: vi.fn() })))

    const buttons = [...container.querySelectorAll('button')]
    expect(buttons.some(button => button.textContent?.trim() === redundantLabel)).toBe(false)
    const uploadButtons = buttons.filter(button => button.getAttribute('aria-label') === '上传素材')
    expect(uploadButtons).toHaveLength(1)
    const fileInput = container.querySelector<HTMLInputElement>('input[type="file"]')!
    expect(fileInput.accept).toBe('image/jpeg,image/png,image/webp')
    const openPicker = vi.spyOn(fileInput, 'click').mockImplementation(() => {})
    await act(async () => uploadButtons[0].click())
    expect(openPicker).toHaveBeenCalledOnce()
  })
})
