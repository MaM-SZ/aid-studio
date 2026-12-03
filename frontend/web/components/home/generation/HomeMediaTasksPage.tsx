'use client'

import { DownloadOutlined, FileImageOutlined, VideoCameraOutlined } from '@ant-design/icons'
import { Button, Empty, Image, Spin } from 'antd'
import Link from 'next/link'
import NextImage from 'next/image'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { openLoginModal } from '@/stores/loginModal'
import { useUserStore } from '@/stores/user'
import type { UserGenerationTask } from '@/types/generation-api'
import { apiErrorMessage } from '@/utils/apiError'
import {
  userGenerationTaskStatus, userStandaloneGenerationTasks, type UserStandaloneGenerationTask
} from '@/utils/business/generation'
import { downloadMediaFileWithToast } from '@/utils/mediaFileDownload'
import { HomeMediaComposer } from './HomeMediaComposer'
import { HOME_MEDIA, homeMediaTaskHref, isHomeMediaTaskActive, type HomeMediaKind } from './homeMediaGeneration'
import './home-media-generation.css'

const taskStatusLabels: Record<string, string> = {
  PENDING: '待处理', QUEUED: '排队中', PROCESSING: '生成中', WAIT_POLL: '生成中',
  WAIT_CALLBACK: '生成中', SUCCEEDED: '已完成', FAILED: '生成失败', CANCELLED: '已取消'
}

export function HomeMediaTasksPage({ kind }: { kind: HomeMediaKind }) {
  const token = useUserStore(state => state.token)
  const { label, path } = HOME_MEDIA[kind]
  if (!token) return (
    <section className="home-media-page home-media-page--guest">
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`登录后查看${label}任务`}>
        <Button type="primary" onClick={() => openLoginModal({ redirect: path })}>登录</Button>
      </Empty>
    </section>
  )
  return <HomeMediaTasks key={`${kind}:${token}`} kind={kind} token={token} />
}

function HomeMediaTasks({ kind, token }: { kind: HomeMediaKind; token: string }) {
  const { label } = HOME_MEDIA[kind]
  const router = useRouter()
  const queryTaskId = useSearchParams().get('task')
  const [tasks, setTasks] = useState<UserStandaloneGenerationTask[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [listRevision, setListRevision] = useState(0)
  const listRevisionRef = useRef(0)
  const resultRef = useRef<HTMLDivElement>(null)
  const [detailRevision, setDetailRevision] = useState(0)
  const [draftRevision, setDraftRevision] = useState(0)
  const [pageLoading, setPageLoading] = useState(false)
  const [detail, setDetail] = useState<{ id: string; task?: UserGenerationTask; error?: string } | null>(null)
  const selectedId = queryTaskId ?? (tasks[0] ? String(tasks[0].taskId) : null)
  const selectedRow = tasks.find(task => String(task.taskId) === selectedId)
  const invalidId = Boolean(selectedId && !/^[1-9]\d{0,18}$/.test(selectedId))
  const selectedDetail = detail?.id === selectedId ? detail : null
  const selected = selectedDetail?.task ?? selectedRow
  const Icon = kind === 'image' ? FileImageOutlined : VideoCameraOutlined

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

  useEffect(() => {
    if (resultRef.current) resultRef.current.scrollTop = 0
  }, [selectedId])

  useEffect(() => {
    if (!selectedId || invalidId) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function read(taskId: string) {
      try {
        const task = await userGenerationTaskStatus(taskId)
        if (!active) return
        if (task.mediaType !== kind.toUpperCase()) {
          setDetail({ id: taskId, error: '此任务不属于当前页面' })
          return
        }
        setDetail({ id: taskId, task })
        setTasks(rows => rows.map(row => String(row.taskId) === taskId ? { ...row, ...task } : row))
        if (isHomeMediaTaskActive(task.status)) timer = setTimeout(() => { void read(taskId) }, 3000)
      } catch (error) {
        if (active) setDetail({ id: taskId, error: apiErrorMessage(error, '任务状态加载失败') })
      }
    }
    void read(selectedId)
    return () => { active = false; clearTimeout(timer) }
  }, [detailRevision, invalidId, kind, selectedId])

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

  function accepted(taskId: string) {
    router.push(homeMediaTaskHref(kind, taskId), { scroll: false })
    refreshList()
    setDraftRevision(value => value + 1)
  }

  const url = selected?.status === 'SUCCEEDED' ? selected.ossUrl || selected.originUrl : undefined
  const images = selected?.status === 'SUCCEEDED' && kind === 'image' ? selected.imageResults ?? [] : []
  const resultUrls = images.length ? images.map(result => result.url) : url ? [url] : []
  return (
    <section className="home-media-page" aria-label={`${label}生成`}>
      <header className="home-media-heading">
        <h1>{label}</h1>
      </header>
      <div className="home-media-columns">
        <aside className="home-media-history" aria-label={`${label}任务列表`}>
          <h2>最近任务</h2>
          {listLoading ? <div className="home-media-placeholder"><Spin aria-label="正在加载任务" /></div> : null}
          {!listLoading && !tasks.length && !listError ? <p className="home-media-muted">暂无任务</p> : null}
          <ul className="home-media-task-list">
            {tasks.map(task => {
              const id = String(task.taskId)
              const thumbnail = kind === 'image' && task.status === 'SUCCEEDED' ? task.ossUrl : null
              return <li key={id}>
                <Link href={homeMediaTaskHref(kind, id)} prefetch={false} scroll={false} aria-current={id === selectedId ? 'true' : undefined}>
                  <span className="home-media-thumbnail" aria-hidden="true">
                    {thumbnail ? <NextImage unoptimized src={thumbnail} alt="" width={36} height={36} /> : <Icon />}
                  </span>
                  <span className="home-media-task-title">
                    <strong title={task.prompt || undefined}>{task.prompt || task.modelName || `${label}任务`}</strong>
                    <small>{taskStatusLabels[task.status] ?? task.status}{task.createTime ? ` · ${task.createTime}` : ''}</small>
                  </span>
                </Link>
              </li>
            })}
          </ul>
          {listError && <div role="alert" className="home-media-form-error">
            {listError} <Button type="link" size="small" onClick={() => { setListLoading(true); refreshList() }}>重试</Button>
          </div>}
          {cursor && <Button block size="small" loading={pageLoading} onClick={() => { void loadMore() }}>加载更多</Button>}
        </aside>
        <div className="home-media-workspace">
          <div ref={resultRef} className="home-media-result" aria-label={`${label}结果`}>
            {invalidId ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="任务编号无效" /> : selectedDetail?.error ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={selectedDetail.error}>
              <Button onClick={() => { setDetail(null); setDetailRevision(value => value + 1) }}>重新加载</Button>
            </Empty> : selected ? <>
              <header className="home-media-result-heading">
                <h2>{selectedRow?.prompt || selected.modelName || `${label}任务`}</h2>
                <p role="status">{taskStatusLabels[selected.status] ?? selected.status}</p>
              </header>
              {resultUrls.length ? <Image.PreviewGroup>
                <div className="home-media-results">
                  {resultUrls.map((result, index) => <div className="home-media-preview" key={`${index}:${result}`}>
                    {kind === 'image' ? <Image src={result} alt={selectedRow?.prompt || '生成的图片'} />
                      : <video src={result} controls playsInline preload="metadata" aria-label="生成的视频" />}
                    <Button icon={<DownloadOutlined />} onClick={() => { void downloadMediaFileWithToast(result, undefined, label) }}>下载{label}</Button>
                  </div>)}
                </div>
              </Image.PreviewGroup> : isHomeMediaTaskActive(selected.status)
                ? <div className="home-media-placeholder"><Spin aria-label="生成中" /></div>
                : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={selected.userMessage || selected.errorMessage || '暂无可预览的结果'} />}
            </> : selectedId || listLoading ? <div className="home-media-placeholder"><Spin aria-label="正在加载任务" /></div>
              : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`生成${label}后在这里查看结果`} />}
          </div>
          <HomeMediaComposer key={draftRevision} kind={kind} token={token} onAccepted={accepted} />
        </div>
      </div>
    </section>
  )
}
