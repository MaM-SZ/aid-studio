'use client'

import { createElement } from 'react'
import { DEFAULT_SITE_LOGO_URL } from '@/config/siteBrand'
import { useSiteBrand } from '@/hooks/useAuthPublicConfig'

interface SiteLogoProps {
  className?: string
  size?: number
  decorative?: boolean
}

export default function SiteLogo({ className, size = 40, decorative }: SiteLogoProps) {
  const { name, logoUrl } = useSiteBrand()
  const alt = decorative ? '' : name
  const src = logoUrl || DEFAULT_SITE_LOGO_URL
  return createElement('img', { src, alt, width: size, height: size, className, style: { objectFit: 'contain' } })
}
