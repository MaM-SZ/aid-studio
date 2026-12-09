// @vitest-environment jsdom

import { act, createElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { setAuthPublicConfigData } from '@/hooks/useAuthPublicConfig'
import type { AuthPublicConfigData, UserModelListItem } from '@/types/business-api'
import { StudioModelPicker } from './StudioModelPicker'

vi.mock('@/components/studio/canvas/StudioCanvasPopover', () => ({
  StudioCanvasPopover: ({ children, content, open, onOpenChange }: {
    children: ReactNode; content: ReactNode; open: boolean; onOpenChange: (open: boolean) => void
  }) => createElement('div', null, createElement('div', { onClick: () => onOpenChange(!open) }, children), open ? content : null)
}))
vi.mock('@/components/studio/canvas/StudioCanvasTooltip', () => ({
  StudioCanvasTooltip: ({ children }: { children: ReactNode }) => children
}))
vi.mock('@/hooks/studio/useStudioCatalog', () => ({ useStudioModels: () => ({ data: [], loading: false }) }))
vi.mock('@/hooks/studio/useStudioPreferredModelCode', () => ({ useStudioPreferredModelCode: () => '' }))

const defaultPolicy = { codeLength: 6, codeExpireMinutes: 5, sendIntervalSeconds: 120, dailyLimit: 10 }
const publicConfig: AuthPublicConfigData = {
  captcha: { enabled: false },
  smsPolicy: { ...defaultPolicy, channel: 'sms' },
  emailPolicy: { ...defaultPolicy, channel: 'email' }
}
const models: UserModelListItem[] = [
  { id: 1, modelCode: 'image-one', modelName: '生图示例', modelType: 'image', providerName: '示例供应商' },
  { id: 2, modelCode: 'image-two', modelName: '备用模型', modelType: 'image' }
]

it.each([undefined, 'topRight'] as const)('模型菜单 %s 可全站关闭供应商与备用描述，仍能选择模型', async (popupPlacement) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const onChange = vi.fn()
  try {
    await act(async () => {
      setAuthPublicConfigData(publicConfig)
      root.render(createElement(StudioModelPicker, {
        value: models[0].modelCode, options: models, syncDefaults: false, popupPlacement, onChange
      }))
    })
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="选择生成模型"]')!.click())
    const rows = () => [...host.querySelectorAll<HTMLButtonElement>('[role="option"], [role="menuitem"]')]
    expect(rows().map(row => row.querySelector('small')?.textContent)).toEqual(['示例供应商', 'image-two'])

    const basic = { model_picker_show_provider_name: 'false' }
    await act(async () => setAuthPublicConfigData({ ...publicConfig, basic }))
    expect(rows().map(row => row.textContent)).toEqual(['生图示例', '备用模型'])
    expect(rows().every(row => !row.querySelector('small'))).toBe(true)
    await act(async () => rows()[1].click())
    expect(onChange).toHaveBeenCalledWith('image-two', models[1])
  } finally {
    await act(async () => root.unmount())
    setAuthPublicConfigData(publicConfig)
    sessionStorage.clear()
    host.remove()
    vi.unstubAllGlobals()
  }
})
