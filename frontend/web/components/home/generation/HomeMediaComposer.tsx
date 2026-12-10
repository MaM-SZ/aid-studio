'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from 'antd'
import { useStore } from 'zustand'
import { StudioCameraMovePanel } from '@/components/studio/composer/StudioCameraMovePanel'
import { StudioComposerFrame } from '@/components/studio/composer/StudioComposerFrame'
import { StudioComposerAttachmentButton } from '@/components/studio/composer/StudioComposerUploadButton'
import { StudioComposerDraftContext } from '@/components/studio/composer/studioComposerStoreContext'
import { StudioModelPicker } from '@/components/studio/composer/StudioModelPicker'
import { StudioParamsPopover } from '@/components/studio/composer/StudioParamsPopover'
import { StudioPromptAssistant } from '@/components/studio/composer/StudioPromptAssistant'
import { StudioStylePicker } from '@/components/studio/composer/StudioStylePicker'
import { StudioFreeThemeScope } from '@/components/studio/theme/StudioFreeThemeProvider'
import { useCanvasQuote } from '@/hooks/studio/useCanvasQuote'
import { useStudioModels } from '@/hooks/studio/useStudioCatalog'
import { createStudioComposerDraft } from '@/stores/studioUi'
import { useUserStore } from '@/stores/user'
import type { UserGenerationBaseRequest, UserGenerationResponse, UserImageGenerationRequest, UserVideoGenerationRequest } from '@/types/generation-api'
import { localizeRequestError } from '@/i18n/locale'
import { ossRemoteUploadSingle } from '@/utils/business/asset'
import { userGenerationImage, userGenerationQuote, userGenerationVideo } from '@/utils/business/generation'
import { canvasThemeFromSite } from '@/utils/studio/studioSiteTheme'
import { useV10Theme } from '@/utils/v10ThemePreference'
import { buildHomeMediaRequest, homeMediaCapability, type HomeMediaKind, type SavedWorkReference } from './homeMediaGeneration'
import type { StudioComposerRef, StudioNodeData } from '@/types/studio'
import { HomeGuestModelPicker } from './HomeGuestModelPicker'
import { useSavedMediaWorks } from './useSavedMediaWorks'
import '@/components/studio/composer/studio-composer.css'
import './home-media-generation.css'

type Props = {
  kind: HomeMediaKind
  token: string
  onRequireLogin?: () => void
  session?: UserGenerationBaseRequest['session']
  blockedReason?: string
  initialDraft?: Partial<StudioNodeData>
  beginSubmission: () => boolean
  endSubmission: () => void
  onAccepted: (response: UserGenerationResponse, selectResult: boolean) => void
}

export function HomeMediaComposer({ kind, token, onRequireLogin, session, blockedReason, initialDraft, beginSubmission, endSubmission, onAccepted }: Props) {
  const { t } = useUiLanguage()
  const label = t(kind === 'image' ? 'nav.images' : 'nav.videos')
  const theme = useV10Theme()
  const [store] = useState(() => {
    const draft = createStudioComposerDraft(kind)
    if (initialDraft) draft.getState().updateNodeData(draft.getState().nodes[0].id, initialDraft)
    return draft
  })
  const node = useStore(store, state => state.nodes[0])
  const [promptDraft, setPromptDraft] = useState(node.data.prompt)
  const [uploading, setUploading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const referenceInput = useRef<HTMLInputElement>(null)
  const composerRef = useRef<HTMLElement>(null)
  const preview = useRef<string>(null)
  const uploadingRef = useRef(false)
  const sendingRef = useRef(false)
  const mounted = useRef(false)
  const attempt = useRef<{ fingerprint: string; id: string } | null>(null)
  const referenceId = node.data.composerRefs?.find(ref => ref.kind === 'upload' && ref.channel === 'attachment')?.assetId
  const [workFilter, setWorkFilter] = useState({ kind: 'image' as HomeMediaKind, query: '' })
  const [showSavedWorks, setShowSavedWorks] = useState(false)
  const onWorkFilter = useCallback((category: HomeMediaKind, query: string) => {
    setShowSavedWorks(true)
    setWorkFilter({ kind: category, query: query.slice(0, 120) })
  }, [])
  const savedWorks = useSavedMediaWorks(token, workFilter.kind === 'video' ? 'VIDEO' : 'IMAGE', workFilter.query, showSavedWorks)
  const workRefs = new Map<string, SavedWorkReference>()
  for (const ref of node.data.composerRefs ?? []) {
    if (ref.channel === 'mention' && ref.sourceKey?.startsWith('saved-work:') && ref.assetId) {
      workRefs.set(ref.assetId, { id: ref.assetId, mediaType: ref.mediaKind === 'video' ? 'VIDEO' : 'IMAGE' })
    }
  }
  const savedWork = workRefs.values().next().value
  const conflictingReferences = workRefs.size > 1 || Boolean(savedWork && referenceId)
  const options = node.data.generationOptions ?? {}
  const capability = homeMediaCapability(kind, referenceId, savedWork)
  const models = useStudioModels(kind, { generateMode: capability, enabled: Boolean(token) })
  const model = models.data.find(item => item.modelCode === node.data.model)
  const requestFor = (prompt: string) => token && prompt.trim() && model && !conflictingReferences
    ? buildHomeMediaRequest(kind, prompt, model.modelCode, 'home-preview', options, model, referenceId, savedWork)
    : null
  // 与画布一致，空白时用占位词询价。提交仍用实际提示词构建请求。
  const quoteRequest = requestFor(promptDraft.trim() || (kind === 'image' ? '图片报价' : '生成'))
  const quote = useCanvasQuote(`home-${kind}`, quoteRequest, (payload, signal) => userGenerationQuote(kind, payload, signal))
  const disabledReason = blockedReason || (token ? (
    (conflictingReferences ? t('media.referenceChoice') : null)
    || (uploading ? t('media.uploading') : models.loading ? t('media.loadingModels')
      : (models.error ? t('media.modelsFailed') : null) || (!model ? t('media.modelRequired') : null))
  ) : null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (preview.current) URL.revokeObjectURL(preview.current)
    }
  }, [])

  useEffect(() => {
    if (!initialDraft) return
    const panel = composerRef.current
    panel?.scrollIntoView?.({ block: 'nearest' })
    panel?.querySelector<HTMLElement>('[contenteditable="true"], textarea')?.focus({ preventScroll: true })
  }, [initialDraft])

  const updateNode = (patch: Partial<typeof node.data>) => store.getState().updateNodeData(node.id, patch)
  const currentAccount = () => mounted.current && useUserStore.getState().token === token
  const openFilePicker = () => {
    if (token) referenceInput.current?.click()
    else onRequireLogin?.()
  }

  async function uploadReference(file?: File) {
    if (!token || !file || uploadingRef.current || sendingRef.current) return
    uploadingRef.current = true
    setUploading(true)
    setError('')
    try {
      const { referenceUploadId } = await ossRemoteUploadSingle(file, undefined, undefined, { generationReference: true })
      if (!currentAccount()) return
      if (!referenceUploadId) throw new Error('未收到参考图上传回执')
      const url = URL.createObjectURL(file)
      if (preview.current) URL.revokeObjectURL(preview.current)
      preview.current = url
      const currentRefs = store.getState().nodes[0].data.composerRefs ?? []
      updateNode({ composerRefs: [
        { id: referenceUploadId, assetId: referenceUploadId, title: '参考图', kind: 'upload', mediaKind: 'image', channel: 'attachment', previewUrl: url },
        ...currentRefs.filter(ref => ref.channel === 'mention').map(ref => ref.kind === 'upload'
          ? { ...ref, assetId: referenceUploadId, previewUrl: url } : ref)
      ] })
    } catch (reason) {
      if (currentAccount()) setError(localizeRequestError(reason, t, t('media.uploadFailed')))
    } finally {
      uploadingRef.current = false
      if (currentAccount()) setUploading(false)
    }
  }

  async function send(prompt: string) {
    if (!token) {
      if (prompt.trim()) onRequireLogin?.()
      return
    }
    if (blockedReason || sendingRef.current || uploadingRef.current || quote.status !== 'READY' || quote.quote?.matched === false) return
    const body = requestFor(prompt)
    if (!body) return
    const fingerprint = JSON.stringify(body)
    if (fingerprint !== JSON.stringify(quoteRequest)) {
      setPromptDraft(prompt)
      return
    }
    if (!beginSubmission()) return
    sendingRef.current = true
    setSending(true)
    setError('')
    try {
      const id = attempt.current?.fingerprint === fingerprint ? attempt.current.id : crypto.randomUUID()
      attempt.current = { fingerprint, id }
      const title = Array.from(prompt.trim().replace(/\s+/g, ' ')).slice(0, 40).join('')
      const payload = { ...body, clientRequestId: id, session: session?.sessionId ? session : { ...session, title: session?.title || title } }
      const response = kind === 'image'
        ? await userGenerationImage(payload as UserImageGenerationRequest)
        : await userGenerationVideo(payload as UserVideoGenerationRequest)
      if (useUserStore.getState().token !== token) return
      if (!response?.task?.taskId) throw new Error('未收到任务编号，请重试')
      onAccepted(response, mounted.current)
    } catch (reason) {
      if (currentAccount()) setError(localizeRequestError(reason, t, t('media.submitFailed')))
    } finally {
      endSubmission()
      sendingRef.current = false
      if (currentAccount()) setSending(false)
    }
  }

  const promptHint = kind === 'image' ? t('media.imagePrompt') : t('media.videoPrompt')

  return (
    <section ref={composerRef} className="home-media-input" aria-label={t('media.inputPanel', { label })} data-home-theme={theme}>
      <StudioFreeThemeScope themeOverride={canvasThemeFromSite(theme)}>
        <div className="studio-workspace studio-workspace--free home-media-composer">
          <StudioComposerDraftContext.Provider value={store}>
            <StudioComposerFrame
              node={node}
              placeholder={token ? t('media.mentionPrompt', { prompt: promptHint }) : promptHint}
              cameraLibrary
              showCredits={Boolean(token)}
              pricingModel={model}
              pricingLoading={models.loading}
              quoteOverride={quote}
              submitDisabledReason={disabledReason}
              onPromptDraftChange={setPromptDraft}
              onSubmit={send}
              standaloneMentionAssets={token ? {
                ...savedWorks, allowVideo: kind === 'video', onFilter: onWorkFilter,
                assets: savedWorks.items.map((work): StudioComposerRef => ({
                  id: `saved-work:${work.id}`, sourceKey: `saved-work:${work.id}`, assetId: work.id,
                  kind: 'asset', mediaKind: work.mediaType === 'VIDEO' ? 'video' : 'image', title: work.title, previewUrl: work.url
                }))
              } : undefined}
              topLeft={<>
                {kind === 'image' && <StudioStylePicker node={node} />}
                <StudioCameraMovePanel imageOnly={kind === 'image'} />
              </>}
              topRight={<StudioPromptAssistant nodeId={node.id} mediaKind={kind} prompt={promptDraft}
                onOpenRequest={token ? undefined : onRequireLogin}
                onApply={prompt => { updateNode({ prompt }); setPromptDraft(prompt) }} />}
              attachmentControl={<>
                <StudioComposerAttachmentButton progress={uploading ? 0 : null} disabledReason={sending ? t('media.sending') : undefined} onClick={openFilePicker} />
                <input ref={referenceInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={event => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  void uploadReference(file)
                }} />
              </>}
              bottomLeft={<>
                {token ? (
                  <StudioModelPicker value={node.data.model} mediaKind={kind} options={models.data} optionsLoading={models.loading}
                    optionsError={models.error} optionsReload={models.reload} popupPlacement="topRight" disabled={sending}
                    onChange={(model, item) => updateNode({ model, modelName: item.modelName, modelIsFree: item.isFree })} />
                ) : <HomeGuestModelPicker kind={kind} />}
                {model && <StudioParamsPopover mode={kind} value={options} modelCode={model.modelCode} modelOptions={models.data}
                  singleResultVideo audioControls={kind === 'video'} onChange={next => { if (!sendingRef.current) updateNode({ generationOptions: next }) }} />}
              </>}
            />
          </StudioComposerDraftContext.Provider>
        </div>
      </StudioFreeThemeScope>
      {quote.error && <div className="home-media-form-error" role="alert">
        {t('media.quoteFailed')} <Button type="link" size="small" onClick={quote.refresh}>{t('media.quoteAgain')}</Button>
      </div>}
      {error && <p className="home-media-form-error" role="alert">{error}</p>}
    </section>
  )
}
