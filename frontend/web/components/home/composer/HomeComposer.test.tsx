// @vitest-environment jsdom

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUserStore } from '@/stores/user'
import { HomeComposer } from './HomeComposer'

const { push } = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/hooks/useAuthPublicConfig', () => ({ useSiteBrand: () => ({ name: 'DreamBuilder' }) }))
vi.mock('@/hooks/studio/useCanvasGatewayIdentity', () => ({ useCanvasGatewayIdentity: () => ({ identity: 'test' }) }))
vi.mock('~/composables/useHomeShellCreateModal', () => ({ useHomeShellCreateModal: () => ({}) }))
vi.mock('~/hooks/useCreateDefaultCanvasProject', () => ({ useCreateDefaultCanvasProject: () => ({ creating: false }) }))
vi.mock('~/hooks/useScriptLimits', () => ({ useScriptLimits: () => undefined }))
vi.mock('~/components/home/HomeUpdates', () => ({ default: () => null }))
vi.mock('~/components/home/theme/HomeHeroField', () => ({ HomeHeroField: () => null }))
vi.mock('./HomeComposerOrbit', () => ({ default: () => null }))
vi.mock('~/components/home/composer/HomeComposerStyleField', () => ({ default: () => null }))
vi.mock('./HomeCanvasAssistantControls', () => ({ HomeCanvasAssistantControls: () => null, HomeCanvasAssistantSelections: () => null }))
vi.mock('../generation/HomeMediaComposer', () => ({
  HomeMediaComposer: ({ kind, token, onRequireLogin, beginSubmission, endSubmission, onAccepted }: {
    kind: 'image' | 'video'
    token: string
    onRequireLogin?: () => void
    beginSubmission: () => boolean
    endSubmission: () => void
    onAccepted: (result: { sessionId?: string; task: { taskId: string } }, active: boolean) => void
  }) => {
    const [prompt, setPrompt] = useState('')
    return <div aria-label={`${kind} editor`}>
      <textarea aria-label={`${kind} prompt`} value={prompt} onInput={event => setPrompt(event.currentTarget.value)} />
      <button onClick={() => {
        if (!prompt) return
        if (!token) { onRequireLogin?.(); return }
        if (!beginSubmission()) return
        onAccepted({ sessionId: kind === 'image' ? '123' : undefined, task: { taskId: '456' } }, true)
        endSubmission()
      }}>提交生成</button>
    </div>
  }
}))

let root: ReturnType<typeof createRoot>
let container: HTMLDivElement
let observeVisibility: IntersectionObserverCallback
let previousToken: ReturnType<typeof useUserStore.getState>['token']
const requireLogin = vi.fn()

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) { observeVisibility = callback }
    observe() {}
    disconnect() {}
  })
  previousToken = useUserStore.getState().token
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  useUserStore.setState({ token: previousToken })
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

async function render(loggedIn = true) {
  useUserStore.setState({ token: loggedIn ? 'test-token' : '' })
  await act(async () => root.render(<HomeComposer isLoggedIn={loggedIn} onRequireLogin={requireLogin} onTutorial={() => {}} />))
}

async function click(selector: string, scope: ParentNode = document) {
  const button = scope.querySelector<HTMLButtonElement>(selector)
  expect(button, selector).not.toBeNull()
  await act(async () => button!.click())
}

async function typePrompt(scope: ParentNode, kind: string, prompt: string) {
  const textarea = await vi.waitFor(() => {
    const input = scope.querySelector<HTMLTextAreaElement>(`[aria-label="${kind} prompt"]`)
    expect(input).not.toBeNull()
    return input!
  })
  await act(async () => {
    textarea.value = prompt
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return textarea
}

const switchMode = (kind: string, scope: ParentNode = container) => click(`[aria-label="创作模式"] [data-seg="${kind}"]`, scope)

async function submit(scope: ParentNode, kind: string) {
  await click(`[aria-label="${kind} editor"] button`, scope)
}

describe('首页生成入口', () => {
  it('首页按指定顺序展示四个创作模式并默认选中创作图片，可直接提交并打开生成会话', async () => {
    await render()
    const modes = container.querySelectorAll('[aria-label="创作模式"] [data-seg]')
    expect(Array.from(modes, button => button.textContent)).toEqual(['创作图片', '创作视频', '剧本成片', '自由画布'])
    expect(container.querySelector('[data-seg="image"]')?.getAttribute('aria-pressed')).toBe('true')
    await typePrompt(container, 'image', '雨夜街景')
    await submit(container, 'image')
    expect(push).toHaveBeenCalledWith('/images?session=123')
  })

  it('在浮动面板继续编辑同一份草稿，并从浮动面板启动视频生成', async () => {
    await render()
    await switchMode('image')
    const original = await typePrompt(container, 'image', '雨夜街景')
    await act(async () => observeVisibility([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver))
    await click('[aria-label="打开创作输入框"]')
    const dock = document.querySelector('.home-composer-dock-full')!
    expect(dock.querySelector('[data-seg="image"]')?.getAttribute('aria-pressed')).toBe('true')
    const modes = dock.querySelectorAll('[aria-label="创作模式"] [data-seg]')
    expect(Array.from(modes, button => button.textContent)).toEqual(['创作图片', '创作视频', '剧本成片', '自由画布'])
    expect(dock.querySelector('[aria-label="image prompt"]')).toBe(original)
    await switchMode('video', dock)
    await typePrompt(dock, 'video', '镜头沿街推进')
    await submit(dock, 'video')
    expect(push).toHaveBeenCalledWith('/videos?task=456')
    await switchMode('image', dock)
    expect(original.value).toBe('雨夜街景')
  })

  it.each([['image', '创作图片'], ['video', '创作视频']] as const)('游客可在 %s 模式先编辑，发送时登录，登录后保留提示词', async (kind, action) => {
    await render(false)
    if (kind === 'video') await switchMode(kind)
    const editor = await typePrompt(container, kind, '雨夜街景')
    expect(requireLogin).not.toHaveBeenCalled()
    await submit(container, kind)
    expect(requireLogin).toHaveBeenCalledWith(action)
    expect(push).not.toHaveBeenCalled()
    await render()
    expect(container.querySelector(`[aria-label="${kind} prompt"]`)).toBe(editor)
    expect(editor.value).toBe('雨夜街景')
    await render(false)
    expect(container.querySelector<HTMLTextAreaElement>(`[aria-label="${kind} prompt"]`)?.value).toBe('')
  })
})
