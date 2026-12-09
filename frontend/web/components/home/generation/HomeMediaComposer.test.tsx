// @vitest-environment jsdom

import { act, createElement, type ComponentProps, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomeMediaComposer } from './HomeMediaComposer'
import { StudioComposerFrame } from '@/components/studio/composer/StudioComposerFrame'
import { setAuthPublicConfigData } from '@/hooks/useAuthPublicConfig'
import { useCanvasQuote } from '@/hooks/studio/useCanvasQuote'
import { useStudioModels } from '@/hooks/studio/useStudioCatalog'
import type { AuthPublicConfigData } from '@/types/business-api'
import { request } from '@/utils/api'
import { invalidateUserAssetMergedPageCache, userAssetMergedPage } from '@/utils/business/asset'

vi.mock('@/components/studio/composer/StudioComposerFrame', () => ({
  StudioComposerFrame: vi.fn(({ topLeft, attachmentControl, bottomLeft }: ComponentProps<typeof StudioComposerFrame>) =>
    createElement('div', null, topLeft, attachmentControl, bottomLeft))
}))
vi.mock('@/components/studio/canvas/StudioCanvasPopover', () => ({
  StudioCanvasPopover: ({ children, content, open, onOpenChange }: {
    children: ReactNode; content: ReactNode; open: boolean; onOpenChange: (open: boolean) => void
  }) => createElement('div', null, createElement('div', { onClick: () => onOpenChange(!open) }, children), open ? content : null)
}))
vi.mock('@/hooks/studio/useCanvasQuote', () => ({
  useCanvasQuote: vi.fn(() => ({ quote: null, status: 'IDLE', loading: false, error: '', refresh: () => {} }))
}))
vi.mock('@/hooks/studio/useStudioCatalog', () => ({
  useStudioModels: vi.fn(() => ({ data: [], loading: false, error: '', reload: () => {} }))
}))
vi.mock('@/components/studio/theme/StudioFreeThemeProvider', () => ({
  StudioFreeThemeScope: ({ children }: { children: ReactNode }) => children
}))

const policy = { codeLength: 6, codeExpireMinutes: 5, sendIntervalSeconds: 120, dailyLimit: 10 }
const publicConfig: AuthPublicConfigData = { captcha: { enabled: false }, smsPolicy: { ...policy, channel: 'sms' }, emailPolicy: { ...policy, channel: 'email' } }

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLDivElement | undefined

afterEach(async () => {
  if (root) await act(async () => root?.unmount())
  container?.remove()
  setAuthPublicConfigData(publicConfig)
  sessionStorage.clear()
  vi.mocked(useStudioModels).mockReset()
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('独立生成输入面板', () => {
  it.each([
    { kind: 'image', settings: { size: '2K', expectedImageCount: 2, parameters: { aspectRatio: '16:9' } } },
    { kind: 'video', settings: { durationSeconds: 5, aspectRatio: '16:9', parameters: { resolution: '720p' } } }
  ] as const)('$kind 提示词为空时也按当前参数询价', async ({ kind, settings }) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const model = {
      id: 1, modelCode: `${kind}-model`, modelName: '测试模型', modelType: kind,
      sizeOptions: kind === 'image' ? ['2K'] : ['720p']
    }
    vi.mocked(useStudioModels).mockReturnValue({ data: [model], loading: false, error: '', defaultModelCode: undefined, reload: () => {} })
    const beginSubmission = vi.fn(() => true)
    const latestQuoteRequest = () => vi.mocked(useCanvasQuote).mock.lastCall?.[1]
    const latestFrameProps = () => vi.mocked(StudioComposerFrame).mock.lastCall![0]
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(createElement(HomeMediaComposer, {
      kind, token: 'test-token', beginSubmission, endSubmission: () => {}, onAccepted: vi.fn(),
      initialDraft: { model: model.modelCode, generationOptions: { aspectRatio: '16:9', ...(kind === 'image'
        ? { count: 2, quality: '2K' } : { duration: 5, quality: '720p' }) } }
    })))

    expect(latestQuoteRequest()).toMatchObject({ modelName: model.modelCode, ...settings })
    expect(latestFrameProps().node.data.prompt).toBe('')
    const previewRequest = latestQuoteRequest()

    await act(async () => latestFrameProps().onPromptDraftChange?.('一只猫走过窗台'))
    expect(latestQuoteRequest()).toMatchObject({ prompt: '一只猫走过窗台', ...settings })

    await act(async () => latestFrameProps().onPromptDraftChange?.('   '))
    expect(latestQuoteRequest()).toEqual(previewRequest)

    vi.mocked(useCanvasQuote).mockReturnValueOnce({ quote: { matched: true, amount: 0.1 }, status: 'READY', loading: false, error: '', refresh: () => {} })
    await act(async () => latestFrameProps().onPromptDraftChange?.(''))
    expect(latestFrameProps().quoteOverride?.status).toBe('READY')
    await act(async () => latestFrameProps().onSubmit?.('   '))
    expect(beginSubmission).not.toHaveBeenCalled()
  })

  it('游客打开风格库时只浏览并选用官方风格，即使刚退出登录', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    const getComputedStyle = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation(element => getComputedStyle(element))
    const stylePage = { assetType: 'style', categoryCode: 'all', pageNum: 1, pageSize: 30 }
    const official = { id: 1, sourceFlag: 'official', assetName: '官方水彩', promptText: '水彩画' }
    const personal = { id: 2, sourceFlag: 'custom', assetName: '个人风格', promptText: '私人提示词' }
    const post = vi.spyOn(request, 'post').mockImplementation(async (path) => {
      if (path === '/api/user/asset/custom/page') {
        const list = localStorage.getItem('token') ? [personal, official] : [official]
        return { code: 200, data: { total: list.length, list } }
      }
      return { code: 200, data: [{ code: 'all', label: '全部' }] }
    })
    const token = localStorage.getItem('token')
    try {
      localStorage.setItem('token', 'test-token')
      expect((await userAssetMergedPage(stylePage)).list).toEqual([personal, official])
      localStorage.removeItem('token')

      const onRequireLogin = vi.fn()
      container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)
      await act(async () => root?.render(createElement(HomeMediaComposer, {
        kind: 'image', token: '', onRequireLogin, onAccepted: vi.fn(), beginSubmission: () => true, endSubmission: () => {}
      })))

      const styleButton = [...container.querySelectorAll('button')].find(button => button.textContent === '风格')!
      await act(async () => styleButton.click())
      expect(onRequireLogin).not.toHaveBeenCalled()
      expect(post.mock.calls.filter(([path]) => path === '/api/user/asset/custom/page')).toHaveLength(2)
      const dialog = document.querySelector('[role="dialog"]')!
      expect(dialog.textContent).toContain('官方水彩')
      expect(dialog.textContent).not.toContain('个人风格')
      const card = dialog.querySelector<HTMLButtonElement>('button[aria-label="官方水彩"]')!
      await act(async () => card.click())
      expect(styleButton.textContent).toBe('官方水彩')
      expect(onRequireLogin).not.toHaveBeenCalled()
    } finally {
      if (token === null) localStorage.removeItem('token')
      else localStorage.setItem('token', token)
      invalidateUserAssetMergedPageCache()
    }
  })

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

    const basic = { model_picker_show_provider_name: 'false' }
    await act(async () => setAuthPublicConfigData({ ...publicConfig, basic }))
    const list = container.querySelector('[aria-label="可用生成模型"]')!
    expect(list.textContent).toBe(modelName)
    expect(list.querySelector('small')).toBeNull()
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
