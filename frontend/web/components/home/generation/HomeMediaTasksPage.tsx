'use client'

import { useUiLanguage } from '@/i18n/UiLanguageProvider'
import { FileImageOutlined, HistoryOutlined, PlusOutlined, VideoCameraOutlined } from '@ant-design/icons'
import { Button, Empty } from 'antd'
import Link from 'next/link'
import NextImage from 'next/image'
import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useHomeTheme } from '@/components/home/theme/HomeThemeProvider'
import type { HomeThemeId } from '@/components/home/theme/homeTheme'
import { openLoginModal } from '@/stores/loginModal'
import { useUserStore } from '@/stores/user'
import type { UserGenerationResponse, UserGenerationTask } from '@/types/generation-api'
import type { StudioNodeData } from '@/types/studio'
import { apiErrorMessage } from '@/utils/apiError'
import {
  userGenerationImage, userGenerationQuote, userGenerationVideo, userStandaloneGenerationTasks, type UserStandaloneGenerationTask
} from '@/utils/business/generation'
import { HomeMediaComposer } from './HomeMediaComposer'
import { HomeMediaAgentReply, HomeMediaConversation, useHomeMediaTask } from './HomeMediaConversation'
import { HOME_MEDIA, homeMediaEditDraft, homeMediaSessionHref, homeMediaTaskHref, isHomeMediaTaskActive, type HomeMediaKind } from './homeMediaGeneration'

const taskStatusLabels: Record<string, string> = {
  PENDING: '待处理', QUEUED: '排队中', PROCESSING: '生成中', WAIT_POLL: '生成中',
  WAIT_CALLBACK: '生成中', SUCCEEDED: '已完成', FAILED: '生成失败', CANCELLED: '已取消'
}

const welcomeCopy = {
  image: { title: '今天想画点什么？', hint: '描述主体、场景和风格，也可以上传参考图。' },
  video: { title: '想做一段什么样的视频？', hint: '描述画面、动作和运镜，也可以上传素材。' }
} satisfies Record<HomeMediaKind, { title: string; hint: string }>

// Next.js keeps useSearchParams in sync with native history without fetching the page again.
function selectTaskHref(href: string) {
  const { search } = new URL(href, window.location.href)
  if (search !== window.location.search) window.history.pushState(null, '', search)
}

export function HomeMediaTasksPage({ kind }: { kind: HomeMediaKind }) {
  const token = useUserStore(state => state.token)
  const theme = useHomeTheme()
  const { t } = useUiLanguage()
  const { path } = HOME_MEDIA[kind]
  if (!token) return (
    <section className="home-media-page home-media-page--guest" data-home-theme={theme}>
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t(kind === 'image' ? 'media.signInForImageTasks' : 'media.signInForVideoTasks')}>
        <Button type="primary" onClick={() => openLoginModal({ redirect: path })} autoInsertSpace={false}>{t('auth.signIn')}</Button>
      </Empty>
    </section>
  )
  return <HomeMediaTasks key={`${kind}:${token}`} kind={kind} token={token} theme={theme} />
}

function HomeMediaTasks({ kind, token, theme }: { kind: HomeMediaKind; token: string; theme: HomeThemeId }) {
  const { label } = HOME_MEDIA[kind]
  const params = useSearchParams()
  const queryTaskId = params.get('task')
  const querySessionId = params.get('session')
  const isNewTask = queryTaskId === 'new'
  const [tasks, setTasks] = useState<UserStandaloneGenerationTask[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [listRevision, setListRevision] = useState(0)
  const listRevisionRef = useRef(0)
  const [draftRevision, setDraftRevision] = useState(0)
  const draftRevisionRef = useRef(0)
  const [editing, setEditing] = useState<{ scope: string; draft: Partial<StudioNodeData> }>()
  const [replay, setReplay] = useState<{ scope: string; taskId: string; busy?: boolean; error?: string }>()
  const submissionLock = useRef(false)
  const [submitting, setSubmitting] = useState(false)
  const beginSubmission = useCallback(() => {
    if (submissionLock.current) return false
    submissionLock.current = true
    setSubmitting(true)
    return true
  }, [])
  const endSubmission = useCallback(() => {
    submissionLock.current = false
    setSubmitting(false)
  }, [])
  const replayAttempt = useRef<{ taskId: string; id: string }>(undefined)
  const [historyRevision, setHistoryRevision] = useState(0)
  const [detailRevision, setDetailRevision] = useState(0)
  const [pageLoading, setPageLoading] = useState(false)
  const [replyStatus, setReplyStatus] = useState<Record<string, string>>({})
  const [latestTurn, setLatestTurn] = useState<{ sessionId: string; id?: string; status?: string; unavailable?: boolean }>()
  const defaultTask = !queryTaskId && !querySessionId ? tasks[0] : undefined
  const selectedId = isNewTask || querySessionId ? null : queryTaskId ?? (defaultTask ? String(defaultTask.taskId) : null)
  const selectedRow = tasks.find(task => String(task.taskId) === selectedId)
  const invalidId = [selectedId, querySessionId].some(id => id != null && !/^[1-9]\d{0,18}$/.test(id))
  const routeSessionId = querySessionId ?? (selectedRow?.sessionId ? String(selectedRow.sessionId) : null)
  const selectedDetail = useHomeMediaTask(invalidId || routeSessionId ? null : selectedId, kind, detailRevision)
  const selected = selectedDetail?.task ?? selectedRow
  const sessionId = routeSessionId ?? (selectedDetail?.task?.sessionId ? String(selectedDetail.task.sessionId) : null)
  const currentTurn = latestTurn?.sessionId === sessionId ? latestTurn : undefined
  const latestStatus = currentTurn?.id ? replyStatus[currentTurn.id] ?? currentTurn.status : undefined
  const legacyPrompt = selectedDetail?.task?.prompt ?? selectedRow?.prompt ?? ''
  const Icon = kind === 'image' ? FileImageOutlined : VideoCameraOutlined
  const welcome = welcomeCopy[kind]
  const scopeKey = sessionId ? `session:${sessionId}` : `task:${selectedId ?? 'new'}`
  const activeScope = useRef(scopeKey)
  useEffect(() => { activeScope.current = scopeKey }, [scopeKey])
  const blockedReason = invalidId ? '任务编号无效'
    : sessionId && (!currentTurn || currentTurn.unavailable) ? '请先加载对话记录'
      : selectedId && !sessionId && !selectedDetail?.task ? '请先加载任务详情'
        : isHomeMediaTaskActive(latestStatus ?? (sessionId ? '' : selected?.status ?? '')) ? '请等待上一轮生成完成' : undefined
  const visitedSessions = new Set<string>()
  const threads = tasks.filter(task => {
    if (!task.sessionId) return true
    const id = String(task.sessionId)
    if (visitedSessions.has(id)) return false
    visitedSessions.add(id)
    return true
  })

  useEffect(() => {
    let active = true
    void userStandaloneGenerationTasks(kind).then(page => {
      if (!active) return
      setTasks(page.items)
      setCursor(page.nextCursor)
      setListError('')
    }).catch(error => {
      if (active) setListError(apiErrorMessage(error, '任务列表加载失败'))
    }).finally(() => { if (active) setListLoading(false) })
    return () => { active = false }
  }, [kind, listRevision])

  const onTask = useCallback((task: UserGenerationTask) => {
    setReplyStatus(values => values[String(task.taskId)] === task.status ? values : { ...values, [String(task.taskId)]: task.status })
  }, [])
  const onHistory = useCallback((turn?: { id: string; status: string }, unavailable?: boolean) => {
    if (sessionId) setLatestTurn({ sessionId, ...turn, unavailable })
  }, [sessionId])

  function refreshList() {
    listRevisionRef.current += 1
    setListRevision(listRevisionRef.current)
  }

  async function loadMore() {
    if (!cursor || pageLoading) return
    const revision = listRevisionRef.current
    const isCurrent = () => useUserStore.getState().token === token && listRevisionRef.current === revision
    setPageLoading(true)
    setListError('')
    try {
      const page = await userStandaloneGenerationTasks(kind, cursor)
      if (!isCurrent()) return
      setTasks(rows => {
        const ids = new Set(rows.map(task => String(task.taskId)))
        return [...rows, ...page.items.filter(task => !ids.has(String(task.taskId)))]
      })
      setCursor(page.nextCursor)
    } catch (error) {
      if (isCurrent()) setListError(apiErrorMessage(error, '加载更多任务失败'))
    } finally {
      setPageLoading(false)
    }
  }

  function resetDraft() {
    setEditing(undefined)
    draftRevisionRef.current += 1
    setDraftRevision(draftRevisionRef.current)
  }

  function startNewTask() {
    resetDraft()
    if (!isNewTask) selectTaskHref(homeMediaTaskHref(kind, 'new'))
  }

  const composerSession = sessionId ? { sessionId }
    : selectedId ? { sourceTaskId: selectedId, title: Array.from(legacyPrompt).slice(0, 40).join('') } : undefined

  function editTask(task: UserGenerationTask, prompt: string) {
    if (submissionLock.current) return
    resetDraft()
    setEditing({ scope: scopeKey, draft: homeMediaEditDraft(kind, task, prompt) })
  }

  async function regenerate(task: UserGenerationTask) {
    const input = task.generationInput
    if (!input || blockedReason || isHomeMediaTaskActive(task.status) || !beginSubmission()) return
    const taskId = String(task.taskId)
    const scope = scopeKey
    const stillCurrent = () => useUserStore.getState().token === token && activeScope.current === scope
      && draftRevisionRef.current === draftRevision
    setReplay({ scope, taskId, busy: true })
    try {
      const attempt = replayAttempt.current?.taskId === taskId ? replayAttempt.current.id : crypto.randomUUID()
      replayAttempt.current = { taskId, id: attempt }
      const payload = { ...input, clientRequestId: attempt, session: composerSession }
      const quote = await userGenerationQuote(kind, payload)
      if (!stillCurrent()) return
      if (quote.matched === false) throw new Error('当前设置无法报价，请重新编辑后提交')
      const response = await (kind === 'image' ? userGenerationImage(payload) : userGenerationVideo(payload))
      if (!response?.task?.taskId) throw new Error('未收到任务编号，请重试')
      replayAttempt.current = undefined
      if (useUserStore.getState().token === token) accepted(response, stillCurrent())
    } catch (error) {
      if (stillCurrent()) setReplay({ scope, taskId, error: apiErrorMessage(error, '再次生成失败，请重试') })
    } finally {
      endSubmission()
      setReplay(current => current?.scope === scope && current.taskId === taskId && current.busy ? undefined : current)
    }
  }

  const resultActions = {
    ...(replay?.scope === scopeKey ? replay : {}),
    blocked: Boolean(blockedReason || submitting),
    editBlocked: submitting,
    onEdit: editTask,
    onRegenerate: (task: UserGenerationTask) => { void regenerate(task) }
  }

  function accepted(response: UserGenerationResponse, selectResult: boolean) {
    refreshList()
    if (!selectResult || draftRevisionRef.current !== draftRevision) return
    const nextSessionId = response.sessionId ? String(response.sessionId) : null
    onTask(response.task)
    if (nextSessionId) {
      setLatestTurn({ sessionId: nextSessionId, id: String(response.task.taskId), status: response.task.status })
      if (nextSessionId === sessionId) setHistoryRevision(value => value + 1)
      else selectTaskHref(homeMediaSessionHref(kind, nextSessionId))
    } else {
      selectTaskHref(homeMediaTaskHref(kind, String(response.task.taskId)))
    }
    resetDraft()
  }

  return (
    <section className="home-media-page" aria-label={`${label}生成`} data-home-theme={theme}>
      <header className="home-media-heading">
        <h1>{label}</h1>
      </header>
      <div className="home-media-columns">
        <aside className="home-media-history" aria-label={`${label}任务列表`}>
          <header className="home-media-panel-heading">
            <h2>最近任务</h2>
            <Button type="text" icon={<PlusOutlined />} aria-label="新增任务" title="新增任务" onClick={startNewTask} />
          </header>
          <div className="home-media-history-body">
            {listLoading && !threads.length && <div className="home-media-history-skeleton" role="status" aria-label="正在加载任务">
              <span aria-hidden="true" />
              <span aria-hidden="true" />
              <span aria-hidden="true" />
            </div>}
            {!listLoading && !tasks.length && !listError && (
              <div className="home-media-history-empty">
                <span className="home-media-thumbnail" aria-hidden="true"><HistoryOutlined /></span>
                <div>
                  <p>还没有创作记录</p>
                  <p>生成记录会保存在这里</p>
                </div>
              </div>
            )}
            <ul className="home-media-task-list">
              {threads.map(task => {
                const id = String(task.taskId)
                const threadId = task.sessionId ? String(task.sessionId) : null
                const current = threadId ? threadId === sessionId : id === selectedId && !sessionId
                const thumbnail = kind === 'image' && task.status === 'SUCCEEDED' ? task.ossUrl : null
                const taskStatus = replyStatus[id] ?? (current ? selectedDetail?.task?.status : undefined) ?? task.status
                const status = taskStatusLabels[taskStatus] ?? taskStatus
                const href = threadId ? homeMediaSessionHref(kind, threadId) : homeMediaTaskHref(kind, id)
                return <li key={id}>
                  <Link href={href} prefetch={false} aria-current={current ? 'true' : undefined} onNavigate={event => {
                    event.preventDefault()
                    selectTaskHref(href)
                  }}>
                    <span className="home-media-thumbnail" aria-hidden="true">
                      {thumbnail ? <NextImage unoptimized src={thumbnail} alt="" width={36} height={36} /> : <Icon />}
                    </span>
                    <span className="home-media-task-title">
                      <strong title={task.prompt || undefined}>{task.prompt || task.modelName || `${label}任务`}</strong>
                      <small title={task.createTime ? `${status} · ${task.createTime}` : undefined}>
                        {status}{task.createTime ? ` · ${task.createTime}` : ''}
                      </small>
                    </span>
                  </Link>
                </li>
              })}
            </ul>
            {listError && <div role="alert" className="home-media-form-error">
              {listError} <Button type="link" size="small" onClick={() => { setListLoading(true); refreshList() }}>重试</Button>
            </div>}
            {cursor && <Button block size="small" loading={pageLoading} onClick={() => { void loadMore() }}>加载更多</Button>}
          </div>
        </aside>
        <div className="home-media-workspace">
          <section className="home-media-result" aria-label={`${label}结果`}>
            {sessionId && !invalidId ? <HomeMediaConversation key={sessionId} kind={kind} sessionId={sessionId}
              revision={historyRevision} onTask={onTask} onHistory={onHistory} actions={resultActions} />
              : <div className={`home-media-result-body${selectedId && !invalidId ? ' home-media-dialogue home-media-dialogue--single' : ''}`}>
                {invalidId ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="任务编号无效" />
                  : selectedId ? <HomeMediaAgentReply key={selectedId} kind={kind} task={selected} prompt={legacyPrompt}
                      actions={resultActions} error={selectedDetail?.error}
                      onRetry={() => setDetailRevision(value => value + 1)} />
                  : !isNewTask && listLoading ? null
                    : <div className="home-media-welcome">
                      <span className="home-media-welcome-icon" aria-hidden="true"><Icon /></span>
                      <h2>{welcome.title}</h2>
                      <p>{welcome.hint}</p>
                    </div>}
              </div>}
          </section>
          <HomeMediaComposer key={`${scopeKey}:${draftRevision}`} kind={kind} token={token}
            session={composerSession} initialDraft={editing?.scope === scopeKey ? editing.draft : undefined}
            blockedReason={blockedReason || (replay?.busy ? '正在提交生成任务' : undefined)}
            beginSubmission={beginSubmission} endSubmission={endSubmission} onAccepted={accepted} />
        </div>
      </div>
    </section>
  )
}
