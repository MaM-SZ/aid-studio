// @vitest-environment jsdom

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { RouteGuard } from './RouteGuard'

const navigation = vi.hoisted(() => ({ pathname: '/', replace: vi.fn() }))

vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => navigation
}))
vi.mock('@/stores/user', () => ({
  useUserStore: (select: (state: { token: string }) => unknown) => select({ token: 'test-token' })
}))

const mobileUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148'
const desktopUA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0.0.0'

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLDivElement | undefined

async function renderPaths(userAgent: string, ...paths: string[]) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  for (const path of paths) {
    navigation.pathname = path
    await act(async () => root?.render(createElement(RouteGuard, null, createElement('p', null, path))))
  }
}

afterEach(async () => {
  if (root) await act(async () => root?.unmount())
  root = undefined
  container?.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  navigation.replace.mockClear()
})

it.each(['', '/'])('keeps the desktop-use notice open on phones with suffix %j', async (suffix) => {
  await renderPaths(mobileUA, `/mobile${suffix}`, `/mobile/desktop${suffix}`)

  expect(navigation.replace).not.toHaveBeenCalled()
})

it.each(['/mobile', '/mobile/', '/mobile/desktop', '/mobile/desktop/'])('returns desktop visitors from %s to the desktop homepage', async (path) => {
  await renderPaths(desktopUA, path)

  expect(navigation.replace).toHaveBeenCalledExactlyOnceWith('/')
})

it('still sends phones opening a desktop creation route back to the mobile homepage', async () => {
  await renderPaths(mobileUA, '/create/story-script/')

  expect(navigation.replace).toHaveBeenCalledExactlyOnceWith('/mobile')
})
