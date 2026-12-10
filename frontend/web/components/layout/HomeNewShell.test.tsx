// @vitest-environment jsdom

import { act, use, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShellOverlay } from '@/components/app/AppShellOverlay'
import { HomeNewShell } from './HomeNewShell'

const navigation = vi.hoisted(() => ({ path: '/', push: vi.fn<(href: string) => void>() }))
vi.mock('next/navigation', () => ({
  usePathname: () => navigation.path,
  useRouter: () => ({ push: navigation.push })
}))
vi.mock('./AppSidebar', () => ({
  AppSidebar: ({ navigate }: { navigate: (href: string) => void }) => <nav aria-label="侧栏">
    {['/', '/images', '/videos', '/works', '/assets', '/billing'].map(path =>
      <button key={path} onClick={() => navigate(path)}>{path}</button>)}
  </nav>
}))
vi.mock('@/components/app/HtmlShellClass', () => ({ HtmlShellClass: () => null }))
vi.mock('@/components/common/ViewportCompactScaleToggle', () => ({ ViewportCompactScaleToggle: () => null }))
vi.mock('@/hooks/useAuthPublicConfig', () => ({ useSiteBrand: () => ({ name: 'DreamBuilder' }) }))
vi.mock('~/composables/usePublicSiteHead', () => ({ usePublicSiteHead: () => undefined }))
vi.mock('~/composables/useHomeShellCreateModal', () => ({ useHomeShellCreateModal: () => ({ showCreateFirstStepModal: false }) }))

let container: HTMLElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  navigation.path = '/'
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  navigation.push.mockReset()
})

async function changePath(path: string) {
  navigation.path = path
  await act(async () => root.render(<AppShellOverlay />))
}

const globalLoading = () => document.querySelector('.global-page-loading[role="status"]')
const pendingOverlay = () => document.querySelector('[aria-label="页面切换中…"]')

describe('首页主侧栏导航', () => {
  it('首次载入显示全屏加载，五个侧栏页面互切时不再显示', async () => {
    await changePath('/')
    expect(globalLoading()).not.toBeNull()
    await act(async () => { vi.advanceTimersByTime(500) })
    expect(globalLoading()).toBeNull()

    for (const path of ['/images', '/videos/', '/works', '/assets', '/']) {
      await changePath(path)
      expect(globalLoading(), `进入 ${path}`).toBeNull()
    }
  })

  it.each([
    ['/', '首页'],
    ['/images', '图片页面'],
    ['/videos', '视频页面'],
    ['/works', '我的作品页面'],
    ['/assets', '资产库页面']
  ])('进入 %s 时在右侧显示加载反馈，侧栏可继续切换', async (target, label) => {
    const waiting = new Promise<never>(() => {})
    const initialPath = target === '/' ? '/images/' : '/'
    let commitRoute: (href: string) => void = () => {}
    function Routes() {
      const [path, setPath] = useState(initialPath)
      commitRoute = setPath
      if (path === target) throw waiting
      navigation.path = path
      return <HomeNewShell><h1>{path}</h1></HomeNewShell>
    }
    navigation.push.mockImplementation(href => commitRoute(href))
    await act(async () => root.render(<Routes />))
    const sidebar = container.querySelector('nav')
    const click = (path: string) => [...container.querySelectorAll('nav button')].find(button => button.textContent === path) as HTMLButtonElement

    await act(async () => click(target).click())
    expect(navigation.push).toHaveBeenLastCalledWith(target)
    expect(container.querySelector('nav')).toBe(sidebar)
    expect(container.querySelector('.home-route-skeleton')).toBeNull()
    expect(container.querySelector('.home-main-route h1')?.textContent).toBe(initialPath)

    await act(async () => { vi.advanceTimersByTime(150) })
    expect(container.querySelector('main [role="status"]')?.textContent).toBe(`正在加载${label}…`)
    expect(container.querySelector('main h1')?.closest('[hidden]')).not.toBeNull()
    expect(pendingOverlay()).toBeNull()

    await act(async () => click('/billing').click())
    expect(container.querySelector('h1')?.textContent).toBe('/billing')
    expect(container.querySelector('main [role="status"]')).toBeNull()
    expect(container.querySelector('nav')).toBe(sidebar)
    expect(pendingOverlay()).toBeNull()
  })

  it.each([
    ['/videos/', '正在加载视频页面…', '.home-media-loading-composer'],
    ['/', '正在加载首页…', '.home-hero-frame .home-composer-box'],
    ['/works', '正在加载我的作品页面…', '.works-lib-toolbar + .works-lib-grid--media'],
    ['/assets', '正在加载资产库页面…', '.assets-lib-toolbar + .works-lib-grid'],
    ['/another-page', '正在加载页面…', '.home-route-skeleton__cards']
  ])('共用布局为尚未就绪的 %s 渲染对应布局的骨架', async (path, message, layout) => {
    navigation.path = path
    const { promise, resolve } = Promise.withResolvers<string>()
    function Content() {
      return <h1>{use(promise)}</h1>
    }

    await act(async () => root.render(<HomeNewShell><Content /></HomeNewShell>))
    const sidebar = container.querySelector('nav')
    expect(sidebar).not.toBeNull()
    expect(container.querySelector('main [role="status"]')?.textContent).toBe(message)
    expect(container.querySelector(`.home-route-skeleton ${layout}`)).not.toBeNull()

    await act(async () => resolve('页面已就绪'))
    expect(container.querySelector('main [role="status"]')).toBeNull()
    expect(container.querySelector('main h1')?.textContent).toBe('页面已就绪')
    expect(container.querySelector('nav')).toBe(sidebar)
  })
})
