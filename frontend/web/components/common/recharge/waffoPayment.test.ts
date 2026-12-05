import { describe, expect, it } from 'vitest'
import { payFlagsFromConfig, paymentCheckoutUrl } from './rechargeModalSupport'
import type { AuthPublicConfigData } from '@/types/business-api'

describe('Waffo recharge', () => {
  it('offers Waffo when it is the only enabled payment channel', () => {
    const config = { payment: { waffoEnabled: true } } as AuthPublicConfigData
    expect(payFlagsFromConfig(config)).toMatchObject({
      waffoEnabled: true, anyPaymentEnabled: true, defaultPayType: 'waffo'
    })
  })

  it('only opens HTTPS Waffo checkout addresses', () => {
    expect(paymentCheckoutUrl('https://checkout.waffo.ai/store/checkout/cs_a')).toBe('https://checkout.waffo.ai/store/checkout/cs_a')
    expect(paymentCheckoutUrl('https://checkout.waffo.ai.example.test/checkout/cs_a')).toBe('')
    expect(paymentCheckoutUrl('javascript:alert(1)')).toBe('')
  })
})
