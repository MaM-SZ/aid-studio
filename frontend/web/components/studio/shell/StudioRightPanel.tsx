'use client'

import { localizeRequestError } from '@/i18n/locale'
import { useUiLanguage, translateCurrentUi } from '@/i18n/UiLanguageProvider'
import { Activity, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, message } from 'antd'
import {
  SkinOutlined,
  SettingOutlined
} from '@ant-design/icons'
import AgentConversationPanel from '@/components/common/agent-conversation/AgentConversationPanel'
import { useStudioUiStore } from '@/stores/studioUi'
import { useCreationStore } from '@/stores/creation'
import { useCreateFlowGlobalSettingModal } from '@/hooks/useCreateFlowGlobalSettingModal'
import { useStudioFlowRuntime } from '../flow/StudioFlowRuntimeProvider'
import {
  isStudioFlowProjectConfigCompatible,
  studioFlowConversationScopeKey
} from '@/utils/studio/studioFlowAssistant'
import {
  isCreationModeDisabledForScriptType,
  isScriptTypeLockedToPlot
} from '@/utils/creationModeUiRules'
import { StudioFlowAgentContextCard } from '../flow/agent/StudioFlowAgentContextCard'
import { StudioFlowSeriesSplitWizard } from '../flow/agent/StudioFlowSeriesSplitWizard'
import { StudioFlowStoryScriptAgentShell } from '../flow/agent/StudioFlowStoryScriptAgentShell'
import { StudioFlowSetupSummary } from '../flow/agent/StudioFlowSetupSummary'
import { useStudioFlowAutoPipeline } from '@/hooks/studio/useStudioFlowAutoPipeline'
import {
  resolveStudioFlowBatchSelection
} from '@/utils/studio/studioFlowBatchSelection'
import { useStudioFlowBatchActions } from '@/hooks/studio/useStudioFlowBatchActions'
import { useStudioPanelPresence, useStudioExitingPanelRef } from '@/hooks/studio/useStudioPanelPresence'
import { StudioFreeAgentPanel } from './StudioFreeAgentPanel'
import { StudioCanvasAssistantPanel } from './StudioCanvasAssistantPanel'
import { StudioOverlayActiveContext } from '@/hooks/studio/useStudioEscapeLayer'

export function StudioRightPanel({ readOnly = false, canvasProjectId }: { readOnly?: boolean; canvasProjectId?: string | null }) {
  const collapsed = useStudioUiStore((state) => state.rightCollapsed)
  const setCollapsed = useStudioUiStore((state) => state.setRightCollapsed)
  const studioMode = useStudioUiStore((state) => state.studioMode)
  const { rendered, exiting } = useStudioPanelPresence(!collapsed)
  const panelRef = useStudioExitingPanelRef(exiting)
  const scopeKey = useStudioUiStore((state) => state.scopeKey)
  const [openedScope, setOpenedScope] = useState<string>()
  const restoreOrbFocus = useRef(false)
  useEffect(() => {
    if (!collapsed && studioMode === 'free') setOpenedScope(scopeKey)
  }, [collapsed, scopeKey, studioMode])
  useLayoutEffect(() => {
    if (rendered || !restoreOrbFocus.current) return
    restoreOrbFocus.current = false
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body) {
        document.querySelector<HTMLButtonElement>('[data-studio-guide="liquid-orb"]:not([hidden])')?.focus({ preventScroll: true })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [rendered])

  if (studioMode === 'free') {
    if (readOnly || (!rendered && openedScope !== scopeKey)) return null
    return (
      <StudioOverlayActiveContext.Provider value={!collapsed}>
        <Activity key={scopeKey} mode={rendered ? 'visible' : 'hidden'}>
          <StudioFreeAgentPanel exiting={exiting}>
            {(panelProps) => (
              <StudioCanvasAssistantPanel
                {...panelProps}
                key={canvasProjectId}
                canvasProjectId={canvasProjectId}
                onClose={() => {
                  restoreOrbFocus.current = true
                  setCollapsed(true)
                }}
              />
            )}
          </StudioFreeAgentPanel>
        </Activity>
      </StudioOverlayActiveContext.Provider>
    )
  }

  if (!rendered) return null
  return (
    <aside
      ref={panelRef}
      className={`studio-right-panel absolute inset-y-3.5 right-3.5 z-[12] flex min-h-0 min-w-0 w-[min(27.5rem,calc(100%-1.75rem))] max-w-[calc(100%-1.75rem)] flex-col overflow-hidden max-[1440px]:w-[min(20.75rem,calc(100%-1.75rem))] max-[1100px]:w-[min(19rem,calc(100%-1.75rem))]${exiting ? ' is-exiting' : ''}`}
      data-studio-guide="conversation"
      aria-hidden={exiting}
      inert={exiting}
    >
      <div className="studio-right-panel__content flex min-h-0 min-w-0 flex-1 flex-col overflow-auto pb-2.5">
        <StudioFlowAgentConsolePanel onClose={() => setCollapsed(true)} />
      </div>
    </aside>
  )
}

function StudioFlowAgentConsolePanel({ onClose }: { onClose: () => void }) {
  const { t } = useUiLanguage()
  const runtime = useStudioFlowRuntime()
  const nodes = useStudioUiStore((state) => state.nodes)
  const selectedNodeIds = useStudioUiStore((state) => state.selectedNodeIds)
  const selectNodes = useStudioUiStore((state) => state.selectNodes)
  const selectedFlowNodes = useMemo(() => {
    const selected = new Set(selectedNodeIds)
    return nodes.filter((node) => selected.has(node.id) && node.data.flowBinding)
  }, [nodes, selectedNodeIds])
  const batchSelection = useMemo(
    () => (selectedFlowNodes.length >= 2 ? resolveStudioFlowBatchSelection(selectedFlowNodes) : null),
    [selectedFlowNodes]
  )
  const { runBatch } = useStudioFlowBatchActions()
  const [batchRunning, setBatchRunning] = useState(false)
  const [seriesSplitOpen, setSeriesSplitOpen] = useState(false)
  const projectType = useCreationStore((state) => state.currentProjectType)
  const runSelectedBatch = () => {
    if (!batchSelection?.ok) return
    setBatchRunning(true)
    void runBatch(batchSelection.intent, batchSelection.nodes).finally(() => setBatchRunning(false))
  }
  const removeSelectedNode = (nodeId: string) => {
    selectNodes(selectedNodeIds.filter((id) => id !== nodeId))
  }
  const contextChips = selectedFlowNodes.length ? (
    <StudioFlowAgentContextCard
      nodes={selectedFlowNodes}
      batchSelection={batchSelection}
      batchRunning={batchRunning}
      onRemove={removeSelectedNode}
      onFocus={(nodeId) => selectNodes([nodeId])}
      onRunBatch={runSelectedBatch}
    />
  ) : null
  const globalSettingStore = useCreationStore((state) => state.formData.globalSetting)
  const projectId = useCreationStore((state) => state.currentProjectId)
  const episodeId = useCreationStore((state) => state.currentEpisodeId)
  const config = useCreateFlowGlobalSettingModal()
  const [saving, setSaving] = useState(false)
  const resolvedEpisodeId = runtime?.episodeId ?? episodeId ?? 0
  const scopeKey = studioFlowConversationScopeKey(projectId, resolvedEpisodeId)
  const syncGlobalSettingDraftFromStore = config.syncGlobalSettingDraftFromStore
  const agentReady = isStudioFlowProjectConfigCompatible(globalSettingStore)
  const draft = config.creationGlobalSettingDraft
  const styleReady = Boolean(draft.selectedStyle?.id || draft.selectedStyle?.name)
  const allComplete = isStudioFlowProjectConfigCompatible(draft)
  const autoPipeline = useStudioFlowAutoPipeline(projectId, resolvedEpisodeId)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      syncGlobalSettingDraftFromStore()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [scopeKey, syncGlobalSettingDraftFromStore])

  const updateProjectChoice = <K extends 'creationMode' | 'aspectRatio' | 'scriptType' | 'modelStrategy'>(
    field: K,
    value: typeof draft[K]
  ) => {
    config.updateGlobalSettingDraftField(field, value)
  }

  const confirmSetup = async () => {
    if (!allComplete || saving || !isStudioFlowProjectConfigCompatible(draft)) return
    setSaving(true)
    try {
      const saved = await config.handleGlobalSettingConfirm({ navigateAfterSave: false })
      if (!saved) return
      await runtime?.refresh()
      message.success(translateCurrentUi('flow.configSaved'))
    } catch (error) {
      console.error('Project settings could not be saved', error)
      message.error(localizeRequestError(error, translateCurrentUi, translateCurrentUi('flow.configSaveFailed')))
    } finally {
      setSaving(false)
    }
  }

  if (agentReady && projectId) {
    return (
      <div className="studio-flow-agent-console">
        <StudioFlowSetupSummary draft={globalSettingStore} />
        {projectType === 'series' ? (
          <button
            type="button"
            className="studio-flow-series-split-link"
            onClick={() => setSeriesSplitOpen(true)}
          >
            {t('flow.splitSeries')}
          </button>
        ) : null}
        <StudioFlowStoryScriptAgentShell
          onClose={onClose}
          autoPipeline={autoPipeline}
          composerContextSlot={contextChips}
        />
        <StudioFlowSeriesSplitWizard
          open={seriesSplitOpen}
          projectId={projectId}
          onOpenChange={setSeriesSplitOpen}
          onCompleted={() => void runtime?.refresh({ taskIntent: 'read' })}
        />
      </div>
    )
  }

  return (
    <>
      <AgentConversationPanel
        title={t('flow.setupAssistant')}
        onClose={onClose}
        updateToken={scopeKey}
        scopeKey={scopeKey}
        emptySlot={null}
        composer={contextChips}
      >
        <article className="studio-flow-setup-message">
          <header><SettingOutlined /><strong>{t('flow.completeSetup')}</strong></header>
          <p>{t('flow.completeSetupHint')}</p>
          <button type="button" className={`studio-flow-setup-style${styleReady ? ' is-selected' : ''}`} onClick={() => runtime?.openEditor('global-setting')}>
            {draft.selectedStyle?.thumbnail
              ? <i className="studio-flow-setup-style__preview" style={{ backgroundImage: `url("${draft.selectedStyle.thumbnail.replace(/"/g, '%22')}")` }} />
              : <i><SkinOutlined /></i>}
            <span><small>{t('flow.creativeStyle')}</small><strong>{draft.selectedStyle?.name || t('settings.chooseStyle')}</strong></span>
          </button>
          <FlowChoiceGroup
            title={t('flow.creationMode')}
            disabled={!styleReady}
            value={draft.creationMode}
            options={[
              ['i2v', t('flow.i2v')],
              ['multi', t('flow.multi'), isCreationModeDisabledForScriptType('multi', draft.scriptType)],
              ['pro', t('flow.pro'), isCreationModeDisabledForScriptType('pro', draft.scriptType)],
              ['auto_grid', t('flow.autoGrid'), isCreationModeDisabledForScriptType('auto_grid', draft.scriptType)]
            ]}
            onChange={(value) => {
              const creationMode = value as typeof draft.creationMode
              updateProjectChoice('creationMode', creationMode)
              if (isScriptTypeLockedToPlot(creationMode)) {
                config.updateGlobalSettingDraftField('scriptType', 'plot')
              }
            }}
          />
          <FlowChoiceGroup
            title={t('flow.aspectRatio')}
            disabled={!draft.creationMode}
            value={draft.aspectRatio}
            options={[['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1'], ['4:3', '4:3'], ['3:4', '3:4'], ['21:9', '21:9']]}
            onChange={(value) => updateProjectChoice('aspectRatio', value as typeof draft.aspectRatio)}
          />
          <FlowChoiceGroup
            title={t('flow.scriptType')}
            disabled={!draft.aspectRatio}
            value={draft.scriptType}
            options={[
              ['plot', t('flow.plot')],
              ['monologue', t('flow.monologue'), isCreationModeDisabledForScriptType(draft.creationMode, 'monologue')]
            ]}
            onChange={(value) => updateProjectChoice('scriptType', value as typeof draft.scriptType)}
          />
          <FlowChoiceGroup
            title={t('flow.modelStrategy')}
            disabled={!draft.scriptType}
            value={draft.modelStrategy}
            options={[['economy', t('flow.economy')], ['performance', t('flow.performance')]]}
            onChange={(value) => updateProjectChoice('modelStrategy', value as typeof draft.modelStrategy)}
          />
          <Button block type="primary" disabled={!allComplete} loading={saving} onClick={() => void confirmSetup()}>
            {t('flow.saveAndCreate')}
          </Button>
        </article>
      </AgentConversationPanel>
      {projectId ? (
        <StudioFlowSeriesSplitWizard
          open={seriesSplitOpen}
          projectId={projectId}
          onOpenChange={setSeriesSplitOpen}
          onCompleted={() => void runtime?.refresh({ taskIntent: 'read' })}
        />
      ) : null}
    </>
  )
}

function FlowChoiceGroup({
  title,
  value,
  options,
  disabled,
  onChange
}: {
  title: string
  value: string
  options: Array<[string, string, boolean?]>
  disabled?: boolean
  onChange: (value: string) => void
}) {
  return (
    <section className="studio-flow-choice-group">
      <strong>{title}</strong>
      <div>
        {options.map(([key, label, optionDisabled]) => (
          <button key={key} type="button" disabled={disabled || optionDisabled} className={value === key ? 'is-selected' : ''} onClick={() => onChange(key)}>
            {label}
          </button>
        ))}
      </div>
    </section>
  )
}
