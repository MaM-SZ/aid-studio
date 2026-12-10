// @vitest-environment jsdom

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { UserModelListItem } from '@/types/business-api'
import type { UserGenerationResponse } from '@/types/generation-api'
import type { UserGenerationSessionMessage, UserStandaloneGenerationTask } from '@/utils/business/generation'
import { UiLanguageProvider } from '@/i18n/UiLanguageProvider'
import { LANGUAGE_STORAGE_KEY } from '@/i18n/locale'
import { HomeMediaTasksPage } from './HomeMediaTasksPage'

const { readToken, useModels, push, listTasks, readTask, readMessages, submitTask, saveWork, readVideoDownload, refreshTask, quoteTask, generateImage, generateVideo } = vi.hoisted(() => ({
  readToken: vi.fn(() => 'test-token'),
  useModels: vi.fn<() => { data: UserModelListItem[] }>(() => ({ data: [] })),
  push: vi.fn((href: string) => window.history.pushState(null, '', href)),
  listTasks: vi.fn(async (_kind: string): Promise<{ items: UserStandaloneGenerationTask[]; nextCursor: string | null }> =>
    ({ items: [], nextCursor: null })),
  saveWork: vi.fn(),
  readVideoDownload: vi.fn<(id: string) => Promise<{ url?: string }>>(),
  quoteTask: vi.fn(),
  generateImage: vi.fn(),
  generateVideo: vi.fn(),
  refreshTask: vi.fn(),
  readTask: vi.fn<(id: string) => Promise<UserStandaloneGenerationTask>>(),
  readMessages: vi.fn<(sessionId: string) => Promise<{ sessionId: string; items: UserGenerationSessionMessage[]; hasMore: boolean }>>(),
  submitTask: vi.fn<(session: unknown) => Promise<UserGenerationResponse>>(async () => ({ task: { taskId: '123', status: 'SUCCEEDED', mediaType: 'IMAGE' } }))
}))

vi.mock('next/link', () => ({
  default: ({ href, children, onNavigate, 'aria-current': current }: {
    href: string; children: React.ReactNode; onNavigate?: (event: { preventDefault: () => void }) => void; 'aria-current'?: string
  }) =>
    createElement('a', { href, 'aria-current': current, onClick: (event: React.MouseEvent) => {
      event.preventDefault()
      let prevented = false
      onNavigate?.({ preventDefault: () => { prevented = true } })
      if (!prevented) push(href)
    } }, children)
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(window.location.search)
}))
vi.mock('@/stores/user', () => ({
  useUserStore: Object.assign((select: (state: { token: string }) => unknown) => select({ token: readToken() }),
    { getState: () => ({ token: readToken() }) })
}))
vi.mock('@/hooks/studio/useStudioCatalog', () => ({ useStudioModels: useModels }))
vi.mock('@/utils/business/generation', () => ({ userStandaloneGenerationTasks: listTasks, userGenerationTaskStatus: readTask, userRefreshVideoTaskStatus: refreshTask, userGenerationSessionMessages: readMessages, userSaveMediaWork: saveWork, userGenerationVideoDownload: readVideoDownload, userGenerationQuote: quoteTask, userGenerationImage: generateImage, userGenerationVideo: generateVideo }))
vi.mock('./HomeMediaComposer', () => ({
  HomeMediaComposer: ({ kind, session, initialDraft, onAccepted }: { kind: 'image' | 'video'; session?: unknown; initialDraft?: { prompt?: string; model?: string }; onAccepted: (response: UserGenerationResponse, selectResult: boolean) => void }) =>
    createElement('section', { 'aria-label': `${kind === 'image' ? '图片' : '视频'}输入面板` },
      createElement('input', { 'aria-label': '提示词', defaultValue: initialDraft?.prompt, 'data-model': initialDraft?.model }),
      createElement('button', { onClick: () => { void submitTask(session).then(response => onAccepted(response, true)) } }, '测试提交'))
}))

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLElement | undefined

afterEach(async () => {
  if (root) await act(async () => root?.unmount())
  container?.remove()
  window.history.replaceState(null, '', '/')
  localStorage.removeItem(LANGUAGE_STORAGE_KEY)
  document.documentElement.lang = 'zh-CN'
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

describe('独立生成工作区', () => {
  it.each([['image', '图片'], ['video', '视频']] as const)(
    '%s 等待任务列表时显示输入面板，加载占位只出现在列表',
    async (kind, label) => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
      let finish: (page: { items: UserStandaloneGenerationTask[]; nextCursor: null }) => void = () => {}
      listTasks.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)
      await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind })))

      const history = container.querySelector(`[aria-label="${label}任务列表"]`)
      const result = container.querySelector(`[aria-label="${label}结果"]`)
      expect(container.querySelector(`[aria-label="${label}输入面板"]`)).not.toBeNull()
      expect(history?.querySelector('[role="status"][aria-label="正在加载任务"]')).not.toBeNull()
      expect(history?.querySelector('.ant-spin')).toBeNull()
      expect(result?.querySelector('[aria-label="正在加载任务"]')).toBeNull()

      await act(async () => finish({ items: [], nextCursor: null }))
      expect(history?.querySelector('[aria-label="正在加载任务"]')).toBeNull()
      expect(history?.textContent).toContain('还没有创作记录')
    }
  )

  it.each([['image', '图片', '/images'], ['video', '视频', '/videos']] as const)(
    '%s 进入页面时就显示输入面板，提交后刷新任务并选中结果',
    async (kind, label, path) => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
      readTask.mockResolvedValue({ taskId: '123', mediaType: kind.toUpperCase(), status: 'SUCCEEDED' })
      container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)
      await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind })))

      const history = container.querySelector(`[aria-label="${label}任务列表"]`)
      const result = container.querySelector(`[aria-label="${label}结果"]`)
      const composer = container.querySelector<HTMLElement>(`[aria-label="${label}输入面板"]`)
      expect(container.querySelector('h1')?.textContent).toBe(label)
      expect(history?.querySelector('h2')?.textContent).toBe('最近任务')
      expect(history?.textContent).toContain('还没有创作记录')
      expect(history?.textContent).toContain('生成记录会保存在这里')
      expect(result?.querySelector('h2')?.textContent).toBe(kind === 'image' ? '今天想画点什么？' : '想做一段什么样的视频？')
      expect(result?.textContent).toContain(kind === 'image' ? '主体、场景和风格' : '画面、动作和运镜')
      expect(result?.querySelector('header')).toBeNull()
      expect(history).not.toBeNull()
      expect(result).not.toBeNull()
      expect(composer).not.toBeNull()
      expect(result?.nextElementSibling).toBe(composer)
      expect(container.querySelector('[role="dialog"]')).toBeNull()
      expect(listTasks).toHaveBeenCalledWith(kind)

      await act(async () => composer?.querySelector('button')?.click())
      expect(listTasks).toHaveBeenCalledTimes(2)
      expect(window.location.search).toBe('?task=123')
      expect(result?.querySelector('h2')).toBeNull()
      expect(container.querySelector(`[aria-label="${label}输入面板"]`)).not.toBeNull()
    }
  )

  it('刷新中断的原任务后直接展示成片，不提交生成', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const task = { taskId: '2128870936159895553', mediaType: 'VIDEO', status: 'FAILED',
      userMessage: '任务已中断，重新发起', canRefreshUpstreamStatus: true, generationSettings: { durationSeconds: 5 } }
    readTask.mockResolvedValue(task)
    refreshTask.mockResolvedValueOnce('PROCESSING')
      .mockResolvedValueOnce({ status: 'SUCCEEDED', videoUrl: 'https://media.example.test/recovered.mp4' })
    window.history.replaceState(null, '', `/videos?task=${task.taskId}`)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind: 'video' })))
    const refresh = [...container.querySelectorAll('button')].find(button => button.textContent === '刷新状态')
    expect(refresh).toBeDefined()
    expect(refreshTask).not.toHaveBeenCalled()
    expect(container.textContent).not.toContain('任务已中断，重新发起')
    await act(async () => refresh?.click())
    expect(refreshTask).toHaveBeenCalledWith(task.taskId)
    expect(container.textContent).toContain('仍在生成')
    await act(async () => refresh?.click())
    const video = container.querySelector('video[aria-label="生成的视频"]')
    expect(video?.getAttribute('src')).toBe('https://media.example.test/recovered.mp4')
    expect(video?.hasAttribute('controls')).toBe(true)
    expect(video?.closest('article')?.querySelector('[aria-label="生成参数"]')?.textContent).toContain('5 秒')
    expect(container.textContent).not.toMatch(/上游|联系管理员/)
    await act(async () => video?.dispatchEvent(new Event('error')))
    expect(container.textContent).toContain('视频暂时无法播放，请刷新状态')
    expect(container.querySelector('video')).toBeNull()
    expect(submitTask).not.toHaveBeenCalled()
  })

  it.each([
    ['image', '/images', 'img', { aspectRatio: '1:1', quality: '2K', imageCount: 2, style: '写实', camera: '特写' },
      ['模型历史名称', '1:1', '2K', '2 张', '写实', '特写']],
    ['video', '/videos', 'video', { aspectRatio: '9:16', quality: '720p', durationSeconds: -1, audio: false, camera: '推进' },
      ['模型历史名称', '9:16', '720p', '自动时长', '无声', '推进']]
  ] as const)('%s 从任务详情读取当时的参数并显示在成品上方的同一张卡片', async (kind, path, media, settings, labels) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const task = { taskId: '42', mediaType: kind.toUpperCase(), status: 'SUCCEEDED', ossUrl: '/result',
      modelName: 'model-code', createTime: '2026-12-05 23:15:01', generationSettings: { modelLabel: '模型历史名称', ...settings } }
    readTask.mockResolvedValueOnce(task)
    window.history.replaceState(null, '', `${path}?task=42`)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind })))

    const card = container.querySelector(`${media}`)?.closest('article')
    const parameters = card?.querySelector('[aria-label="生成参数"]')
    expect(card?.querySelector('.home-media-user-message')).toBeNull()
    const result = card?.querySelector(media)
    if (!parameters || !result) throw new Error('缺少参数或成品')
    expect(parameters.compareDocumentPosition(result) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    if (kind === 'video') expect((card as HTMLElement).style.getPropertyValue('--home-media-video-ratio')).toBe('0.5625')
    expect([...parameters.querySelectorAll('dd')].map(item => item.textContent)).toEqual(labels)
    const time = card?.querySelector('time')
    expect(time?.textContent).toBe(task.createTime)
    expect(time?.getAttribute('datetime')).toBe('2026-12-05T23:15:01')
    const actions = time?.parentElement?.querySelectorAll('.home-media-turn-actions > button')
    expect(Array.from(actions ?? [], button => button.textContent?.trim())).toEqual([
      '保存作品', kind === 'image' ? '下载图片' : '下载视频', '重新编辑', '再次生成'
    ])
  })

  it.each([
    ['image', 'tokenmkt-yux8-banana-2.1', 'tokenmkt-yux8-banana-2.1', 'Nano Banana 2.1', undefined],
    ['video', 'video-legacy-code', 'video-current-code', '视频模型选项名称', '旧的模型名称']
  ] as const)('%s 通过任务实际使用的模型查找下拉选项名称', async (kind, taskCode, modelCode, modelName, oldLabel) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    useModels.mockReturnValue({ data: [
      { id: 1, modelCode: 'other-model', modelName: '另一款模型', modelType: kind },
      { id: 2, modelCode, modelName, modelType: kind, legacyModelCodes: taskCode === modelCode ? [] : [taskCode] }
    ] })
    readTask.mockResolvedValue({
      taskId: '42', mediaType: kind.toUpperCase(), status: 'SUCCEEDED', ossUrl: '/result',
      modelName: taskCode, generationSettings: { modelLabel: oldLabel }
    })
    window.history.replaceState(null, '', `/${kind}s?task=42`)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind })))

    const model = container.querySelector('[aria-label="生成参数"] dt')
    expect(model?.textContent).toBe('模型')
    expect(model?.nextElementSibling?.textContent).toBe(modelName)
  })

  it.each(['image', 'video'] as const)('%s 重新编辑回填草稿，再次生成按原请求报价和提交', async kind => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const generationInput = { modelName: 'original-model', capabilityCode: kind === 'image' ? 'text_to_image' : 'text_to_video',
      prompt: '原请求提示词', ...(kind === 'image' ? { size: '2K', expectedImageCount: 2 } : { durationSeconds: 5, audio: false }),
      generationLabels: { editorPrompt: '原编辑器提示词' } }
    const task = { taskId: '42', mediaType: kind.toUpperCase(), status: 'SUCCEEDED', prompt: generationInput.prompt,
      ossUrl: '/original', generationInput }
    readTask.mockResolvedValue(task)
    quoteTask.mockResolvedValue({ matched: true })
    const generate = kind === 'image' ? generateImage : generateVideo
    generate.mockResolvedValue({ task: { ...task, taskId: '43', status: 'PENDING' } })
    window.history.replaceState(null, '', `/${kind}s?task=42`)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind })))

    const action = (label: string) => [...container!.querySelectorAll('button')].find(button => (button.textContent ?? '').replace(/\s/g, '') === label)
    const result = container.querySelector('.home-media-agent-message')
    expect(result?.textContent).toContain('原编辑器提示词')
    expect(result?.contains(action('重新编辑')!)).toBe(true)
    await act(async () => action('重新编辑')?.click())
    expect(container.querySelector<HTMLInputElement>('input[aria-label="提示词"]')?.value).toBe('原编辑器提示词')
    expect(container.querySelector('input[aria-label="提示词"]')?.getAttribute('data-model')).toBe('original-model')
    expect(generate).not.toHaveBeenCalled()
    await act(async () => action('再次生成')?.click())
    expect(quoteTask).toHaveBeenCalledWith(kind, expect.objectContaining(generationInput))
    expect(generate).toHaveBeenCalledTimes(1)
    expect(generate).toHaveBeenCalledWith(expect.objectContaining({ ...generationInput, clientRequestId: expect.any(String), session: { sourceTaskId: '42', title: '原请求提示词' } }))
    expect(window.location.search).toBe('?task=43')
  })

  it('打开旧任务时用面向用户的文案显示失败原因', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const task = { taskId: '123', mediaType: 'IMAGE', status: 'FAILED',
      userMessage: '上游连续查询失败，本次任务已结束并退还积分' }
    readTask.mockResolvedValueOnce(task)
    window.history.replaceState(null, '', `/images?task=${task.taskId}`)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind: 'image' })))
    expect(container.textContent).toContain('连续查询任务状态失败，本次任务已结束并退还积分')
    expect(container.textContent).not.toContain('上游')
  })

  it('把每张阿里云 OSS 成品图片交给浏览器直接下载', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const imageUrls = [
      'https://rc-aigc-studio.oss-cn-shenzhen.aliyuncs.com/first.png',
      'https://rc-aigc-studio.oss-cn-shenzhen.aliyuncs.com/second.webp?signature=abc',
      'https://rc-aigc-studio.oss-cn-shenzhen.aliyuncs.com.example.com/third.png'
    ]
    readTask.mockResolvedValueOnce({ taskId: '42', mediaType: 'IMAGE', status: 'SUCCEEDED',
      imageResults: imageUrls.map(url => ({ url })) })
    window.history.replaceState(null, '', '/images?task=42')
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind: 'image' })))

    const actions = [...container.querySelectorAll('.home-media-result-actions .ant-btn')]
      .filter(action => action.textContent?.trim() === '下载图片')
    expect(actions.map(action => action.tagName)).toEqual(['A', 'A', 'BUTTON'])
    expect(actions.slice(0, 2).map(action => action.getAttribute('href'))).toEqual(imageUrls.slice(0, 2))
    expect(actions.slice(0, 2).every(action => action.hasAttribute('download'))).toBe(true)
  })

  it('为历史 OSS 视频请求附件地址并交给浏览器下载', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const ossUrl = 'https://rc-aigc-studio.oss-cn-shenzhen.aliyuncs.com/video.mp4'
    const signedUrl = `${ossUrl}?response-content-disposition=attachment&Signature=a%2Fb%3D`
    readTask.mockResolvedValueOnce({ taskId: '42', mediaType: 'VIDEO', status: 'SUCCEEDED', ossUrl })
    readVideoDownload.mockResolvedValueOnce({ url: signedUrl })
    window.history.replaceState(null, '', '/videos?task=42')
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    const downloads: Array<{ href: string | null; download: string | null }> = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push({ href: this.getAttribute('href'), download: this.getAttribute('download') })
    })
    const fetchFile = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', fetchFile)
    try {
      await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind: 'video' })))
      const download = [...container.querySelectorAll('button')].find(button => button.textContent?.trim() === '下载视频')
      expect(download).toBeDefined()
      await act(async () => download?.click())
      expect(readVideoDownload).toHaveBeenCalledExactlyOnceWith('42')
      expect(downloads).toEqual([{ href: signedUrl, download: '' }])
      expect(fetchFile).not.toHaveBeenCalled()
      expect(container.querySelector('video')?.getAttribute('src')).toBe(ossUrl)
      expect(window.location.search).toBe('?task=42')
    } finally {
      click.mockRestore()
    }
  })

  it('将多图任务中点击的那一张保存为作品', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const task = { taskId: '987654321012345678', mediaType: 'IMAGE', status: 'SUCCEEDED', prompt: '测试',
      imageResults: [{ url: '/first.png' }, { url: '/second.png' }] }
    listTasks.mockResolvedValueOnce({ items: [task], nextCursor: null })
    readTask.mockResolvedValueOnce(task)
    saveWork.mockResolvedValueOnce({ id: '55', mediaType: 'IMAGE' })
    window.history.replaceState(null, '', `/images?task=${task.taskId}`)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind: 'image' })))
    const buttons = [...container.querySelectorAll('button')].filter(button => button.textContent?.includes('保存作品'))
    expect(buttons).toHaveLength(2)
    await act(async () => buttons[1].click())
    expect(saveWork).toHaveBeenCalledWith(task.taskId, 1)
    expect(buttons[0].textContent).toContain('保存作品')
    expect(buttons[1].textContent).toContain('已保存')
  })

  it.each([['image', '/images', 'png'], ['video', '/videos', 'mp4']] as const)(
    '%s 切换历史任务时展示用户提示词和 Agent 的生成结果',
    async (kind, path, extension) => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
      const first = { taskId: '42', mediaType: kind.toUpperCase(), status: 'SUCCEEDED',
        prompt: '首个任务的原提示词', ossUrl: `/first.${extension}` }
      const second = { ...first, taskId: '43', prompt: '第二个任务的原提示词'.repeat(25), ossUrl: `/second.${extension}` }
      listTasks.mockResolvedValueOnce({ items: [first, { ...second, prompt: second.prompt.slice(0, 200) }], nextCursor: null })
      readTask.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
      window.history.replaceState(null, '', `${path}?task=42`)
      container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)
      const render = () => root?.render(createElement(HomeMediaTasksPage, { kind }))
      const prompt = () => container?.querySelector<HTMLInputElement>('input[aria-label="提示词"]')
      const result = () => container?.querySelector('.home-media-result img, .home-media-result video')?.getAttribute('src')
      await act(async () => render())
      expect(result()).toBe(first.ossUrl)
      expect(container.querySelector('.home-media-result-prompt')?.textContent).toContain(first.prompt)
      expect(prompt()?.value).toBe('')
      prompt()!.value = '尚未提交的编辑'

      await act(async () => {
        container?.querySelector<HTMLAnchorElement>(`a[href="${path}?task=43"]`)?.click()
        render()
      })
      expect(readTask).toHaveBeenLastCalledWith('43')
      expect(result()).toBe(second.ossUrl)
      expect(container.querySelector('.home-media-result-prompt')?.textContent).toContain(second.prompt)
      expect(prompt()?.value).toBe('')
    }
  )

  it('同一个图片会话发送第二轮后，保留两轮记录并清空输入框', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    window.history.replaceState(null, '', '/images?session=70')
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    const first = { taskId: '42', mediaType: 'IMAGE', status: 'SUCCEEDED', ossUrl: '/first.png', sessionId: '70', createTime: '2026-12-05 23:15:01' }
    const second = { ...first, taskId: '43', ossUrl: '/second.png', createTime: '2026-12-05 23:16:02' }
    const messages = (prompt: string, taskId: string, seq: number): UserGenerationSessionMessage[] => [
      { messageId: `${seq}`, seqNo: seq, role: 'USER', status: 'SUCCEEDED', content: prompt.slice(0, 5),
        parts: [{ partId: `part-${seq}`, partSeq: 1, type: 'TEXT', text: prompt }] },
      { messageId: `${seq + 1}`, seqNo: seq + 1, role: 'ASSISTANT', mediaType: 'IMAGE', status: 'SUCCEEDED', mediaTaskId: taskId }
    ]
    const initial = messages('第一轮先画一只猫', '42', 1)
    listTasks.mockResolvedValue({ items: [second, first], nextCursor: null })
    readMessages.mockResolvedValueOnce({ sessionId: '70', items: initial, hasMore: false })
      .mockResolvedValueOnce({ sessionId: '70', items: [...initial, ...messages('第二轮画两只猫', '43', 3)], hasMore: false })
    readTask.mockImplementation(async id => id === '42' ? first : second)
    submitTask.mockResolvedValueOnce({ sessionId: '70', task: second })
    await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind: 'image' })))
    const workspace = container.querySelector('[aria-label="图片结果"]')
    const input = () => container?.querySelector<HTMLInputElement>('input[aria-label="提示词"]')
    expect(workspace?.textContent).toContain('第一轮先画一只猫')
    input()!.value = '第二轮画两只猫'
    await act(async () => container?.querySelector<HTMLButtonElement>('[aria-label="图片输入面板"] button')?.click())
    expect(submitTask).toHaveBeenCalledWith({ sessionId: '70' })
    expect(workspace?.textContent).toContain('第一轮先画一只猫')
    expect(workspace?.textContent).toContain('第二轮画两只猫')
    expect(workspace?.querySelector('img[src="/first.png"]')).not.toBeNull()
    expect(workspace?.querySelector('img[src="/second.png"]')).not.toBeNull()
    expect([...workspace!.querySelectorAll('time')].map(time => time.textContent)).toEqual([first.createTime, second.createTime])
    expect(container.querySelectorAll('.home-media-task-list a')).toHaveLength(1)
    expect(input()?.value).toBe('')
    expect(push).not.toHaveBeenCalled()
  })

  it('通过任务链接恢复提示词，并在轮询更新结果后保留用户编辑', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers()
    const task = { taskId: '42', mediaType: 'IMAGE', status: 'PROCESSING', prompt: '从详情恢复的提示词' }
    readTask.mockResolvedValueOnce(task).mockResolvedValueOnce({ ...task, status: 'SUCCEEDED', ossUrl: '/result.png' })
    window.history.replaceState(null, '', '/images?task=42')
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind: 'image' })))

    const prompt = () => container?.querySelector<HTMLInputElement>('input[aria-label="提示词"]')
    expect(container.querySelector('.home-media-result-prompt')?.textContent).toContain(task.prompt)
    expect(prompt()?.value).toBe('')
    prompt()!.value = '正在编辑的提示词'
    await act(async () => vi.advanceTimersByTimeAsync(3000))
    expect(container.querySelector('.home-media-result img')?.getAttribute('src')).toBe('/result.png')
    expect(prompt()?.value).toBe('正在编辑的提示词')
  })

  it.each([['image', '图片', '/images/', 'task'], ['video', '视频', '/videos/', 'session']] as const)(
    '%s 新增后切回旧任务只更新右侧，不触发页面导航',
    async (kind, label, path, query) => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
      vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
      const task = { taskId: '42', mediaType: kind.toUpperCase(), status: 'SUCCEEDED',
        prompt: '旧任务提示词', sessionId: query === 'session' ? '42' : undefined, ossUrl: '/result' }
      listTasks.mockResolvedValue({ items: [task], nextCursor: null })
      readTask.mockResolvedValue(task)
      readMessages.mockResolvedValue({ sessionId: '42', hasMore: false, items: [
        { messageId: '1', seqNo: 1, role: 'USER', status: 'SUCCEEDED', content: task.prompt },
        { messageId: '2', seqNo: 2, role: 'ASSISTANT', status: task.status, mediaType: task.mediaType, mediaTaskId: task.taskId }
      ] })
      window.history.replaceState(null, '', `${path}?${query}=42`)
      container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)
      await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind })))

      const history = container.querySelector(`[aria-label="${label}任务列表"]`)
      const oldTask = history!.querySelector('a')!
      const addTask = history!.querySelector<HTMLButtonElement>('button[aria-label="新增任务"]')!
      await act(async () => addTask.click())
      expect(window.location.search).toBe('?task=new')
      const newPrompt = container.querySelector<HTMLInputElement>('input[aria-label="提示词"]')!
      newPrompt.value = '新草稿'
      await act(async () => {
        oldTask.click()
        // The mock reads the URL on render. Next.js updates the search params context on pushState.
        root?.render(createElement(HomeMediaTasksPage, { kind }))
      })

      expect(push).not.toHaveBeenCalled()
      expect(window.location.pathname).toBe(path)
      expect(window.location.search).toBe(`?${query}=42`)
      expect(container.querySelector(`[aria-label="${label}任务列表"]`)).toBe(history)
      expect(history!.querySelector('a[aria-current="true"]')).toBe(oldTask)
      expect(listTasks).toHaveBeenCalledOnce()
      expect(container.querySelector('.home-media-result-prompt')?.textContent).toBe(task.prompt)
      expect(container.querySelector<HTMLInputElement>('input[aria-label="提示词"]')?.value).toBe('')
    }
  )

  it.each([['image', '图片', '/images'], ['video', '视频', '/videos']] as const)(
    '%s 新增任务时取消历史选中并重置右侧，提交后打开新结果',
    async (kind, label, path) => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
      const historicalTask = { taskId: '42', mediaType: kind.toUpperCase(), status: 'SUCCEEDED',
        prompt: '历史任务', ossUrl: kind === 'image' ? '/test.png' : '/test.mp4' }
      const submittedTask = { ...historicalTask, taskId: '123', prompt: '刚提交的任务' }
      listTasks.mockResolvedValueOnce({ items: [historicalTask], nextCursor: null })
      readTask.mockResolvedValueOnce({ taskId: historicalTask.taskId, mediaType: historicalTask.mediaType,
        status: historicalTask.status, ossUrl: historicalTask.ossUrl })
      window.history.replaceState(null, '', `${path}?task=42`)
      container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)
      await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind })))

      const history = container.querySelector(`[aria-label="${label}任务列表"]`)
      const result = container.querySelector(`[aria-label="${label}结果"]`)
      const getPrompt = () => container?.querySelector<HTMLInputElement>('input[aria-label="提示词"]')
      expect(history?.querySelector('a[aria-current="true"]')?.textContent).toContain('历史任务')
      expect(result?.querySelector('img, video')).not.toBeNull()
      expect(result?.querySelector('h2')).toBeNull()
      expect(history?.textContent).not.toContain('还没有创作记录')
      expect(container.querySelector('.home-media-result-prompt')?.textContent).toContain('历史任务')
      getPrompt()!.value = '旧草稿'
      const submit = () => container?.querySelector<HTMLButtonElement>(`[aria-label="${label}输入面板"] button`)?.click()
      let acceptPreviousTask!: (response: UserGenerationResponse) => void
      submitTask.mockImplementationOnce(() => new Promise(resolve => { acceptPreviousTask = resolve }))
      await act(async () => submit())
      expect(submitTask).toHaveBeenLastCalledWith({ sourceTaskId: '42', title: '历史任务' })

      const add = history?.querySelector<HTMLButtonElement>('button[aria-label="新增任务"]')
      expect(add).toBeTruthy()
      await act(async () => add?.click())
      expect(history?.querySelector('a[aria-current]')).toBeNull()
      expect(history?.querySelector('a')?.textContent).toContain('历史任务')
      expect(result?.querySelector('h2')?.textContent).toBe(kind === 'image' ? '今天想画点什么？' : '想做一段什么样的视频？')
      expect(result?.querySelector('img, video')).toBeNull()
      expect(getPrompt()?.value).toBe('')
      expect(listTasks).toHaveBeenCalledTimes(1)
      expect(readTask).toHaveBeenCalledTimes(1)

      const previousTask = { ...historicalTask, taskId: '43', prompt: '较晚返回的任务' }
      listTasks.mockResolvedValueOnce({ items: [previousTask, historicalTask], nextCursor: null })
      await act(async () => acceptPreviousTask({ task: previousTask }))
      expect(history?.textContent).toContain('较晚返回的任务')
      expect(history?.querySelector('a[aria-current]')).toBeNull()
      expect(result?.querySelector('h2')?.textContent).toBe(kind === 'image' ? '今天想画点什么？' : '想做一段什么样的视频？')

      getPrompt()!.value = '再次清空的草稿'
      await act(async () => add?.click())
      expect(getPrompt()?.value).toBe('')

      listTasks.mockResolvedValueOnce({ items: [submittedTask, historicalTask], nextCursor: null })
      readTask.mockResolvedValueOnce(submittedTask)
      await act(async () => submit())
      expect(window.location.search).toBe('?task=123')
      expect(history?.querySelector('a[aria-current="true"]')?.textContent).toContain('刚提交的任务')
    }
  )
})


it.each([
  ['image', 'en', 'Sign in to view your image tasks', 'Sign in'],
  ['video', 'zh-HK', '登入後可查看影片任務', '登入'],
] as const)('localizes the guest entry to %s tasks in %s', async (kind, language, description, action) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  readToken.mockReturnValue('')
  localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  await act(async () => root?.render(<UiLanguageProvider><HomeMediaTasksPage kind={kind} /></UiLanguageProvider>))
  expect(container.textContent).toContain(description)
  expect(container.querySelector('button')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(action)
})
