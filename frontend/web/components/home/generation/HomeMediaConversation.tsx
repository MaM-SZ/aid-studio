'use client'

import { DownloadOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons'
import { App, Button, Empty, Image, Spin } from 'antd'
import { useEffect, useState } from 'react'
import AgentConversationViewport from '@/components/common/agent-conversation/AgentConversationViewport'
import type { UpstreamVideoTaskStatus, UserGenerationTask } from '@/types/generation-api'
import { apiErrorMessage } from '@/utils/apiError'
import { userSaveMediaWork, userGenerationSessionMessages, userGenerationTaskStatus, userRefreshVideoTaskStatus, type UserGenerationSessionMessage } from '@/utils/business/generation'
import { downloadMediaFileWithToast } from '@/utils/mediaFileDownload'
import { announceSavedMediaWork } from './useSavedMediaWorks'
import { HOME_MEDIA, isHomeMediaTaskActive, type HomeMediaKind } from './homeMediaGeneration'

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

export function HomeMediaUserMessage({ prompt }: { prompt: string }) {
  if (!prompt) return null
  return <article className="home-media-user-message" aria-label="你"><span>你</span><p>{prompt}</p></article>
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

function InterruptedVideoStatus({ taskId }: { taskId: string }) {
  const [refreshing, setRefreshing] = useState(false)
  const [detail, setDetail] = useState('视频状态查询中断')
  const [videoUrl, setVideoUrl] = useState<string>()

  async function refresh() {
    if (refreshing) return
    setRefreshing(true)
    try {
      const result = await userRefreshVideoTaskStatus(taskId)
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

export function HomeMediaAgentReply({ kind, task, error, onRetry }: {
  kind: HomeMediaKind; task?: UserGenerationTask; error?: string; onRetry?: () => void
}) {
  const { label } = HOME_MEDIA[kind]
  const { message } = App.useApp()
  const [saving, setSaving] = useState<string>()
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

  const url = task?.status === 'SUCCEEDED' ? task.ossUrl || task.originUrl : undefined
  const images = task?.status === 'SUCCEEDED' && kind === 'image' ? task.imageResults ?? [] : []
  const resultUrls = images.length ? images.map(result => result.url) : url ? [url] : []
  return <article className="home-media-agent-message" aria-label="Agent">
    <span>Agent</span>
    {error ? <p role="alert">{error} {onRetry && <Button type="link" size="small" onClick={onRetry}>重新加载</Button>}</p>
      : !task || isHomeMediaTaskActive(task.status) ? <div className="home-media-reply-progress" role="status">
        <Spin size="small" /> {task ? `正在生成${label}` : '正在读取结果'}
      </div>
        : resultUrls.length ? <Image.PreviewGroup>
          <div className="home-media-results">
            {resultUrls.map((result, index) => {
              const key = `${task.taskId}:${index}`
              const isSaved = saved.includes(key)
              return (
                <div className="home-media-preview" key={key}>
                  {kind === 'image' ? <Image src={result} alt="生成的图片" />
                    : <GeneratedVideo url={result} />}
                  <div className="home-media-result-actions">
                    <Button size="small" icon={<SaveOutlined />} disabled={isSaved || Boolean(saving && saving !== key)}
                      loading={saving === key} onClick={() => { void saveWork(String(task.taskId), index) }}>
                      {isSaved ? '已保存' : '保存到我的作品'}
                    </Button>
                    <Button size="small" icon={<DownloadOutlined />}
                      onClick={() => { void downloadMediaFileWithToast(result, undefined, label) }}>下载{label}</Button>
                  </div>
                </div>
              )
            })}
          </div>
          {saveError && <p role="alert">{saveError}</p>}
        </Image.PreviewGroup> : kind === 'video' && task.canRefreshUpstreamStatus
          ? <InterruptedVideoStatus key={String(task.taskId)} taskId={String(task.taskId)} />
          : <p>{apiErrorMessage(task.userMessage || task.errorMessage, task.status === 'CANCELLED' ? '任务已取消' : task.status === 'FAILED' ? '生成失败' : '暂无可预览的结果')}</p>}
  </article>
}

function HistoryReply({ kind, taskId, onTask }: { kind: HomeMediaKind; taskId: string; onTask: (task: UserGenerationTask) => void }) {
  const [revision, setRevision] = useState(0)
  const detail = useHomeMediaTask(taskId, kind, revision)
  const task = detail?.task
  useEffect(() => {
    if (task) onTask(task)
  }, [task, onTask])
  return <HomeMediaAgentReply kind={kind} task={task} error={detail?.error} onRetry={() => setRevision(value => value + 1)} />
}

type HistoryState = { items: UserGenerationSessionMessage[]; cursor?: string | null; error?: string }

export function HomeMediaConversation({ kind, sessionId, revision, onTask, onHistory }: {
  kind: HomeMediaKind
  sessionId: string
  revision: number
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

  return <AgentConversationViewport className="home-media-result-body home-media-dialogue" scopeKey={sessionId}
    updateToken={items.at(-1)?.messageId ?? ''} initialLoading={!history} hasOlder={Boolean(history?.cursor)}
    loadingOlder={loadingOlder} onLoadOlder={loadOlder} followContentResize>
    {!history && <div className="home-media-result-message"><Spin aria-label="正在加载对话" /></div>}
    {history?.error && <div className="home-media-form-error" role="alert">{history.error}
      <Button type="link" size="small" onClick={() => setRetry(value => value + 1)}>重新加载</Button>
    </div>}
    {items.map(message => {
      if (message.role === 'USER') {
        const prompt = message.parts?.find(part => part.type === 'TEXT')?.text ?? message.content ?? ''
        return <HomeMediaUserMessage key={message.messageId} prompt={prompt} />
      }
      if (message.role === 'ASSISTANT' && message.mediaTaskId && message.mediaType === kind.toUpperCase()) {
        return <HistoryReply key={message.messageId} taskId={String(message.mediaTaskId)} kind={kind} onTask={onTask} />
      }
      return null
    })}
    {history && !history.error && !items.length && <Empty description="暂无对话" image={Empty.PRESENTED_IMAGE_SIMPLE} />}
  </AgentConversationViewport>
}
