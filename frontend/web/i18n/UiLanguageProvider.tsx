'use client'

import { createInstance } from 'i18next'
import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { DEFAULT_LANGUAGE, LANGUAGE_STORAGE_KEY, readPreferredLanguage, type UiLanguage } from './locale'
import { catalogs, type Translate } from './messages'

function createUiI18n() {
  const instance = createInstance()
  void instance.init({
    lng: DEFAULT_LANGUAGE,
    fallbackLng: DEFAULT_LANGUAGE,
    resources: {
      'zh-CN': { translation: catalogs['zh-CN'] },
      'zh-HK': { translation: catalogs['zh-HK'] },
      en: { translation: catalogs.en },
    },
    supportedLngs: ['zh-CN', 'zh-HK', 'en'],
    load: 'currentOnly',
    initAsync: false,
    keySeparator: false,
    interpolation: { escapeValue: false },
  })
  return instance
}

const defaultInstance = createUiI18n()
let browserLanguage = DEFAULT_LANGUAGE
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function updateBrowserLanguage(language: UiLanguage) {
  if (browserLanguage === language) return
  browserLanguage = language
  listeners.forEach((listener) => listener())
}

export function useCurrentUiLanguage() {
  return useSyncExternalStore(subscribe, () => browserLanguage, () => DEFAULT_LANGUAGE)
}
/** Event handlers outside React (for example export progress) use the live language. */
export const translateCurrentUi: Translate = (key, values) =>
  defaultInstance.getFixedT(browserLanguage)(key, { replace: values ?? {} })

const LanguageContext = createContext({
  instance: defaultInstance,
  language: DEFAULT_LANGUAGE,
  setLanguage: (_language: UiLanguage) => {},
})

export function UiLanguageProvider({ children }: { children: ReactNode }) {
  const [instance] = useState(createUiI18n)
  const language = useCurrentUiLanguage()

  useEffect(() => updateBrowserLanguage(readPreferredLanguage()), [])
  useEffect(() => { document.documentElement.lang = language }, [language])

  const setLanguage = useCallback((next: UiLanguage) => {
    updateBrowserLanguage(next)
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next)
    } catch {
      // The React state also works when browser storage is disabled.
    }
  }, [])

  return <LanguageContext.Provider value={{ instance, language, setLanguage }}>{children}</LanguageContext.Provider>
}

export function useUiLanguage() {
  const { instance, language, setLanguage } = useContext(LanguageContext)
  const { t } = useTranslation('translation', { i18n: instance, lng: language, useSuspense: false })
  const translate = useCallback<Translate>((key, values) => t(key, { replace: values ?? {} }), [t])
  return { language, setLanguage, t: translate }
}
