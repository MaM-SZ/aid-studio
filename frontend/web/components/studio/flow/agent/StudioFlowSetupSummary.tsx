'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { Button } from 'antd'
import { EditOutlined, EyeOutlined, SettingOutlined, SkinOutlined } from '@ant-design/icons'
import type { GlobalSettingData } from '@/types'
import { useStudioUiStore } from '@/stores/studioUi'
import { hasImmediateProjectConfigAssetLock } from '@/utils/projectConfigAssetGuard'
import { useStudioFlowRuntime } from '../StudioFlowRuntimeProvider'

import { creationModeLabels, scriptTypeLabels } from '@/i18n/workflowLabels'
export function StudioFlowSetupSummary({ draft }: { draft: GlobalSettingData }) {
  const { t } = useUiLanguage()
  const runtime = useStudioFlowRuntime()
  const nodes = useStudioUiStore((state) => state.nodes)
  const contentLocked = hasImmediateProjectConfigAssetLock({
    styleLocked: draft.styleLocked === true,
    nodes
  })
  return (
    <article className="studio-flow-setup-summary">
      <header>
        <SettingOutlined />
        <strong>{t('flow.settings')}</strong>
        <Button
          type="text"
          size="small"
          icon={contentLocked ? <EyeOutlined /> : <EditOutlined />}
          onClick={() => runtime?.openEditor('global-setting')}
        >
          {t(contentLocked ? 'flow.viewSettings' : 'flow.editSettings')}
        </Button>
      </header>
      <div className="studio-flow-setup-summary__chips">
        <span className="studio-flow-setup-summary__chip">
          {draft.selectedStyle?.thumbnail ? (
            <i
              className="studio-flow-setup-style__preview"
              style={{ backgroundImage: `url("${String(draft.selectedStyle.thumbnail).replace(/"/g, '%22')}")` }}
            />
          ) : (
            <SkinOutlined />
          )}
          {draft.selectedStyle?.name || t('flow.noStyle')}
        </span>
        <span className="studio-flow-setup-summary__chip">
          {draft.creationMode && t(creationModeLabels[draft.creationMode])}
        </span>
        <span className="studio-flow-setup-summary__chip">{draft.aspectRatio}</span>
        <span className="studio-flow-setup-summary__chip">
          {t(scriptTypeLabels[draft.scriptType] ?? 'flow.plot')}
        </span>
      </div>
      <p>{t('flow.setupSummaryHint')}</p>
    </article>
  )
}
