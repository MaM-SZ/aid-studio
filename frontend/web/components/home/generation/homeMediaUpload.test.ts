import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ossRemoteUploadSingle } from '@/utils/business/asset'

const { post } = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('~/utils/api', () => ({ request: { post } }))

const uploaded = { url: '/image.png', fileName: 'image.png', originalFileName: 'input.png', fileSize: 32 }
const receipt = '10b9b756-54c2-4dc1-86e3-4cbd58cb4b68'

beforeEach(() => { post.mockReset() })

describe('统一 OSS 上传', () => {
  it('复用原有上传接口并返回独立生成的参考图回执', async () => {
    post.mockResolvedValue({ code: 200, data: [uploaded], referenceUploadId: receipt })
    const file = new File(['image'], 'input.png', { type: 'image/png' })

    await expect(ossRemoteUploadSingle(file, undefined, undefined, { generationReference: true }))
      .resolves.toEqual({ ...uploaded, referenceUploadId: receipt })

    const [url, form] = post.mock.calls[0]!
    expect(url).toBe('/api/user/oss/upload')
    expect(form.get('files')).toEqual(file)
    expect(form.get('generationReference')).toBe('true')
  })

  it('普通上传沿用原有请求和响应', async () => {
    post.mockResolvedValue({ code: 200, data: [uploaded] })
    const file = new File(['image'], 'input.png', { type: 'image/png' })

    await expect(ossRemoteUploadSingle(file, 'images')).resolves.toEqual(uploaded)

    const [url, form] = post.mock.calls[0]!
    expect(url).toBe('/api/user/oss/upload')
    expect(form.get('customDir')).toBe('images')
    expect(form.has('generationReference')).toBe(false)
  })
})
