'use client'

import { creationModeLabels, modelStrategyLabels, scriptTypeLabels } from '@/i18n/workflowLabels'
import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { CheckOutlined, InfoCircleOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons'
import { message } from 'antd'
import dialogSelectSelIconMod from '@/assets/img/icon/dialog-select-sel.svg'
import type { GlobalSettingData } from '~/types'
import {
  usePromptDictionary,
  buildStyleLibraryCardId,
  type StyleLibraryCard
} from '~/composables/usePromptDictionary'
import { EllipsisTooltip } from '~/components/common/EllipsisTooltip'
import { ShimmerImage } from '~/components/common/ShimmerImage'
import { StyleThumbnail } from '~/components/common/StyleThumbnail'
import { assetUrl } from '~/utils/assetUrl'
import { useGlobalSettingStyleLibrary } from './global-setting/useGlobalSettingStyleLibrary'
import GlobalSettingStyleFormModal, {
  type GlobalSettingStyleFormModalHandle
} from './global-setting/GlobalSettingStyleFormModal'
import StyleLibraryMorePanel from './global-setting/StyleLibraryMorePanel'
import './global-setting/global-setting.css'

const dialogSelectSelIcon = assetUrl(dialogSelectSelIconMod)

export interface GlobalSettingProps {
  modelValue: GlobalSettingData
  onModelValueChange: (value: GlobalSettingData) => void
  description?: string
  styleLibraryOnly?: boolean
  /** 外部业务锁：仅影响风格选择，不改写接口返回的 styleLocked。 */
  forceStyleLocked?: boolean
  styleLockHint?: string
  /** 风格卡片 CSS 宽度，用于请求 Retina 清晰图 */
  styleThumbSizePx?: number
}

/** 全局设置（画面比例 / 剧本类型 / 模型策略 / 创作模式 / 画面风格库），原 GlobalSetting.vue */
export function GlobalSetting({
  modelValue,
  onModelValueChange,
  // description 仅保留 props 契约（原模板中展示段已注释）
  description = '设定作品类型、画幅与创作策略',
  styleLibraryOnly = false,
  forceStyleLocked = false,
  styleLockHint = '',
  styleThumbSizePx = 160
}: GlobalSettingProps) {
  const { language, t } = useUiLanguage()
  void description

  const styleLocked = modelValue.styleLocked === true || forceStyleLocked === true
  const styleLockHintText = styleLockHint.trim()
    ? styleLockHint.trim()
    : t('settings.locked')
  const styleLockActionMessage = forceStyleLocked
    ? t('settings.storyboardLocked')
    : t('settings.assetLocked')

  // 事件回调读最新 props（新增风格回填等 async 流程）
  const modelValueRef = useRef(modelValue)
  modelValueRef.current = modelValue
  const emitRef = useRef(onModelValueChange)
  emitRef.current = onModelValueChange
  const styleLockedRef = useRef(styleLocked)
  styleLockedRef.current = styleLocked

  const VALID_ASPECT = useMemo(
    () => new Set<string>(['16:9', '9:16', '4:3', '3:4', '1:1', '21:9']),
    []
  )

  const {
    ensureLoaded,
    loaded: dictLoaded,
    aspectRatioEnumOptions,
    scriptTypeEnumOptions,
    creationModeEnumOptions,
    genModeEnumOptions
  } = usePromptDictionary()

  const aspectRatios = useMemo(
    () =>
      aspectRatioEnumOptions
        .filter((r) => VALID_ASPECT.has(r.value))
        .map((r) => ({
          value: r.value as GlobalSettingData['aspectRatio'],
          label: r.label
        })),
    [aspectRatioEnumOptions, VALID_ASPECT]
  )

  const scriptTypes = useMemo(
    () =>
      scriptTypeEnumOptions.map((r) => ({
        value: r.value as GlobalSettingData['scriptType'],
        label: r.label
      })),
    [scriptTypeEnumOptions]
  )

  const creationModes = useMemo(
    () =>
      creationModeEnumOptions.map((r) => ({
        value: r.value as GlobalSettingData['creationMode'],
        label: r.label
      })),
    [creationModeEnumOptions]
  )

  const modelStrategies = useMemo(
    () =>
      genModeEnumOptions.map((r) => ({
        value: r.value as GlobalSettingData['modelStrategy'],
        label: r.label
      })),
    [genModeEnumOptions]
  )

  const {
    styleScrollRootRef,
    mergedStyleList,
    styleLoadingMore,
    styleLoadError,
    styleHasMore,
    styleAppendTick,
    stylesLoaded,
    stylesLoadRevision,
    isStylePanelOpen,
    commonStylesLoaded,
    commonStylesLoadError,
    commonStyles,
    styleCategories,
    activeStyleCategoryCode,
    styleCategoriesLoading,
    styleCategoriesError,
    selectStyleCategory,
    selectedStyleShortcut,
    selectedStyleImageLoading,
    selectedStyleThumbnail,
    locatedStyleId,
    onFeaturedStylesScroll,
    locateSelectedStyle,
    selectStyle,
    isCurrentStyle,
    changeStylePanelOpen,
    toggleStylePanel,
    syncMyStylesFromCustom,
    loadAllStyles,
    getCustomStylesNow
  } = useGlobalSettingStyleLibrary({
    modelValue,
    onModelValueChange,
    styleLocked,
    styleLockActionMessage
  })

  // 浮层首次挂载、分类切换或翻页完成后补一次触底检测，避免短列表无法产生滚动事件。
  useEffect(() => {
    if (!isStylePanelOpen || !stylesLoaded) return undefined
    const frame = requestAnimationFrame(onFeaturedStylesScroll)
    return () => cancelAnimationFrame(frame)
  }, [isStylePanelOpen, stylesLoaded, mergedStyleList.length, onFeaturedStylesScroll])

  // 原 onMounted：确保字典已加载（风格列表加载在 useGlobalSettingStyleLibrary 内）
  useEffect(() => {
    void ensureLoaded()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 原 TransitionGroup(name="style-card-append")：仅上拉追加的新卡片做淡入上移，首屏/重载不动画
  const prevStyleIdsRef = useRef<Set<string>>(new Set())
  const lastStyleAppendTickRef = useRef(0)
  const [appendedStyleIds, setAppendedStyleIds] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    const currentIds = new Set(mergedStyleList.map((s) => s.id))
    if (styleAppendTick > 0 && styleAppendTick !== lastStyleAppendTickRef.current) {
      const fresh = new Set<string>()
      currentIds.forEach((id) => {
        if (!prevStyleIdsRef.current.has(id)) fresh.add(id)
      })
      if (fresh.size) setAppendedStyleIds(fresh)
    }
    lastStyleAppendTickRef.current = styleAppendTick
    prevStyleIdsRef.current = currentIds
  }, [styleAppendTick, mergedStyleList])

  // 更新值
  const updateValue = (key: keyof GlobalSettingData, value: any) => {
    onModelValueChange({
      ...modelValue,
      [key]: value
    })
  }

  const styleFormModalRef = useRef<GlobalSettingStyleFormModalHandle | null>(null)

  function openCreateStyleModal() {
    if (styleLockedRef.current) {
      message.warning(styleLockActionMessage)
      return
    }
    if (styleFormModalRef.current?.isCreatingStyle()) return
    if (activeStyleCategoryCode !== 'all') selectStyleCategory('all')
    changeStylePanelOpen(false)
    styleFormModalRef.current?.openCreateStyleModal()
  }

  /** 新增风格创建成功后：刷新列表置顶新风格，并（未锁定时）选中它 */
  async function handleStyleCreated(createdId: number) {
    await loadAllStyles(buildStyleLibraryCardId('custom', createdId))

    const newStyleId = buildStyleLibraryCardId('custom', createdId)
    const newStyle = getCustomStylesNow().find((s) => s.id === newStyleId)
    if (newStyle && !styleLockedRef.current) {
      emitRef.current({
        ...modelValueRef.current,
        selectedStyle: {
          id: newStyle.id,
          name: newStyle.name,
          thumbnail: newStyle.thumbnail,
          assetId: newStyle.assetId,
          sourceFlag: newStyle.sourceFlag,
          assetName: newStyle.assetName,
          promptText: newStyle.promptText
        },
        style: newStyle.name,
        styleSelectionTouched: true,
        myStyles: getCustomStylesNow().map((s) => ({
          id: s.id,
          name: s.name,
          thumbnail: s.thumbnail
        }))
      })
    } else {
      syncMyStylesFromCustom()
    }
  }

  /** 原 @keydown.enter.prevent / @keydown.space.prevent */
  function onCardActivateKeyDown(event: ReactKeyboardEvent, action: () => void) {
    if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return
    event.preventDefault()
    action()
  }

  function renderAddStyleCard() {
    return (
      <div
        key="add-style"
        className={`style-card add-style${styleLocked ? ' is-style-locked' : ''}`}
        role="button"
        tabIndex={styleLocked ? -1 : 0}
        aria-disabled={styleLocked}
        aria-label={styleLocked ? t('settings.addLocked') : t('settings.addStyle')}
        onClick={openCreateStyleModal}
        onKeyDown={(event) => onCardActivateKeyDown(event, openCreateStyleModal)}
      >
        <PlusOutlined className="add-icon" />
        <span className="add-text">{t('settings.addStyle')}</span>
      </div>
    )
  }

  function renderStyleCard(style: StyleLibraryCard) {
    const isActive = isCurrentStyle(style)
    const cardClass = [
      'style-card',
      isActive ? 'active' : '',
      style.featured ? 'featured' : '',
      styleLocked && !isActive ? 'is-style-locked' : '',
      locatedStyleId === style.id ? 'style-card--located' : '',
      appendedStyleIds.has(style.id) ? 'style-card-append-enter' : ''
    ]
      .filter(Boolean)
      .join(' ')

    return (
      <div
        key={style.id}
        data-style-card-id={style.id}
        className={cardClass}
        aria-disabled={styleLocked && !isActive}
        onClick={() => selectStyle(style)}
      >
        {style.featured && <span className="featured-badge">{t('settings.featured')}</span>}
        <span
          className={`style-selected-mark${isActive ? ' style-selected-mark--visible' : ''}`}
          aria-hidden="true"
        >
          <img src={dialogSelectSelIcon} alt="" className="style-selected-mark__icon" />
        </span>
        <span className="style-active-ring" aria-hidden="true" />

        <div className="style-thumb">
          <StyleThumbnail key={`${stylesLoadRevision}-${style.id}`} url={style.thumbnail || ''} width={styleThumbSizePx} name={style.name} />
        </div>
        <div className="style-overlay">
          <EllipsisTooltip title={style.name} />
        </div>
      </div>
    )
  }

  return (
    <div
      className="global-setting create-step-global-setting"
      data-onboarding="global-setting-form"
    >
      {/* <div class="content-header">
        <p class="step-description-text">{{ description }}</p>
      </div> */}

      <div className="setting-sections">
        {/* 选择画面比例 */}
        {!styleLibraryOnly && (
          <div className="setting-section">
            <h3 className="section-title">{t('settings.aspect')}</h3>
            {!dictLoaded ? (
              <p className="dict-placeholder">{t('common.loading')}</p>
            ) : !aspectRatios.length ? (
              <p className="dict-placeholder">{t('common.empty')}</p>
            ) : (
              <div className="option-group">
                {aspectRatios.map((ratio) => (
                  <div
                    key={ratio.value}
                    className={`option-card${modelValue.aspectRatio === ratio.value ? ' active' : ''}`}
                    onClick={() => updateValue('aspectRatio', ratio.value)}
                  >
                    <div className="option-checkbox">
                      {modelValue.aspectRatio === ratio.value && (
                        <CheckOutlined className="check-icon" />
                      )}
                    </div>
                    <span className="option-label">{ratio.label}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 选择剧本类型 */}
        {!styleLibraryOnly && (
          <div className="setting-section">
            <h3 className="section-title">{t('settings.scriptType')}</h3>
            {!dictLoaded ? (
              <p className="dict-placeholder">{t('common.loading')}</p>
            ) : !scriptTypes.length ? (
              <p className="dict-placeholder">{t('common.empty')}</p>
            ) : (
              <div className="option-group">
                {scriptTypes.map((type) => (
                  <div
                    key={type.value}
                    className={`option-card${modelValue.scriptType === type.value ? ' active' : ''}`}
                    onClick={() => updateValue('scriptType', type.value)}
                  >
                    <span className="option-label">{language === 'zh-CN' || !scriptTypeLabels[type.value]
                      ? type.label
                      : t(scriptTypeLabels[type.value])}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 选择模型策略 */}
        {!styleLibraryOnly && (
          <div className="setting-section">
            <h3 className="section-title">{t('settings.strategy')}</h3>
            {!dictLoaded ? (
              <p className="dict-placeholder">{t('common.loading')}</p>
            ) : !modelStrategies.length ? (
              <p className="dict-placeholder">{t('common.empty')}</p>
            ) : (
              <div className="option-group">
                {modelStrategies.map((strategy) => (
                  <div
                    key={strategy.value}
                    className={`option-card${modelValue.modelStrategy === strategy.value ? ' active' : ''}`}
                    onClick={() => updateValue('modelStrategy', strategy.value)}
                  >
                    <span className="option-label">{language === 'zh-CN' || !modelStrategyLabels[strategy.value]
                      ? strategy.label
                      : t(modelStrategyLabels[strategy.value])}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 选择创作模式 */}
        {!styleLibraryOnly && (
          <div className="setting-section">
            <h3 className="section-title">
              {t('settings.mode')}
              <InfoCircleOutlined className="info-icon" />
            </h3>
            {!dictLoaded ? (
              <p className="dict-placeholder">{t('common.loading')}</p>
            ) : !creationModes.length ? (
              <p className="dict-placeholder">{t('common.empty')}</p>
            ) : (
              <div className="option-group">
                {creationModes.map((mode) => (
                  <div
                    key={mode.value}
                    className={`option-card${modelValue.creationMode === mode.value ? ' active' : ''}`}
                    onClick={() => updateValue('creationMode', mode.value)}
                  >
                    <span className="option-label">{language === 'zh-CN' || !creationModeLabels[mode.value]
                      ? mode.label
                      : t(creationModeLabels[mode.value])}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 选择画面风格 */}
        <div className="setting-section">
          {/* <h3 class="section-title">
            选择画面风格
            <InfoCircleOutlined class="info-icon" />
          </h3> */}

          {styleLocked && <p className="style-lock-hint">{styleLockHintText}</p>}
          {/* 我的风格库 */}
          <div className="my-styles">
            <h4 className="subsection-title title-one">{t('settings.myStyles')}</h4>
            <div className="styles-grid">
              {selectedStyleShortcut && (
                <div
                  className="style-card active selected-style-shortcut"
                  role="button"
                  tabIndex={0}
                  aria-label={t('settings.locateStyle')}
                  onClick={() => void locateSelectedStyle()}
                  onKeyDown={(e) => onCardActivateKeyDown(e, () => void locateSelectedStyle())}
                >
                  <span className="current-style-badge">{t('settings.currentStyle')}</span>
                  <span
                    className="style-selected-mark style-selected-mark--visible"
                    aria-hidden="true"
                  >
                    <img src={dialogSelectSelIcon} alt="" className="style-selected-mark__icon" />
                  </span>
                  <span className="style-active-ring" aria-hidden="true" />

                  <div className="style-thumb">
                    {!selectedStyleThumbnail && selectedStyleImageLoading ? (
                      <ShimmerImage
                        alt={selectedStyleShortcut.name}
                        wrapperClass="style-thumb-shimmer"
                        imgClass="style-thumb-img"
                      />
                    ) : (
                      <StyleThumbnail url={selectedStyleThumbnail} width={styleThumbSizePx} name={selectedStyleShortcut.name} />
                    )}
                  </div>
                  <div className="style-overlay">
                    <EllipsisTooltip title={selectedStyleShortcut.name} />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 精选风格库 */}
          <div className="featured-styles">
            <div className="subsection-header">
              <h4 className="subsection-title">{t('settings.featuredStyles')}</h4>
              <button
                type="button"
                className="style-more-button"
                aria-expanded={isStylePanelOpen}
                aria-haspopup="dialog"
                onClick={toggleStylePanel}
              >
                <span>{t('settings.more')}</span>
                <RightOutlined className="style-more-button__arrow" aria-hidden="true" />
              </button>
            </div>
            {commonStylesLoadError ? (
              <p className="dict-placeholder">{t('settings.styleLoadFailed')}</p>
            ) : !commonStylesLoaded ? (
              <p className="dict-placeholder">{t('common.loading')}</p>
            ) : !commonStyles.length ? (
              <p className="dict-placeholder">{t('common.empty')}</p>
            ) : null}
            {commonStylesLoaded && !commonStylesLoadError && (
              <div className="styles-grid">
                {renderAddStyleCard()}
                {commonStyles.map(renderStyleCard)}
              </div>
            )}
          </div>

          <StyleLibraryMorePanel
            open={isStylePanelOpen}
            onOpenChange={changeStylePanelOpen}
            categories={styleCategories}
            categoriesLoading={styleCategoriesLoading}
            categoriesError={styleCategoriesError}
            activeCategoryCode={activeStyleCategoryCode}
            onSelectCategory={selectStyleCategory}
            categoryDisabled={!stylesLoaded || styleLoadingMore}
            scrollRootRef={styleScrollRootRef}
            onScroll={onFeaturedStylesScroll}
            loadError={styleLoadError}
            loaded={stylesLoaded}
            loadingMore={styleLoadingMore}
            hasMore={styleHasMore}
            hasItems={mergedStyleList.length > 0}
            appending={styleLoadingMore}
          >
            {mergedStyleList.map(renderStyleCard)}
          </StyleLibraryMorePanel>
        </div>
      </div>

      <GlobalSettingStyleFormModal
        ref={styleFormModalRef}
        styleLocked={styleLocked}
        styleLockActionMessage={styleLockActionMessage}
        onCreated={handleStyleCreated}
      />
    </div>
  )
}

export default GlobalSetting
