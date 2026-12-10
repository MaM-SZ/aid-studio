'use client'

import { useSyncExternalStore } from 'react'
import { GlobalOutlined, UserOutlined } from '@ant-design/icons'
import { useUiLanguage } from './UiLanguageProvider'
import { isUiLanguage, languages } from './locale'

const subscribeToHydration = () => () => {}

export function LanguageSelect() {
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false)
  const { language, setLanguage, t } = useUiLanguage()
  return (
    <label className="aid-language-select">
      <GlobalOutlined aria-hidden="true" />
      <select disabled={!hydrated} aria-label={t('common.language')} value={language} onChange={(event) => {
        const value = event.currentTarget.value
        if (isUiLanguage(value)) setLanguage(value)
      }}>
        {languages.map(({ id, label }) => <option key={id} value={id} lang={id}>{label}</option>)}
      </select>
    </label>
  )
}

/** The step editor has standalone chrome and no full canvas account menu. */
export function WorkspaceLanguageMenu() {
  const { t } = useUiLanguage()
  return (
    <details className="aid-workspace-language" onKeyDown={(event) => {
      if (event.key !== 'Escape' || !event.currentTarget.open) return
      event.stopPropagation()
      event.currentTarget.open = false
      event.currentTarget.querySelector('summary')?.focus()
    }}>
      <summary aria-label={t('account.openMenu')} title={t('account.openMenu')}>
        <UserOutlined aria-hidden="true" />
      </summary>
      <div className="aid-workspace-language__panel"><LanguageSelect /></div>
    </details>
  )
}
