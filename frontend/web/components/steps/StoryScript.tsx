'use client'

import { localizeRequestError } from '@/i18n/locale'
import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { forwardRef, useContext, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  CommentOutlined,
  CopyOutlined,
  DeleteOutlined,
  FileTextOutlined,
  HistoryOutlined,
  RedoOutlined,
  UndoOutlined,
  UploadOutlined
} from '@ant-design/icons'
import { Button, Drawer, message, Modal, Spin } from 'antd'
import agentIconRaw from '~/assets/img/home/agent-icon.svg'
import RichTextEditor, { type RichTextEditorHandle } from '~/components/common/RichTextEditor'
import { getRouteLikeSnapshot } from '~/hooks/useRouteLike'
import { useStoryScriptAutoSave } from '~/hooks/useStoryScriptAutoSave'
import { useScriptLimits } from '~/hooks/useScriptLimits'
import { useCreationStore } from '~/stores/creation'
import type { ScriptDetailRow } from '~/types/business-api'
import { assetUrl } from '~/utils/assetUrl'
import { userScriptDelete, userScriptList } from '~/utils/businessApi'
import {
  htmlPlainTextLength,
  htmlToPlainText,
  htmlPureTextCharCount,
  isHtmlContentEmpty,
  resolveStoryScriptEditorHtmlAfterApiLoad
} from '~/utils/htmlPlain'
import {
  formatEditorSelectionLocation,
  type EditorTextReplacement,
  type EditorTextSelection,
  type EditorTextSelectionChange
} from '~/utils/quill/editorTextSelection'
import { resolveStoryScriptSaveContext } from '~/utils/storyScriptSaveContext'
import { saveStoryScriptAsNewVersion } from '~/utils/storyScriptVersionSave'
import { formatStoryScriptAutosaveHint } from '~/utils/storyScriptAutosaveHint'
import { createFlowShellContext } from '~/utils/createFlowInjection'
import ImportScriptModal from './ImportScriptModal'
import './story-script.css'

const agentIconUrl = assetUrl(agentIconRaw)

interface Props {
  value: string
  description?: string
  onChange: (value: string) => void
  agentOpen?: boolean
  agentPanelId?: string
  agentTriggerId?: string
  onAgentToggle?: () => void
  onAgentReference?: (selection: EditorTextSelection) => void
}

export interface StoryScriptHandle {
  focusEditor: () => boolean
  applyAgentSelectionEdit: (
    selection: EditorTextSelection,
    replacement: string
  ) => 'applied' | 'stale' | 'empty' | 'limit' | 'unavailable'
  applyAgentSelectionEdits: (
    replacements: readonly EditorTextReplacement[]
  ) => 'applied' | 'stale' | 'empty' | 'limit' | 'unavailable'
}

const MAX_UNDO_HISTORY_SIZE = 50
const HISTORY_PAGE_SIZE = 20

function sortScriptVersions(rows: ScriptDetailRow[]): ScriptDetailRow[] {
  const statusRank = (status?: number) => (status === 1 ? 0 : status === 0 ? 1 : 2)
  return [...rows].sort((a, b) => {
    const rankDiff = statusRank(a.status) - statusRank(b.status)
    if (rankDiff !== 0) return rankDiff
    return Number(b.comicVersion || 0) - Number(a.comicVersion || 0)
  })
}

function confirmAction(title: string, content: string, okText: string): Promise<boolean> {
  return new Promise((resolve) => {
    Modal.confirm({
      title,
      content,
      okText,
      cancelText: '取消',
      onOk: () => resolve(true),
      onCancel: () => resolve(false)
    })
  })
}

export const StoryScript = forwardRef<StoryScriptHandle, Props>(function StoryScript(
  {
    value = '',
    description: _description = '撰写或导入剧本内容',
    onChange,
    agentOpen = false,
    agentPanelId,
    agentTriggerId,
    onAgentToggle,
    onAgentReference
  },
  forwardedRef
) {
  const { language, t } = useUiLanguage()
  const currentProjectType = useCreationStore((s) => s.currentProjectType)
  const createFlowShell = useContext(createFlowShellContext)
  const editorRef = useRef<RichTextEditorHandle | null>(null)

  const scriptLimits = useScriptLimits()
  const scriptMaxLength = currentProjectType === 'series'
    ? scriptLimits?.episodeMaxChars : scriptLimits?.movieMaxChars

  const [localContent, setLocalContent] = useState(value)
  const [lastExternalValue, setLastExternalValue] = useState(value)
  const [showHistoryPanel, setShowHistoryPanel] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)
  const [textSelection, setTextSelection] = useState<EditorTextSelectionChange | null>(null)

  useImperativeHandle(
    forwardedRef,
    () => ({
      focusEditor: () => {
        if (!editorRef.current) return false
        editorRef.current.focus()
        return true
      },
      applyAgentSelectionEdit: (selection, replacement) =>
        editorRef.current?.replaceTextSelection(selection, replacement) ?? 'unavailable',
      applyAgentSelectionEdits: (replacements) =>
        editorRef.current?.replaceTextSelections(replacements) ?? 'unavailable'
    }),
    []
  )

  const [expandedHistoryId, setExpandedHistoryId] = useState<number | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false)
  const [historyPage, setHistoryPage] = useState(1)
  const [historyTotal, setHistoryTotal] = useState(0)
  const [historyVersions, setHistoryVersions] = useState<ScriptDetailRow[]>([])
  const [history, setHistory] = useState<{ stack: string[]; index: number }>({
    stack: [],
    index: -1
  })

  const canUndo = history.index > 0
  const canRedo = history.index < history.stack.length - 1
  const hasEditorText = !isHtmlContentEmpty(localContent)

  if (lastExternalValue !== value) {
    setLastExternalValue(value)
    if (textSelection) setTextSelection(null)
    if (localContent !== value) {
      setLocalContent(value)
      setHistory((current) =>
        current.stack.length === 0 ? { stack: [value], index: 0 } : current
      )
    }
  }

  const saveToHistory = (content: string) => {
    setHistory((current) => {
      if (current.stack[current.index] === content) return current
      const stack = current.stack.slice(0, current.index + 1)
      stack.push(content)
      if (stack.length > MAX_UNDO_HISTORY_SIZE) stack.shift()
      return { stack, index: stack.length - 1 }
    })
  }

  const applyEditorContent = (html: string) => {
    setLocalContent(html)
    onChange(html)
    saveToHistory(html)
  }

  const { queueEdit, flushAutoSave: flushLatestEditorContent, saveState } =
    useStoryScriptAutoSave(applyEditorContent)

  useEffect(() => {
    if (!createFlowShell?.registerStoryScriptFlush) return
    createFlowShell.registerStoryScriptFlush(flushLatestEditorContent)
    return () => createFlowShell.registerStoryScriptFlush?.(null)
  }, [createFlowShell, flushLatestEditorContent])

  const handleContentChange = (html: string) => {
    applyEditorContent(html)
    queueEdit(html)
  }

  const handleUndo = () => {
    if (!canUndo) return
    const newIndex = history.index - 1
    const content = history.stack[newIndex]
    setHistory({ stack: history.stack, index: newIndex })
    setLocalContent(content)
    onChange(content)
    queueEdit(content)
  }

  const handleRedo = () => {
    if (!canRedo) return
    const newIndex = history.index + 1
    const content = history.stack[newIndex]
    setHistory({ stack: history.stack, index: newIndex })
    setLocalContent(content)
    onChange(content)
    queueEdit(content)
  }

  const handleCopy = async () => {
    if (isHtmlContentEmpty(localContent)) {
      message.warning(t('script.noCopy'))
      return
    }
    try {
      await navigator.clipboard.writeText(htmlToPlainText(localContent))
      message.success(t('script.copied'))
    } catch {
      message.error(t('script.copyFailed'))
    }
  }

  const handleClear = () => {
    if (isHtmlContentEmpty(localContent)) return
    Modal.confirm({
      title: t('script.confirmClear'),
      content: t('script.confirmClearDetail'),
      onOk: () => {
        setLocalContent('')
        onChange('')
        queueEdit('')
        setHistory({ stack: [''], index: 0 })
        message.success(t('script.cleared'))
      }
    })
  }

  function beforeScriptImport(): Promise<boolean> {
    if (scriptMaxLength === undefined) {
      message.warning(t('script.limitUnavailable'))
      return Promise.resolve(false)
    }
    if (isHtmlContentEmpty(localContent)) return Promise.resolve(true)
    return confirmAction(t('script.confirmOverwrite'), t('script.confirmOverwriteDetail'), t('common.confirm'))
  }

  const handleImport = (content: string) => {
    const pureLen = htmlPureTextCharCount(content)
    if (scriptMaxLength !== undefined && pureLen > scriptMaxLength) {
      message.warning(
        t('script.importLimit', { limit: scriptMaxLength.toLocaleString(language) })
      )
      return
    }
    handleContentChange(content)
    message.success(t('script.imported'))
    setShowImportModal(false)
  }

  async function resolveSaveContext() {
    return resolveStoryScriptSaveContext(useCreationStore.getState(), getRouteLikeSnapshot())
  }

  async function loadHistory(pageNum: number, append: boolean) {
    const ctx = await resolveSaveContext()
    if (!ctx) {
      message.warning(t('script.missingProject'))
      return
    }
    if (append) setHistoryLoadingMore(true)
    else setHistoryLoading(true)
    try {
      const result = await userScriptList({
        ...ctx,
        pageNum,
        pageSize: HISTORY_PAGE_SIZE
      })
      setHistoryVersions((current) => {
        const source = append ? [...current, ...result.rows] : result.rows
        const deduped = Array.from(new Map(source.map((row) => [row.id, row])).values())
        return sortScriptVersions(deduped)
      })
      setHistoryPage(pageNum)
      setHistoryTotal(result.total)
    } catch (error: unknown) {
      const err = error as { msg?: string; message?: string }
      message.error(localizeRequestError(err, t, t('script.historyFailed')))
    } finally {
      setHistoryLoading(false)
      setHistoryLoadingMore(false)
    }
  }

  const openHistoryPanel = async () => {
    setShowHistoryPanel(true)
    const result = await flushLatestEditorContent()
    if (result === 'conflict') message.warning(t('script.resolveConflict'))
    await loadHistory(1, false)
  }

  const restoreVersion = async (version: ScriptDetailRow) => {
    if (version.status !== 2) return
    const flushResult = await flushLatestEditorContent()
    if (flushResult === 'conflict') {
      message.warning(t('script.resolveConflict'))
      return
    }
    if (flushResult === 'error') {
      message.error(t('script.pendingChanges'))
      return
    }
    const confirmed = await confirmAction(
      t('script.restoreHistory'),
      t('script.restoreDetail'),
      t('script.confirmRestore')
    )
    if (!confirmed) return

    const ctx = await resolveSaveContext()
    if (!ctx) return
    try {
      const originalText = String(version.originalText ?? '')
      if (htmlPlainTextLength(originalText) === 0) {
        message.warning(t('script.emptyVersion'))
        return
      }
      const row = await saveStoryScriptAsNewVersion(ctx, originalText, (server) => {
        applyEditorContent(
          resolveStoryScriptEditorHtmlAfterApiLoad(String(server?.originalText ?? ''), '')
        )
      })
      if (!row) return
      applyEditorContent(
        resolveStoryScriptEditorHtmlAfterApiLoad(String(row.originalText ?? originalText), '')
      )
      message.success(t('script.restored'))
      await loadHistory(1, false)
    } catch (error: unknown) {
      const err = error as { msg?: string; message?: string }
      message.error(localizeRequestError(err, t, t('script.restoreFailed')))
    }
  }

  const deleteVersion = async (version: ScriptDetailRow) => {
    if (version.status !== 2) return
    const confirmed = await confirmAction(
      t('script.deleteRevision'),
      t('script.deleteVersionConfirm', { version: Number(version.comicVersion) || '-' }),
      t('common.delete')
    )
    if (!confirmed) return
    try {
      await userScriptDelete(Number(version.id))
      if (expandedHistoryId === version.id) setExpandedHistoryId(null)
      message.success(t('script.deletedVersion'))
      await loadHistory(1, false)
    } catch (error: unknown) {
      const err = error as { msg?: string; message?: string }
      message.error(localizeRequestError(err, t, t('script.deleteVersionFailed')))
    }
  }

  const formatTime = (time?: string | null) => {
    if (!time) return '-'
    const date = new Date(time.replace(' ', 'T'))
    if (Number.isNaN(date.getTime())) return time
    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  const historyTitle = (version: ScriptDetailRow) => {
    if (version.status === 1) return t('script.currentVersion', { version: Number(version.comicVersion) || 1 })
    if (version.status === 0) return t('script.draftVersion', { version: Number(version.comicVersion) || '-' })
    return t('script.olderVersion', { version: Number(version.comicVersion) || '-' })
  }

  const autosaveHintText = formatStoryScriptAutosaveHint(saveState.status, saveState.lastSavedAt, language, t)
  const autosaveHintClassName =
    saveState.status === 'error'
      ? ' is-error'
      : saveState.status === 'conflict'
        ? ' is-conflict'
        : ''
  const scriptCharCount = htmlPureTextCharCount(localContent)
  const scriptCharCountAtLimit = scriptMaxLength !== undefined && scriptCharCount >= scriptMaxLength

  return (
    <div className="story-script create-step-story-script">
      <div className="toolbar">
        <div className={`toolbar-left${hasEditorText ? ' toolbar-left--has-text' : ''}`}>
          <button className="toolbar-btn" onClick={handleUndo} disabled={!canUndo} title={t('canvas.undo')}>
            <UndoOutlined />
            <span>{t('canvas.undo')}</span>
          </button>
          <button className="toolbar-btn" onClick={handleRedo} disabled={!canRedo} title={t('canvas.redo')}>
            <RedoOutlined />
            <span>{t('canvas.redo')}</span>
          </button>
          <button className="toolbar-btn" onClick={handleCopy} title={t('script.copy')}>
            <CopyOutlined />
            <span>{t('script.copy')}</span>
          </button>
          <button className="toolbar-btn" onClick={handleClear} title={t('script.clear')}>
            <DeleteOutlined />
            <span>{t('script.clear')}</span>
          </button>
        </div>
        <div className="toolbar-right">
          {onAgentToggle ? (
            <div className={`agent-btn-slot${agentOpen ? ' is-collapsed' : ''}`}>
              <Button
                id={agentTriggerId}
                onClick={onAgentToggle}
                className="agent-btn"
                aria-label={t('script.aiOpen')}
                aria-expanded={agentOpen}
                aria-controls={agentPanelId}
                aria-hidden={agentOpen}
                tabIndex={agentOpen ? -1 : 0}
                icon={<img src={agentIconUrl} alt="" className="agent-btn__icon" />}
              >
                {t('script.ai')}
              </Button>
            </div>
          ) : null}
          <Button
            onClick={() => setShowImportModal(true)}
            className="import-btn"
            icon={<UploadOutlined />}
          >
            {t('script.importEpisode')}
          </Button>
          <Button onClick={openHistoryPanel} className="history-btn" icon={<HistoryOutlined />}>
            {t('script.versions')}
          </Button>
        </div>
      </div>

      <div className="editor-container">
        {onAgentReference &&
        textSelection &&
        typeof document !== 'undefined' &&
        textSelection.anchor.bottom >= 0 &&
        textSelection.anchor.top <= window.innerHeight
          ? createPortal(
              <button
                type="button"
                className="story-script-selection-action"
                aria-label={t('script.annotate')}
                title={formatEditorSelectionLocation(textSelection.selection)}
                style={{
                  left: Math.min(
                    Math.max(12, textSelection.anchor.left + 8),
                    Math.max(12, window.innerWidth - 144)
                  ),
                  top:
                    textSelection.anchor.bottom + 44 <= window.innerHeight
                      ? textSelection.anchor.bottom + 8
                      : Math.max(8, textSelection.anchor.top - 40)
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onAgentReference(textSelection.selection)
                  setTextSelection(null)
                }}
              >
                <CommentOutlined />
                {t('script.annotate')}
              </button>,
              document.body
            )
          : null}
        <RichTextEditor
          ref={editorRef}
          value={localContent}
          onChange={handleContentChange}
          className="script-editor"
          placeholder={t('script.placeholder')}
          minHeight="0px"
          maxLength={scriptMaxLength}
          countPureTextOnly
          showCount={false}
          onTextSelectionChange={setTextSelection}
        />
        <div className="story-script-editor-footer" aria-live="polite">
          <span
            className={`story-script-autosave-hint${autosaveHintClassName}`}
          >
            {autosaveHintText}
          </span>
          <span
            className={`story-script-char-count${scriptCharCountAtLimit ? ' is-limit' : ''}`}
          >
            {scriptCharCount}{scriptMaxLength !== undefined ? `/${scriptMaxLength}` : ''}
          </span>
        </div>
      </div>

      <Drawer
        open={showHistoryPanel}
        onClose={() => setShowHistoryPanel(false)}
        destroyOnHidden
        rootStyle={{ pointerEvents: 'none' }}
        styles={{ mask: { pointerEvents: showHistoryPanel ? 'auto' : 'none' } }}
        placement="right"
        size={440}
        rootClassName="create-theme-drawer"
        className="history-drawer"
        title={
          <div className="drawer-title">
            <HistoryOutlined />
            <span>{t('script.versions')}</span>
          </div>
        }
      >
        {historyLoading ? (
          <div className="history-loading"><Spin /></div>
        ) : historyVersions.length === 0 ? (
          <div className="empty-history">
            <FileTextOutlined className="empty-icon" />
            <p>{t('script.emptyHistory')}</p>
          </div>
        ) : (
          <div className="history-list">
            {historyVersions.map((version) => {
              const expanded = expandedHistoryId === version.id
              const content = String(version.originalText ?? '')
              return (
                <div
                  key={version.id}
                  className={`history-item${expanded ? ' active' : ''}`}
                  onClick={() => setExpandedHistoryId(expanded ? null : Number(version.id))}
                >
                  <div className="history-header">
                    <span className="history-title">{historyTitle(version)}</span>
                    <span className="history-time">
                      {formatTime(version.updateTime || version.createTime)}
                    </span>
                  </div>
                  <div className="history-preview">{content || t('script.emptyContent')}</div>
                  {expanded && <pre className="history-full-content">{content || t('script.emptyContent')}</pre>}
                  <div className="history-actions">
                    {version.status === 2 ? (
                      <>
                        <Button
                          size="small"
                          type="link"
                          className="story-script-history-action story-script-history-action--restore"
                          onClick={(event) => {
                            event.stopPropagation()
                            void restoreVersion(version)
                          }}
                        >
                          {t('script.restore')}
                        </Button>
                        <Button
                          size="small"
                          type="link"
                          className="story-script-history-action story-script-history-action--delete"
                          onClick={(event) => {
                            event.stopPropagation()
                            void deleteVersion(version)
                          }}
                        >
                          {t('common.delete')}
                        </Button>
                      </>
                    ) : (
                      <span className="history-readonly">{t('script.readonly')}</span>
                    )}
                  </div>
                </div>
              )
            })}
            {historyVersions.length < historyTotal && (
              <Button
                className="history-load-more"
                loading={historyLoadingMore}
                onClick={() => void loadHistory(historyPage + 1, true)}
              >
                {t('script.loadMore')}
              </Button>
            )}
          </div>
        )}
      </Drawer>

      <ImportScriptModal
        open={showImportModal}
        acceptAssetType="script"
        onOpenChange={setShowImportModal}
        beforeScriptImport={beforeScriptImport}
        currentScriptMaxChars={scriptMaxLength}
        onImport={handleImport}
      />
    </div>
  )
})

export default StoryScript
