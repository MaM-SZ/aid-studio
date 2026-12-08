// @vitest-environment jsdom

import { act, useState } from 'react'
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

const globalLoading = () => document.querySelector('[aria-label="页面加载中"]')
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

  it('目标路由未就绪时保留侧栏和当前内容，允许继续选另一个菜单', async () => {
    const waiting = new Promise<never>(() => {})
    let commitRoute: (href: string) => void = () => {}
    function Routes() {
      const [path, setPath] = useState('/')
      commitRoute = setPath
      if (path === '/images') throw waiting
      return <HomeNewShell><h1>{path}</h1></HomeNewShell>
    }
    navigation.push.mockImplementation(href => commitRoute(href))
    await act(async () => root.render(<Routes />))
    const sidebar = container.querySelector('nav')
    const click = (path: string) => [...container.querySelectorAll('nav button')].find(button => button.textContent === path) as HTMLButtonElement

    await act(async () => click('/images').click())
    expect(navigation.push).toHaveBeenLastCalledWith('/images')
    expect(container.querySelector('nav')).toBe(sidebar)
    expect(container.querySelector('h1')?.textContent).toBe('/')
    expect(pendingOverlay()).toBeNull()

    await act(async () => click('/videos').click())
    expect(container.querySelector('h1')?.textContent).toBe('/videos')
    expect(container.querySelector('nav')).toBe(sidebar)
    expect(pendingOverlay()).toBeNull()
  })
})
