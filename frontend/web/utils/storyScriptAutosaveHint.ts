import { DEFAULT_LANGUAGE, type UiLanguage } from '@/i18n/locale'
import { catalogs, type Translate } from '@/i18n/messages'
import type { StoryScriptSaveStatus } from '~/utils/storyScriptPersistence'

/** 剧本编辑器右下角自动保存状态文案 */
export function formatStoryScriptAutosaveHint(
  status: StoryScriptSaveStatus,
  lastSavedAt: number | null,
  language: UiLanguage = DEFAULT_LANGUAGE,
  t: Translate = (key, values) => catalogs[language][key].replace('{{time}}', String(values?.time ?? ''))
): string {
  if (status === 'dirty' || status === 'saving') return t('script.autosaving')
  if (status === 'error') return t('script.saveFailed')
  if (status === 'conflict') return t('script.conflict')
  if (!lastSavedAt) return t('script.saved')
  const time = new Date(lastSavedAt).toLocaleTimeString(language, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
  return t('script.savedAt', { time })
}
