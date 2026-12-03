'use client'

import { usePathname } from 'next/navigation'
import { useEffect } from 'react'
import { loadPublicConfig, useAuthPublicConfig, useSiteBrand } from '~/composables/useAuthPublicConfig'
import { setBaseSeo } from '~/utils/seoHead'

const DEFAULT_DESCRIPTION = '专业的漫画动漫视频创作平台，提供从剧本到成片的全流程创作工具'

/** 复用 Next metadata 创建的图标节点，确保服务端首屏与客户端导航使用同一品牌。 */
function upsertLink(rel: 'icon' | 'apple-touch-icon', href: string) {
  const isSvg = /\.svg(?:$|[?#])/i.test(href)
  const links = Array.from(document.head.querySelectorAll<HTMLLinkElement>(`link[rel="${rel}"]`))
  if (links.length === 0) {
    const link = document.createElement('link')
    link.rel = rel
    document.head.appendChild(link)
    links.push(link)
  }
  for (const link of links) {
    if (isSvg) link.type = 'image/svg+xml'
    else link.removeAttribute('type')
    if (isSvg) link.setAttribute('sizes', 'any')
    else link.removeAttribute('sizes')
    if (link.getAttribute('href') !== href) link.href = href
  }
}

/**
 * 根据 POST /auth/public-config 的 basic（SEO）与 brand（Favicon）动态写入文档 head。
 * 优先使用接口返回的 site_name / site_description / site_keywords / faviconUrl；
 * 字段缺失时再回退到前端默认值。
 *
 * 原 Nuxt useHead(() => ...) 为响应式声明；React 侧改为 useEffect 副作用直写 document：
 * 配置值变化即重写 title / meta / link。依赖中额外带上 pathname——App Router 软导航
 * 会按目标路由 metadata 重写 head（本项目仅根 layout 声明了默认 metadata），
 * 路由切换后需要重申动态站点头，否则标题会被打回默认值。
 */
export function usePublicSiteHead() {
  const { siteDescription, siteKeywords } = useAuthPublicConfig()
  const { name, faviconUrl } = useSiteBrand()
  const pathname = usePathname()

  useEffect(() => {
    const route = pathname.replace(/\/+$/, '') || '/'
    const pageDefaults = route === '/faq'
      ? { title: `常见问题 - ${name}`, description: '产品使用说明、常见问题与帮助中心' }
      : route === '/about'
        ? { title: `关于我们 - ${name}`, description: '了解产品、服务与创作平台' }
        : null
    const title = pageDefaults?.title || name
    const description = pageDefaults?.description || siteDescription || DEFAULT_DESCRIPTION
    const keywords = siteKeywords
    const privateRoute = /^\/(?:admin|assets|billing|create|forgot-password|login|user|works|invite|mobile|index-legacy)(?:\/|$)/.test(pathname) || route === '/case' || route === '/discovery'
    const robots = privateRoute ? 'noindex,nofollow' : 'index,follow'
    const seo = { siteName: name, title, description, keywords, robots }
    setBaseSeo(seo)

    function updateIcons() {
      upsertLink('icon', faviconUrl)
      upsertLink('apple-touch-icon', faviconUrl)
    }
    updateIcons()

    // Next may insert route metadata after this effect has run.
    const observer = new MutationObserver((records) => {
      const added = records.flatMap((record) => Array.from(record.addedNodes))
      if (added.some((node) => node instanceof Element && node.matches('link[rel="icon"], link[rel="apple-touch-icon"]'))) {
        updateIcons()
      }
      if (added.some((node) => node instanceof Element && node.matches('title, meta[property="og:site_name"]'))) {
        setBaseSeo(seo)
      }
    })
    observer.observe(document.head, { childList: true })
    return () => observer.disconnect()
  }, [name, siteDescription, siteKeywords, faviconUrl, pathname])

  // 原实现在 setup 内 import.meta.client 时 void loadPublicConfig()；React 侧 effect 天然仅客户端执行
  useEffect(() => {
    void loadPublicConfig()
  }, [])
}
