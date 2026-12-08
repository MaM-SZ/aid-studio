'use client'

import { DownloadOutlined, EditOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons'
import { App, Button, Empty, Image, Spin } from 'antd'
import { useEffect, useState, type CSSProperties } from 'react'
import AgentConversationViewport from '@/components/common/agent-conversation/AgentConversationViewport'
import { useStudioModels } from '@/hooks/studio/useStudioCatalog'
import type { UpstreamVideoTaskStatus, UserGenerationTask } from '@/types/generation-api'
import { apiErrorMessage } from '@/utils/apiError'
import { userSaveMediaWork, userGenerationSessionMessages, userGenerationTaskStatus, userGenerationVideoDownload, userRefreshVideoTaskStatus, type UserGenerationSessionMessage } from '@/utils/business/generation'
import { downloadMediaFileWithToast } from '@/utils/mediaFileDownload'
import { findModelByReference } from '@/utils/modelReference'
import { announceSavedMediaWork } from './useSavedMediaWorks'
import { HOME_MEDIA, homeMediaResultPrompt, isHomeMediaTaskActive, type HomeMediaKind } from './homeMediaGeneration'

export function useHomeMediaTask(taskId: string | null, kind: HomeMediaKind, revision = 0) {
  const [detail, setDetail] = useState<{ id: string; task?: UserGenerationTask; error?: string }>()
  useEffect(() => {
    if (!taskId) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function read(id: string) {
      try {
        const task = await userGenerationTaskStatus(id)
        if (!active) return
        if (task.mediaType !== kind.toUpperCase()) {
          setDetail({ id, error: '此任务不属于当前页面' })
          return
        }
        setDetail({ id, task })
        if (isHomeMediaTaskActive(task.status)) timer = setTimeout(() => { void read(id) }, 3000)
      } catch (error) {
        if (active) setDetail({ id, error: apiErrorMessage(error, '任务状态加载失败') })
      }
    }
    void read(taskId)
    return () => { active = false; clearTimeout(timer) }
  }, [taskId, kind, revision])
  return detail?.id === taskId ? detail : undefined
}

type GenerationActions = {
  onEdit: (task: UserGenerationTask, prompt: string) => void
  editBlocked?: boolean
  onRegenerate: (task: UserGenerationTask) => void
  busy?: boolean
  blocked?: boolean
  taskId?: string
  error?: string
}

const videoRefreshText: Record<UpstreamVideoTaskStatus, string> = {
  PROCESSING: '视频仍在生成，稍后可再次刷新',
  SUCCEEDED: '暂未获取到成片，请稍后刷新',
  FAILED: '视频生成失败',
  CANCELLED: '任务已取消',
  UNKNOWN: '暂时无法查询视频状态，请稍后刷新',
  QUERY_IN_PROGRESS: '正在查询视频状态，请稍候',
}

function GeneratedVideo({ url, onError }: { url: string; onError?: () => void }) {
  return <video src={url} controls playsInline preload="metadata" aria-label="生成的视频" onError={onError} />
}

function ossImageDownloadHref(result: string): string | undefined {
  // This bucket's standard endpoint serves generated images as attachments without requiring CORS.
  try {
    const url = new URL(result)
    if (url.protocol === 'https:' && url.host === 'rc-aigc-studio.oss-cn-shenzhen.aliyuncs.com' && !url.username && !url.password) {
      return result
    }
  } catch {
    return undefined
  }
}

function GenerationSettings({ task, kind }: { task: UserGenerationTask; kind: HomeMediaKind }) {
  const settings = task.generationSettings
  const modelCode = task.modelName?.trim() || task.generationInput?.modelName?.trim()
  const { data: models } = useStudioModels(kind, { enabled: Boolean(modelCode) })
  const modelLabel = findModelByReference(models, modelCode)?.modelName || settings?.modelLabel || modelCode
  const quality = settings?.quality
  const duration = settings?.durationSeconds
  const fields = [
    ['模型', modelLabel],
    ['比例', settings?.aspectRatio],
    ['清晰度', quality?.toLowerCase() === 'auto' ? '自动' : quality?.replace(/^(\d+)\s*[x×*]\s*(\d+)$/i, '$1 × $2')],
    ...(kind === 'image' ? [
      ['张数', settings?.imageCount ? `${settings.imageCount} 张` : undefined],
      ['风格', settings?.style]
    ] : [
      ['时长', duration === -1 ? '自动时长' : duration ? `${duration} 秒` : undefined],
      ['音频', settings?.audio === undefined ? undefined : settings.audio ? '含音频' : '无声']
    ]),
    ['镜头', settings?.camera]
  ].filter(([, value]) => Boolean(value))

  if (!fields.length) return null
  return <dl className="home-media-generation-settings" aria-label="生成参数">
    {fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>
}

function InterruptedVideoStatus({ task }: { task: UserGenerationTask }) {
  const [refreshing, setRefreshing] = useState(false)
  const [detail, setDetail] = useState('视频状态查询中断')
  const [videoUrl, setVideoUrl] = useState<string>()

  async function refresh() {
    if (refreshing) return
    setRefreshing(true)
    try {
      const result = await userRefreshVideoTaskStatus(String(task.taskId))
      // Older deployments return only the status.
      const status = typeof result === 'string' ? result : result?.status
      if (typeof result === 'object' && status === 'SUCCEEDED' && result.videoUrl) {
        setVideoUrl(result.videoUrl)
        return
      }
      setDetail(status ? videoRefreshText[status] ?? videoRefreshText.UNKNOWN : videoRefreshText.UNKNOWN)
    } catch {
      setDetail(videoRefreshText.UNKNOWN)
    } finally {
      setRefreshing(false)
    }
  }

  if (videoUrl) return <div className="home-media-results">
    <div className="home-media-preview">
      <GeneratedVideo url={videoUrl} onError={() => {
        setVideoUrl(undefined)
        setDetail('视频暂时无法播放，请刷新状态')
      }} />
    </div>
  </div>

  return <p>
    <span role="status">{detail}</span>{' '}
    <Button type="link" size="small" icon={<ReloadOutlined />} loading={refreshing} onClick={() => { void refresh() }}>刷新状态</Button>
  </p>
}

export function HomeMediaAgentReply({ kind, task, prompt, error, onRetry, actions }: {
  kind: HomeMediaKind
  task?: UserGenerationTask
  prompt: string
  error?: string
  onRetry?: () => void
  actions: GenerationActions
}) {
  const { label } = HOME_MEDIA[kind]
  const { message } = App.useApp()
  const [saving, setSaving] = useState<string>()
  const [downloadingVideo, setDownloadingVideo] = useState(false)
  const [saved, setSaved] = useState<string[]>([])
  const [saveError, setSaveError] = useState('')

  async function saveWork(taskId: string, index: number) {
    if (saving) return
    const key = `${taskId}:${index}`
    setSaving(key)
    setSaveError('')
    try {
      const work = await userSaveMediaWork(taskId, index)
      announceSavedMediaWork(work.mediaType)
      setSaved(previous => [...previous, key])
      void message.success('已保存到我的作品')
    } catch (error) {
      setSaveError(apiErrorMessage(error, '保存作品失败'))
    } finally {
      setSaving(undefined)
    }
  }

  async function downloadResult(taskId: string, result: string) {
    if (kind !== 'video' || !task?.ossUrl) {
      await downloadMediaFileWithToast(result, undefined, label)
      return
    }
    setDownloadingVideo(true)
    try {
      const { url } = await userGenerationVideoDownload(taskId)
      if (!url) {
        await downloadMediaFileWithToast(result, undefined, label)
        return
      }
      const link = document.createElement('a')
      link.href = url
      link.download = ''
      document.body.append(link)
      try {
        link.click()
      } finally {
        link.remove()
      }
    } catch (error) {
      void message.error(apiErrorMessage(error, '视频下载失败，请重试'))
    } finally {
      setDownloadingVideo(false)
    }
  }

  function resultActions(taskId: string, result: string, index: number) {
    const key = `${taskId}:${index}`
    const isSaved = saved.includes(key)
    const downloadHref = kind === 'image' ? ossImageDownloadHref(result) : undefined
    return <>
      <Button size="small" icon={<SaveOutlined />} disabled={isSaved || Boolean(saving && saving !== key)}
        loading={saving === key} onClick={() => { void saveWork(taskId, index) }}>
        {isSaved ? '已保存' : '保存作品'}
      </Button>
      {downloadHref ? <Button size="small" icon={<DownloadOutlined />} href={downloadHref} download>下载{label}</Button>
        : <Button size="small" icon={<DownloadOutlined />}
          loading={downloadingVideo} onClick={() => { void downloadResult(taskId, result) }}>下载{label}</Button>}
    </>
  }

  const url = task?.status === 'SUCCEEDED' ? task.ossUrl || task.originUrl : undefined
  const images = task?.status === 'SUCCEEDED' && kind === 'image' ? task.imageResults ?? [] : []
  const resultUrls = images.length ? images.map(result => result.url) : url ? [url] : []
  const singleResult = resultUrls.length === 1 ? resultUrls[0] : undefined
  const title = homeMediaResultPrompt(task, prompt)
  const active = Boolean(task && isHomeMediaTaskActive(task.status))
  const dimensions = kind === 'video' ? /^(\d{1,4}):(\d{1,4})$/.exec(task?.generationSettings?.aspectRatio ?? '') : null
  const ratio = dimensions && Number(dimensions[1]) > 0 && Number(dimensions[2]) > 0
    ? Number(dimensions[1]) / Number(dimensions[2]) : 16 / 9
  const style = kind === 'video' ? { '--home-media-video-ratio': ratio } as CSSProperties : undefined
  const canRegenerate = Boolean(task?.generationInput)
  const actionIsCurrent = actions.taskId === String(task?.taskId)
  return <article className="home-media-agent-message" aria-label={`${label}生成记录`} data-media-kind={kind} style={style}>
    {title && <p className="home-media-result-prompt">{title}</p>}
    {task && <GenerationSettings task={task} kind={kind} />}
    {error ? <p role="alert">{error} {onRetry && <Button type="link" size="small" onClick={onRetry}>重新加载</Button>}</p>
      : !task || active ? <div className="home-media-reply-progress" role="status">
        <Spin size="small" /> {task ? `正在生成${label}` : '正在读取结果'}
      </div>
        : resultUrls.length ? <Image.PreviewGroup>
          <div className="home-media-results">
            {resultUrls.map((result, index) => (
              <div className="home-media-preview" key={`${task.taskId}:${index}`}>
                {kind === 'image' ? <Image src={result} alt="生成的图片" /> : <GeneratedVideo url={result} />}
                {resultUrls.length > 1 && <div className="home-media-result-actions">
                  {resultActions(String(task.taskId), result, index)}
                </div>}
              </div>
            ))}
          </div>
          {saveError && <p role="alert">{saveError}</p>}
        </Image.PreviewGroup> : kind === 'video' && task.canRefreshUpstreamStatus
          ? <InterruptedVideoStatus key={String(task.taskId)} task={task} />
          : <p>{apiErrorMessage(task.userMessage || task.errorMessage, task.status === 'CANCELLED' ? '任务已取消' : task.status === 'FAILED' ? '生成失败' : '暂无可预览的结果')}</p>}
    {task && !error && <footer className="home-media-turn-footer">
      <div className="home-media-turn-actions" data-single-result={Boolean(singleResult)}>
        {singleResult && resultActions(String(task.taskId), singleResult, 0)}
        <Button size="small" icon={<EditOutlined />} disabled={(!title && !task.generationInput) || actions.editBlocked} onClick={() => actions.onEdit(task, prompt)}>重新编辑</Button>
        <Button size="small" icon={<ReloadOutlined />} disabled={!canRegenerate || active || actions.blocked || (actions.busy && !actionIsCurrent)}
          loading={actions.busy && actionIsCurrent} title={!canRegenerate ? '原参数记录不完整，请重新编辑后生成' : undefined} onClick={() => actions.onRegenerate(task)}>再次生成</Button>
      </div>
      {task.createTime && <time className="home-media-turn-time" title="任务开始时间" dateTime={task.createTime.replace(' ', 'T')}>
        {task.createTime}
      </time>}
    </footer>}
    {task && !error && !canRegenerate && !active && <p className="home-media-turn-hint">原参数记录不完整，可重新编辑后生成。</p>}
    {actionIsCurrent && actions.error && <p role="alert" className="home-media-form-error">{actions.error}</p>}
  </article>
}

function HistoryReply({ kind, taskId, prompt, actions, onTask }: { kind: HomeMediaKind; taskId: string; prompt: string; actions: GenerationActions; onTask: (task: UserGenerationTask) => void }) {
  const [revision, setRevision] = useState(0)
  const detail = useHomeMediaTask(taskId, kind, revision)
  const task = detail?.task
  useEffect(() => {
    if (task) onTask(task)
  }, [task, onTask])
  return <HomeMediaAgentReply kind={kind} task={task} prompt={prompt || task?.prompt || ''} actions={actions} error={detail?.error} onRetry={() => setRevision(value => value + 1)} />
}

type HistoryState = { items: UserGenerationSessionMessage[]; cursor?: string | null; error?: string }

export function HomeMediaConversation({ kind, sessionId, revision, onTask, onHistory, actions }: {
  kind: HomeMediaKind
  sessionId: string
  revision: number
  actions: GenerationActions
  onTask: (task: UserGenerationTask) => void
  onHistory: (task?: { id: string; status: string }, error?: boolean) => void
}) {
  const [history, setHistory] = useState<HistoryState>()
  const [retry, setRetry] = useState(0)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const items = history?.items ?? []
  const latest = [...items].reverse().find(message => message.role === 'ASSISTANT' && message.mediaType === kind.toUpperCase() && message.mediaTaskId)
  useEffect(() => {
    onHistory(latest?.mediaTaskId ? { id: String(latest.mediaTaskId), status: latest.status } : undefined, Boolean(history?.error) || !history)
  }, [latest, history, onHistory])

  useEffect(() => {
    let active = true
    void userGenerationSessionMessages(sessionId).then(page => {
      if (!active) return
      setHistory(previous => {
        const first = page.items[0]
        const older = first && previous ? previous.items.filter(item => Number(item.seqNo) < Number(first.seqNo)) : []
        return { items: [...older, ...page.items], cursor: older.length ? previous?.cursor : page.nextCursor }
      })
    }).catch(error => {
      if (active) setHistory(previous => ({ items: previous?.items ?? [], cursor: previous?.cursor,
        error: apiErrorMessage(error, '对话加载失败') }))
    })
    return () => { active = false }
  }, [sessionId, revision, retry])

  async function loadOlder() {
    if (!history?.cursor || loadingOlder) return
    setLoadingOlder(true)
    try {
      const page = await userGenerationSessionMessages(sessionId, history.cursor)
      setHistory(current => {
        const currentItems = current?.items ?? []
        const ids = new Set(currentItems.map(message => message.messageId))
        return { items: [...page.items.filter(message => !ids.has(message.messageId)), ...currentItems], cursor: page.nextCursor }
      })
    } catch (error) {
      setHistory(current => ({ items: current?.items ?? [], cursor: current?.cursor,
        error: apiErrorMessage(error, '更早的对话加载失败') }))
    } finally { setLoadingOlder(false) }
  }

  const turns: Array<{ key: string; prompt: string; taskId?: string }> = []
  let user: { key: string; prompt: string } | undefined
  for (const message of items) {
    if (message.role === 'USER') {
      user = { key: message.messageId, prompt: message.parts?.find(part => part.type === 'TEXT')?.text ?? message.content ?? '' }
    } else if (message.role === 'ASSISTANT') {
      if (message.mediaTaskId && message.mediaType === kind.toUpperCase()) {
        turns.push({ key: message.messageId, prompt: user?.prompt ?? '', taskId: String(message.mediaTaskId) })
      }
      user = undefined
    }
  }
  if (user?.prompt) turns.push(user)

  return <AgentConversationViewport className="home-media-result-body home-media-dialogue" scopeKey={sessionId}
    updateToken={items.at(-1)?.messageId ?? ''} initialLoading={!history} hasOlder={Boolean(history?.cursor)}
    loadingOlder={loadingOlder} onLoadOlder={loadOlder} followContentResize>
    {!history && <div className="home-media-result-message"><Spin aria-label="正在加载对话" /></div>}
    {history?.error && <div className="home-media-form-error" role="alert">{history.error}
      <Button type="link" size="small" onClick={() => setRetry(value => value + 1)}>重新加载</Button>
    </div>}
    {turns.map(turn => turn.taskId
      ? <HistoryReply key={turn.key} taskId={turn.taskId} kind={kind} prompt={turn.prompt} actions={actions} onTask={onTask} />
      : <HomeMediaAgentReply key={turn.key} kind={kind} prompt={turn.prompt} actions={actions} />)}
    {history && !history.error && !items.length && <Empty description="暂无对话" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
  </AgentConversationViewport>
}
