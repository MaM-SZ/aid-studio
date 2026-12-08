// @vitest-environment jsdom

import { act, createElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomeMediaComposer } from './HomeMediaComposer'
import { request } from '@/utils/api'

vi.mock('@/components/studio/composer/StudioComposerFrame', () => ({
  StudioComposerFrame: ({ topLeft, attachmentControl, bottomLeft }: { topLeft: ReactNode; attachmentControl: ReactNode; bottomLeft: ReactNode }) =>
    createElement('div', null, topLeft, attachmentControl, bottomLeft)
}))
vi.mock('@/components/studio/canvas/StudioCanvasPopover', () => ({
  StudioCanvasPopover: ({ children, content, open, onOpenChange }: {
    children: ReactNode; content: ReactNode; open: boolean; onOpenChange: (open: boolean) => void
  }) => createElement('div', null, createElement('div', { onClick: () => onOpenChange(!open) }, children), open ? content : null)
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
  it.each(['image', 'video'] as const)('游客打开 %s 模型列表时可浏览模型', async (kind) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const modelName = kind === 'image' ? '生图模型示例' : '生视频模型示例'
    const post = vi.spyOn(request, 'post').mockImplementation(async (path) => path === '/api/public/model/list'
      ? { code: 200, data: [{ modelName, providerName: '模型供应商' }] } : { code: 200, data: [] })
    const onRequireLogin = vi.fn()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(createElement(HomeMediaComposer, {
      kind, token: '', onRequireLogin, onAccepted: vi.fn(), beginSubmission: () => true, endSubmission: () => {}
    })))

    expect(post.mock.calls.some(([path]) => path === '/api/public/model/list')).toBe(false)
    const picker = container.querySelector<HTMLButtonElement>('button[aria-label="选择生成模型"]')!
    await act(async () => picker.click())
    expect(onRequireLogin).not.toHaveBeenCalled()
    expect(post).toHaveBeenCalledWith('/api/public/model/list', { modelType: kind })
    expect(container.textContent).toContain(modelName)
    expect(container.textContent).toContain('模型供应商')
  })

  it.each([
    ['image', '参考'],
    ['video', '首帧']
  ] as const)('%s 只通过底部上传素材按钮打开文件选择器', async (kind, redundantLabel) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(createElement(HomeMediaComposer, { kind, token: 'test-token', onAccepted: vi.fn(), beginSubmission: () => true, endSubmission: () => {} })))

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
