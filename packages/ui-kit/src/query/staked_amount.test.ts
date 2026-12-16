import { describe, expect, it, vi } from 'vitest'
import { getStakedAmount, StakedAmountQueries, sumStakedAmount } from './staked_amount'

const TOKEN = 'factory/bze1creator/mytoken'
const OTHER = 'factory/bze1creator/other'

const sr = (staking_denom: string, staked_amount: string, payouts: number, duration: number) =>
    ({ staking_denom, staked_amount, payouts, duration })

const rewards = [
    sr(TOKEN, '300', 4, 10), // active
    sr(TOKEN, '200', 10, 10), // finished, still holds stakes
    sr(TOKEN, '0', 10, 10), // finished and empty
    sr(OTHER, '9999', 1, 10), // stakes another token
]

// The chain reads come in through this interface, so they are all mocks.
const queries = (overrides: Partial<StakedAmountQueries> = {}): StakedAmountQueries => ({
    getDenomReward: vi.fn(async () => ({ staked_amount: '1000' })),
    getStakingRewards: vi.fn(async () => ({ list: rewards })),
    ...overrides,
})

describe('getStakedAmount', () => {
    it('adds the DR, the active SRs and the finished SRs that still hold stakes; SRs of other tokens are left out', async () => {
        const q = queries()
        const staked = await getStakedAmount(TOKEN, q)

        expect(q.getDenomReward).toHaveBeenCalledWith(TOKEN)
        expect(staked.total.toString()).toBe('1500')
        expect(staked.denomReward.toString()).toBe('1000')
        expect(staked.activeStakingRewards.toString()).toBe('300')
        expect(staked.finishedStakingRewards.toString()).toBe('200')
    })

    it('counts 0 for a token without a DR', async () => {
        const staked = await getStakedAmount(TOKEN, queries({ getDenomReward: vi.fn(async () => undefined) }))

        expect(staked.denomReward.isZero()).toBe(true)
        expect(staked.total.toString()).toBe('500')
    })

    it('throws when the DR cannot be read', async () => {
        const failing = queries({ getDenomReward: vi.fn(async () => { throw new Error('node down') }) })
        await expect(getStakedAmount(TOKEN, failing)).rejects.toThrow('node down')
    })

    it('reads an SR list without a list as no SRs', async () => {
        const staked = await getStakedAmount(TOKEN, queries({ getStakingRewards: vi.fn(async () => ({})) }))
        expect(staked.total.toString()).toBe('1000')
    })
})

describe('sumStakedAmount', () => {
    it('sums already loaded data the same way, with bigint payouts and a missing staked_amount', () => {
        const staked = sumStakedAmount(TOKEN, { staked_amount: '5' }, [
            { staking_denom: TOKEN, staked_amount: '7', payouts: 3n, duration: 10n },
            { staking_denom: TOKEN, payouts: 10n, duration: 10n },
        ])

        expect(staked.total.toString()).toBe('12')
        expect(staked.activeStakingRewards.toString()).toBe('7')
        expect(staked.finishedStakingRewards.isZero()).toBe(true)
    })
})
