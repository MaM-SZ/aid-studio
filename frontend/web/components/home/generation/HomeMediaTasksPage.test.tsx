// @vitest-environment jsdom

import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HomeMediaTasksPage } from './HomeMediaTasksPage'

const { push, listTasks } = vi.hoisted(() => ({
  push: vi.fn(),
  listTasks: vi.fn(async (_kind: string) => ({ items: [], nextCursor: null }))
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams()
}))
vi.mock('@/stores/user', () => ({
  useUserStore: (select: (state: { token: string }) => unknown) => select({ token: 'test-token' })
}))
vi.mock('@/utils/business/generation', () => ({ userStandaloneGenerationTasks: listTasks }))
vi.mock('./HomeMediaComposer', () => ({
  HomeMediaComposer: ({ kind, onAccepted }: { kind: 'image' | 'video'; onAccepted: (id: string) => void }) =>
    createElement('section', { 'aria-label': `${kind === 'image' ? '图片' : '视频'}输入面板` },
      createElement('button', { onClick: () => onAccepted('123') }, '测试提交'))
}))

let root: ReturnType<typeof createRoot> | undefined
let container: HTMLElement | undefined

afterEach(async () => {
  if (root) await act(async () => root?.unmount())
  container?.remove()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('独立生成工作区', () => {
  it.each([['image', '图片', '/images'], ['video', '视频', '/videos']] as const)(
    '%s 进入页面时就显示输入面板，提交后刷新任务并选中结果',
    async (kind, label, path) => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
      container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)
      await act(async () => root?.render(createElement(HomeMediaTasksPage, { kind })))

      const history = container.querySelector(`[aria-label="${label}任务列表"]`)
      const result = container.querySelector(`[aria-label="${label}结果"]`)
      const composer = container.querySelector<HTMLElement>(`[aria-label="${label}输入面板"]`)
      expect(history).not.toBeNull()
      expect(result).not.toBeNull()
      expect(composer).not.toBeNull()
      expect(result?.nextElementSibling).toBe(composer)
      expect(container.querySelector('[role="dialog"]')).toBeNull()
      expect(listTasks).toHaveBeenCalledWith(kind)

      await act(async () => composer?.querySelector('button')?.click())
      expect(listTasks).toHaveBeenCalledTimes(2)
      expect(push).toHaveBeenCalledWith(`${path}?task=123`, { scroll: false })
      expect(container.querySelector(`[aria-label="${label}输入面板"]`)).not.toBeNull()
    }
  )
})
