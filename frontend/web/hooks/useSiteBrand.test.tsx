// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import SiteLogo from '@/components/atoms/SiteLogo'
import type { AuthPublicConfigData } from '@/types/business-api'
import { setAuthPublicConfigData, useSiteBrand } from './useAuthPublicConfig'
import { usePublicSiteHead } from './usePublicSiteHead'

vi.mock('next/navigation', () => ({ usePathname: () => '/faq' }))
vi.mock('~/utils/apiCrypto')
vi.mock('~/utils/businessApi', () => ({ authPublicConfig: vi.fn() }))

function BrandSurface() {
  const { name } = useSiteBrand()
  usePublicSiteHead()
  return createElement('section', null,
    createElement('h1', null, `和 ${name} 一起`),
    createElement(SiteLogo, { fallbackSrc: '/default-logo.svg' })
  )
}

function config(name?: string, platformLogoUrl?: string, faviconUrl?: string): AuthPublicConfigData {
  const defaultPolicy = { codeLength: 6, codeExpireMinutes: 5, sendIntervalSeconds: 120, dailyLimit: 10 }
  return {
    captcha: { enabled: false },
    smsPolicy: { ...defaultPolicy, channel: 'sms' },
    emailPolicy: { ...defaultPolicy, channel: 'email' },
    basic: name ? { site_name: name } : {},
    brand: { platformLogoUrl, faviconUrl }
  }
}

test('the public brand updates visible text, image and browser metadata together', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () => {
      setAuthPublicConfigData(config())
      root.render(createElement(BrandSurface))
    })
    expect(host.querySelector('img')?.getAttribute('src')).toBe('/default-logo.svg')
    expect(document.title).toBe('常见问题 - 视觉·AID')

    await act(async () => setAuthPublicConfigData(config('  Example Studio  ', ' /profile/upload/brand.png ', '/profile/upload/icon.ico')))
    expect(host.querySelector('h1')?.textContent).toBe('和 Example Studio 一起')
    expect(host.querySelector('img')?.getAttribute('src')).toBe('/profile/upload/brand.png')
    expect(host.querySelector('img')?.alt).toBe('Example Studio')
    expect(document.title).toBe('常见问题 - Example Studio')
    expect(document.head.querySelector('meta[property="og:site_name"]')?.getAttribute('content')).toBe('Example Studio')
    expect(document.head.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href')).toBe('/profile/upload/icon.ico')

    const frameworkIcon = document.createElement('link')
    frameworkIcon.rel = 'icon'
    frameworkIcon.href = '/favicon.ico?from=next'
    document.head.append(frameworkIcon)
    await Promise.resolve()
    expect(frameworkIcon.getAttribute('href')).toBe('/profile/upload/icon.ico')

    await act(async () => setAuthPublicConfigData(config('Second Studio', '/other.svg', '/other-icon.svg')))
    expect(host.querySelector('h1')?.textContent).toBe('和 Second Studio 一起')
    expect(host.querySelector('img')?.getAttribute('src')).toBe('/other.svg')
    expect(frameworkIcon.getAttribute('href')).toBe('/other-icon.svg')

    await act(async () => setAuthPublicConfigData(config('   ', '', ' ')))
    expect(host.querySelector('img')?.getAttribute('src')).toBe('/default-logo.svg')
    expect(document.title).toBe('常见问题 - 视觉·AID')
    expect(frameworkIcon.getAttribute('href')).toBe('/favicon.svg')
  } finally {
    await act(async () => root.unmount())
    sessionStorage.clear()
    document.head.replaceChildren()
    host.remove()
    vi.unstubAllGlobals()
  }
})
