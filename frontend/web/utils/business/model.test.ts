import { expect, it, vi } from 'vitest'
import { canvasUserModelListByFuncCodes, publicHomeMediaModelList, userModelList } from './model'
import { userProjectGenConfigGet } from './project'

const { post, canvasPost } = vi.hoisted(() => ({ post: vi.fn(), canvasPost: vi.fn() }))
vi.mock('~/utils/api', () => ({ request: { post } }))
vi.mock('~/utils/canvas/canvasApiClient', () => ({ canvasApiPost: canvasPost }))
vi.mock('@/utils/canvas/canvasQuote', () => ({ CANVAS_QUOTE_TIMEOUT_MS: 1000, canvasQuoteIdentity: () => 'test' }))

it('uses neutral display labels for old provider and model names across catalog entry points', async () => {
  const legacy = { id: 17, modelCode: 'visual-aid-official-auto-hd', modelName: 'AID视频高清', providerName: '视觉 AID 官方中转站' }
  const thirdParty = { id: 18, modelCode: 'aid-tools', modelName: 'AID Tools', providerName: 'AID Tools' }
  const models = [legacy, thirdParty]
  const expected = [{ ...legacy, modelName: '视频高清', providerName: '官方中转' }, thirdParty]
  post.mockResolvedValue({ code: 200, data: models })
  canvasPost.mockResolvedValue({ code: 200, data: [{ funcCode: 'video', defaultModelCode: legacy.modelCode, models }] })

  expect(await publicHomeMediaModelList('video')).toEqual(expected)
  expect(await userModelList({ modelType: 'video' })).toEqual(expected)
  const groups = await canvasUserModelListByFuncCodes(['video'])
  expect(groups[0]?.models).toEqual(expected)
  expect(groups[0]?.defaultModelCode).toBe(legacy.modelCode)
  post.mockResolvedValueOnce({ code: 200, data: [{ sceneCode: 'video', availableModels: models }] })
  const scenes = await userProjectGenConfigGet({ projectId: 7 })
  expect(scenes[0]?.availableModels).toEqual(expected)
  expect(legacy.providerName).toBe('视觉 AID 官方中转站')
})
