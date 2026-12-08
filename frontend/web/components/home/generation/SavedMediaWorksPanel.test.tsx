// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SavedMediaWorksPanel } from './SavedMediaWorksPanel'

const { list, upload } = vi.hoisted(() => ({ list: vi.fn(), upload: vi.fn() }))
vi.mock('@/utils/business/generation', () => ({ userSavedMediaWorks: list }))
vi.mock('@/utils/business/asset', () => ({ ossRemoteUploadSingle: upload }))
vi.mock('@/stores/user', () => ({
  useUserStore: Object.assign((select: (state: { token: string }) => unknown) => select({ token: 'test-token' }), {
    getState: () => ({ token: 'test-token' })
  })
}))
vi.mock('@/stores/loginModal', () => ({ openLoginModal: vi.fn() }))
vi.mock('~/composables/useAuthPublicConfig', () => ({ loadPublicConfig: async () => null }))

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  list.mockResolvedValue({ items: [] })
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

describe('我的图片和视频', () => {
  it('首批作品就绪前在对应的卡片位置保留占位', async () => {
    const { promise, resolve } = Promise.withResolvers<{ items: { id: string; title: string; url: string }[] }>()
    list.mockReturnValueOnce(promise)
    await act(async () => root.render(<SavedMediaWorksPanel kind="image" query="" />))
    const grid = host.querySelector('.works-lib-grid--media')
    expect(grid?.querySelector('button[aria-label="新建图片"]')).not.toBeNull()
    expect(grid?.querySelector('[role="status"][aria-label="正在加载作品"]')).not.toBeNull()
    await act(async () => resolve({ items: [{ id: '12', title: '已保存作品', url: '/profile/work.png' }] }))
    expect(host.querySelector('.works-lib-grid--media')).toBe(grid)
    expect(grid?.querySelector('[role="status"]')).toBeNull()
    expect(grid?.textContent).toContain('已保存作品')
  })

  it.each([
    ['image', '图片', 'IMAGE', 'image/png', 'test.png'],
    ['video', '视频', 'VIDEO', 'video/mp4', 'test.mp4']
  ] as const)('从空的 %s 分类新建并上传，成功后刷新当前列表', async (kind, label, mediaType, mime, name) => {
    const file = new File(['media'], name, { type: mime })
    const savedWork = { id: '12', mediaType, title: name, url: `/profile/${name}` }
    upload.mockResolvedValue({ url: savedWork.url, savedMediaWork: savedWork })
    list.mockResolvedValueOnce({ items: [] }).mockResolvedValueOnce({ items: [savedWork] })
    await act(async () => root.render(<SavedMediaWorksPanel kind={kind} query="" />))
    const add = host.querySelector<HTMLButtonElement>(`button[aria-label="新建${label}"]`)
    expect(add?.disabled).toBe(false)
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
    const click = vi.spyOn(input, 'click').mockImplementation(() => {})
    await act(async () => add?.click())
    expect(click).toHaveBeenCalledOnce()
    expect(input.accept).toBe(`${kind}/*`)
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
    expect(upload).toHaveBeenCalledWith(file, undefined, undefined, { savedMediaType: mediaType })
    expect(list).toHaveBeenCalledTimes(2)
    expect(list).toHaveBeenLastCalledWith(mediaType, '', undefined)
    expect(host.textContent).toContain(name)
  })

  it('明确提示后端版本不支持作品服务，并避免把普通上传误当成收藏成功', async () => {
    list.mockRejectedValueOnce({ msg: '接口不存在', code: 404 })
    await act(async () => root.render(<SavedMediaWorksPanel kind="image" query="" />))
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('作品服务尚未部署')
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="新建图片"]')?.disabled).toBe(true)
  })
})
