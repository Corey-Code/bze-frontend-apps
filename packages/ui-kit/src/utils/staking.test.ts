import { describe, expect, it } from 'vitest'
import BigNumber from 'bignumber.js'
import { calcNativeStakingDailyDistribution } from './staking'

describe('calcNativeStakingDailyDistribution', () => {
    it('is the annual provisions over 365 days when there is no community tax', () => {
        expect(calcNativeStakingDailyDistribution('0', new BigNumber(3650)).toString()).toBe('10')
    })

    it('takes the community tax off first', () => {
        expect(calcNativeStakingDailyDistribution('0.02', new BigNumber(3650)).toString()).toBe('9.8')
    })

    it('treats a missing community tax as none', () => {
        expect(calcNativeStakingDailyDistribution('', new BigNumber(3650)).toString()).toBe('10')
    })

    it('is zero without annual provisions', () => {
        expect(calcNativeStakingDailyDistribution('0.02', new BigNumber(0)).isZero()).toBe(true)
    })
})
