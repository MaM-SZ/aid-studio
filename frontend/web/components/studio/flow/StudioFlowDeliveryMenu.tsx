'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { Button, Dropdown, Tooltip } from 'antd'
import { ExportOutlined } from '@ant-design/icons'
import { useStudioFlowPublishExportContext } from './StudioFlowPublishExportProvider'

export function StudioFlowDeliveryMenu({
  compact = false,
  disabled = false
}: {
  compact?: boolean
  disabled?: boolean
}) {
  const { t } = useUiLanguage()
  const publishExport = useStudioFlowPublishExportContext()
  if (!publishExport) return null

  const {
    exportMenuOpen,
    onExportMenuOpenChange,
    previewExportBusy,
    onExportFullVideo,
    onExportSegments,
    publishToCasePlazaDisabled,
    publishToCasePlazaTooltip,
    getPublishTooltipPopupContainer,
    onPublishToCasePlaza
  } = publishExport

  const menu = (
    <div className="studio-flow-delivery-menu" role="menu" aria-label={t('export.title')}>
      <div className="studio-flow-delivery-menu__title">{t('export.title')}</div>
      <button
        type="button"
        className="studio-flow-delivery-menu__btn"
        role="menuitem"
        disabled={previewExportBusy}
        onClick={() => void onExportFullVideo()}
      >
        {t('export.full')}
      </button>
      <button
        type="button"
        className="studio-flow-delivery-menu__btn studio-flow-delivery-menu__btn--secondary"
        role="menuitem"
        disabled={previewExportBusy}
        onClick={() => void onExportSegments()}
      >
        {t('export.segments')}
      </button>
      {publishToCasePlazaDisabled ? (
        <Tooltip
          title={publishToCasePlazaTooltip}
          placement="left"
          styles={{ root: { zIndex: 11000, maxWidth: '280px' } }}
          getPopupContainer={getPublishTooltipPopupContainer}
        >
          <span className="studio-flow-delivery-menu__btn-wrap">
            <button type="button" className="studio-flow-delivery-menu__btn studio-flow-delivery-menu__btn--secondary" role="menuitem" disabled>
              {t('works.publish')}
            </button>
          </span>
        </Tooltip>
      ) : (
        <button
          type="button"
          className="studio-flow-delivery-menu__btn studio-flow-delivery-menu__btn--secondary"
          role="menuitem"
          disabled={previewExportBusy}
          onClick={onPublishToCasePlaza}
        >
          {t('works.publish')}
        </button>
      )}
    </div>
  )

  return (
    <Dropdown
      open={exportMenuOpen}
      trigger={['click']}
      placement="bottomRight"
      disabled={disabled}
      classNames={{ root: 'studio-flow-delivery-dropdown' }}
      onOpenChange={(open) => void onExportMenuOpenChange(open)}
      popupRender={() => menu}
    >
      <Button
        type={compact ? 'default' : 'primary'}
        size={compact ? 'middle' : 'small'}
        className={compact ? 'studio-flow-delivery-trigger--compact' : 'studio-flow-delivery-trigger'}
        icon={<ExportOutlined />}
        disabled={disabled || previewExportBusy}
        loading={previewExportBusy}
      >
        {compact ? t('export.delivery') : t('export.action')}
      </Button>
    </Dropdown>
  )
}
