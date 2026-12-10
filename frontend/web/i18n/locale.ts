import type { Translate } from './messages'

export const languages = [
  { id: 'zh-CN', label: '简体中文' },
  { id: 'zh-HK', label: '繁體中文' },
  { id: 'en', label: 'English' },
] as const

export type UiLanguage = (typeof languages)[number]['id']
export const DEFAULT_LANGUAGE: UiLanguage = 'zh-CN'
export const LANGUAGE_STORAGE_KEY = 'aid.ui-language'

export function isUiLanguage(value: unknown): value is UiLanguage {
  return languages.some(({ id }) => id === value)
}

export function readPreferredLanguage(): UiLanguage {
  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY)
    return isUiLanguage(stored) ? stored : DEFAULT_LANGUAGE
  } catch {
    return DEFAULT_LANGUAGE
  }
}

export function localizeRequestError(error: unknown, t: Translate, fallback = t('errors.request')): string {
  if (typeof error !== 'object' || error === null) return fallback
  const detail = error as { code?: unknown; status?: unknown; response?: { status?: unknown } }
  const status = detail.response?.status ?? detail.status ?? detail.code
  switch (typeof status === 'string' ? Number(status) : status) {
    case 401: return t('errors.unauthorized')
    case 403: return t('errors.forbidden')
    case 404: return t('errors.notFound')
    case 429: return t('errors.rateLimit')
  }
  if (detail.code === 'ERR_NETWORK' || detail.code === 'CANVAS_NETWORK_ERROR') return t('errors.network')
  return fallback
}
