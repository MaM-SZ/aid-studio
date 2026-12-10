/* @vitest-environment jsdom */
import { act, useState } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UiLanguageProvider, useUiLanguage } from './UiLanguageProvider'
import { LanguageSelect } from './LanguageSelect'
import { DEFAULT_LANGUAGE, LANGUAGE_STORAGE_KEY, languages, localizeRequestError } from './locale'
import { createStudioComposerDraft } from '@/stores/studioUi'
import { catalogs } from './messages'
import { StudioTextNodeEditor } from '@/components/studio/canvas/StudioTextNodeEditor'

function EditorFixture() {
  const { t } = useUiLanguage()
  const [draft, setDraft] = useState('')
  return <><LanguageSelect /><h1>{t('common.save')}</h1><input aria-label="Draft" value={draft} onInput={(event) => setDraft(event.currentTarget.value)} /></>
}

const app = () => <UiLanguageProvider><EditorFixture /></UiLanguageProvider>

function mountContainer() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  return document.body.appendChild(document.createElement('div'))
}

function selectLanguage(container: HTMLElement, language: string) {
  const select = container.querySelector('select')!
  select.value = language
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  document.documentElement.lang = DEFAULT_LANGUAGE
})

describe('UI language', () => {
  it('keeps the three catalogs complete, including interpolation placeholders', () => {
    expect(Object.keys(catalogs)).toEqual(languages.map(({ id }) => id))
    const source = catalogs['zh-CN']
    const placeholders = (value: string) => (value.match(/{{\s*\w+\s*}}/g) ?? []).sort()
    for (const catalog of Object.values(catalogs)) {
      expect(Object.keys(catalog).sort()).toEqual(Object.keys(source).sort())
      for (const key of Object.keys(source) as Array<keyof typeof source>) {
        expect(catalog[key].trim()).not.toBe('')
        expect(placeholders(catalog[key])).toEqual(placeholders(source[key]))
      }
    }
  })

  it('hydrates the Simplified Chinese static page before restoring the stored language', async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en')
    const el = mountContainer()
    el.innerHTML = renderToString(app())
    expect(el.querySelector('h1')?.textContent).toBe('保存')
    const recoverable = vi.fn()
    let root!: ReturnType<typeof hydrateRoot>
    await act(async () => { root = hydrateRoot(el, app(), { onRecoverableError: recoverable }) })
    expect(recoverable).not.toHaveBeenCalled()
    expect(el.querySelector('h1')?.textContent).toBe('Save')
    expect(document.documentElement.lang).toBe('en')
    await act(async () => root.unmount())
    el.remove()
  })

  it('switches in place and preserves the draft and URL', async () => {
    const el = mountContainer()
    const root = createRoot(el)
    const url = location.href
    await act(async () => root.render(app()))
    const input = el.querySelector('input')!
    await act(async () => {
      input.value = '保留原文'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      selectLanguage(el, 'zh-HK')
    })
    expect(el.querySelector('input')).toBe(input)
    expect(input.value).toBe('保留原文')
    expect(el.querySelector('h1')?.textContent).toBe('儲存')
    expect(Array.from(el.querySelectorAll('option'), (option) => option.text)).toEqual(['简体中文', '繁體中文', 'English'])
    expect(document.documentElement.lang).toBe('zh-HK')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('zh-HK')
    expect(location.href).toBe(url)
    await act(async () => root.unmount())
    el.remove()
  })

  it('preserves the canvas state and undo stack through a language change', async () => {
    const canvas = createStudioComposerDraft('image')
    const id = canvas.getState().nodes[0].id
    canvas.getState().updateNodeData(id, { prompt: '香港夜景' }, true)
    const history = canvas.getState().historyPast
    expect(history.length).toBeGreaterThan(0)

    const el = mountContainer()
    const root = createRoot(el)
    await act(async () => root.render(app()))
    try {
      await act(async () => selectLanguage(el, 'en'))
      expect(el.querySelector('h1')?.textContent).toBe('Save')
      expect(canvas.getState().nodes[0].data.prompt).toBe('香港夜景')
      expect(canvas.getState().historyPast).toBe(history)
      canvas.getState().undo()
      expect(canvas.getState().nodes[0].data.prompt).toBe('')
      canvas.getState().redo()
      expect(canvas.getState().nodes[0].data.prompt).toBe('香港夜景')
    } finally {
      await act(async () => root.unmount())
      el.remove()
    }
  })

  it('switches the canvas text editor label without replacing its live contents', async () => {
    const el = mountContainer()
    const root = createRoot(el)
    try {
      await act(async () => root.render(<UiLanguageProvider>
        <LanguageSelect />
        <StudioTextNodeEditor nodeId="fixture-text" text="山下小路" selected onExpand={() => {}} />
      </UiLanguageProvider>))
      const editor = el.querySelector('[role="textbox"]')!
      expect(editor.getAttribute('aria-label')).toBe('文本正文')
      editor.textContent = '草稿：《山下小路》'
      await act(async () => {
        editor.dispatchEvent(new Event('input', { bubbles: true }))
        selectLanguage(el, 'en')
      })
      expect(el.querySelector('[role="textbox"]')).toBe(editor)
      expect(editor.getAttribute('aria-label')).toBe('Text content')
      expect(editor.textContent).toBe('草稿：《山下小路》')
    } finally {
      await act(async () => root.unmount())
      el.remove()
    }
  })

  it('still switches when browser storage is unavailable', async () => {
    const el = mountContainer()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('storage disabled') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('storage disabled') })
    const root = createRoot(el)
    await act(async () => root.render(app()))
    await act(async () => selectLanguage(el, 'en'))
    expect(el.querySelector('h1')?.textContent).toBe('Save')
    await act(async () => root.unmount())
    el.remove()
  })

  it('translates known HTTP errors and uses a localized fallback without changing the error', () => {
    const raw = Object.assign(new Error('内部说明'), { response: { status: 429 } })
    const en = (key: keyof typeof catalogs.en) => catalogs.en[key]
    expect(localizeRequestError(raw, en)).toBe(catalogs.en['errors.rateLimit'])
    expect(localizeRequestError(new Error('后端诊断文本'), en)).toBe(catalogs.en['errors.request'])
    expect(localizeRequestError(Object.assign(new Error('offline'), { code: 'CANVAS_NETWORK_ERROR' }), en)).toBe(catalogs.en['errors.network'])
    expect(localizeRequestError(Object.assign(new Error('logged out'), { status: 401 }), en)).toBe(catalogs.en['errors.unauthorized'])
    expect(raw.message).toBe('内部说明')
  })
})
