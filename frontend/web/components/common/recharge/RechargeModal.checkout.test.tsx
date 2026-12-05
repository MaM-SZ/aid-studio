// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RechargeModal } from '../RechargeModal'
import { payFlagsFromConfig } from './rechargeModalSupport'
import type { AuthPublicConfigData, RechargeOrderRow } from '@/types/business-api'

const api = vi.hoisted(() => ({ create: vi.fn(), repay: vi.fn(), list: vi.fn(), push: vi.fn(), warn: vi.fn() }))
const config = { payment: { waffoEnabled: true } } as AuthPublicConfigData
const checkoutUrl = 'https://checkout.waffo.ai/store/checkout/cs_recharge'
const checkoutOrder = { orderNo: 'R1', checkoutUrl }
const pkg = { id: 1, packageName: '充值套餐', credits: 10, payPrice: 10, originalPrice: 10 }

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: api.push }) }))
vi.mock('@/hooks/useAuthPublicConfig', () => ({ useAuthPublicConfig: () => payFlagsFromConfig(config) }))
vi.mock('@/utils/rechargePaymentConfiguration', () => ({ loadRechargePaymentConfiguration: async () => config }))
vi.mock('@/stores/user', () => ({
  useUserStore: Object.assign((select: (state: object) => unknown) => select({ token: 'test', user: null }), {
    getState: () => ({ fetchProfile: async () => null })
  })
}))
vi.mock('~/utils/businessApi', () => ({
  rechargeOrderCreate: api.create,
  rechargeOrderRepay: api.repay,
  rechargeOrderList: api.list,
  rechargePackageList: async () => [pkg],
  rechargeOrderCancel: vi.fn(),
  rechargeOrderQuery: vi.fn()
}))
vi.mock('~/utils/payQrImage', () => ({ payQrToImageSrc: async () => 'data:image/png;base64,AAAA' }))
vi.mock('antd', () => ({
  Modal: ({ open, title, children }: { open: boolean; title: ReactNode; children: ReactNode }) => (
    open ? <section role="dialog">{title}{children}</section> : null
  ),
  message: { success: vi.fn(), warning: api.warn, error: vi.fn() }
}))
vi.mock('./RechargeOrdersDrawer', () => ({
  RechargeOrdersDrawer: ({ open, orders, onRepay, onClose }: {
    open: boolean
    orders: RechargeOrderRow[]
    onRepay: (row: RechargeOrderRow) => void
    onClose: () => void
  }) => (
    open && orders[0] ? <>
      <button type="button" onClick={() => onRepay(orders[0])}>立即支付</button>
      <button type="button" onClick={onClose}>关闭订单管理</button>
    </> : null
  )
}))

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  config.payment = { waffoEnabled: true }
  api.list.mockResolvedValue({ rows: [{ ...checkoutOrder, ...pkg, payStatus: 'pending', payChannel: 'waffo' }] })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

async function mountRecharge() {
  await act(async () => root.render(<RechargeModal open onOpenChange={vi.fn()} />))
}

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

async function clickButton(label: string) {
  const button = [...host.querySelectorAll('button')].find((item) => item.textContent?.trim() === label)
  expect(button).toBeDefined()
  await act(async () => button!.click())
}

describe('Waffo checkout navigation', () => {
  it('navigates immediately after creating a Waffo order', async () => {
    api.create.mockResolvedValue(checkoutOrder)
    await mountRecharge()
    await clickButton('充值')
    expect(api.create).toHaveBeenCalledWith({ packageId: 1, payType: 'waffo' })
    expect(api.push).toHaveBeenCalledExactlyOnceWith(checkoutUrl)
    expect(host.textContent).not.toContain('扫码支付')
  })

  it('navigates for a resumed Waffo order without mounting the QR modal', async () => {
    let finishRepay!: (response: typeof checkoutOrder) => void
    api.repay.mockReturnValue(new Promise((resolve) => { finishRepay = resolve }))
    await mountRecharge()
    await clickButton('订单管理')
    await clickButton('立即支付')
    expect(host.textContent).not.toContain('扫码支付')
    await act(async () => finishRepay(checkoutOrder))
    expect(api.repay).toHaveBeenCalledExactlyOnceWith('R1')
    expect(api.push).toHaveBeenCalledExactlyOnceWith(checkoutUrl)
    expect(host.textContent).not.toContain('扫码支付')
  })

  it('keeps the existing QR flow and opens Waffo directly when selected', async () => {
    config.payment = { alipayEnabled: true, waffoEnabled: true }
    await mountRecharge()
    api.create.mockResolvedValueOnce({ orderNo: 'R2', qrCode: 'qr' }).mockResolvedValueOnce(checkoutOrder)
    await clickButton('充值')
    expect(api.create).toHaveBeenCalledExactlyOnceWith({ packageId: 1, payType: 'alipay' })
    expect(host.querySelector('img[alt="支付二维码"]')).not.toBeNull()
    expect(api.push).not.toHaveBeenCalled()
    await clickButton('Waffo')
    expect(api.create).toHaveBeenNthCalledWith(2, { packageId: 1, payType: 'waffo' })
    expect(api.push).toHaveBeenCalledExactlyOnceWith(checkoutUrl)
  })

  it('ignores a pending Waffo checkout after closing order management', async () => {
    let finishRepay!: (response: typeof checkoutOrder) => void
    api.repay.mockReturnValue(new Promise((resolve) => { finishRepay = resolve }))
    await mountRecharge()
    await clickButton('订单管理')
    await clickButton('立即支付')
    await clickButton('关闭订单管理')
    await act(async () => finishRepay(checkoutOrder))
    expect(api.push).not.toHaveBeenCalled()
  })

  it('keeps the package screen on an invalid checkout link', async () => {
    api.create.mockResolvedValue({ ...checkoutOrder, checkoutUrl: 'https://checkout.waffo.ai.example.test/checkout/cs_recharge' })
    await mountRecharge()
    await clickButton('充值')
    expect(api.push).not.toHaveBeenCalled()
    expect(api.warn).toHaveBeenCalledWith('未获取到支付信息，请稍后重试')
    expect(host.textContent).not.toContain('扫码支付')
  })
})
