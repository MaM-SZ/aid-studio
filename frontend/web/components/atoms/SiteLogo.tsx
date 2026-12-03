'use client'

import { createElement } from 'react'
import AidHoverLogo from './AidHoverLogo'
import { useSiteBrand } from '@/hooks/useAuthPublicConfig'

interface SiteLogoProps {
  className?: string
  fallbackClassName?: string
  fallbackSrc?: string
  size?: number
  decorative?: boolean
}

export default function SiteLogo({ className, fallbackClassName, fallbackSrc, size = 40, decorative }: SiteLogoProps) {
  const { name, logoUrl } = useSiteBrand()
  const alt = decorative ? '' : name
  const src = logoUrl || fallbackSrc
  if (!src) {
    return createElement(AidHoverLogo, { alt, className: fallbackClassName ?? className })
  }
  return createElement('img', { src, alt, width: size, height: size, className, style: { objectFit: 'contain' } })
}
