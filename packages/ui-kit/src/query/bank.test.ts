import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// getAddressDenomBalance reads the REST endpoint from the settings and calls fetch; getAddressBalances
// goes through bzejs' LCD client, which is replaced so each test controls the wire response and can
// inspect the request (address, pagination key and limit).
const { spendableBalancesMock } = vi.hoisted(() => ({ spendableBalancesMock: vi.fn() }))

vi.mock('../storage/settings', () => ({ getSettings: () => ({ endpoints: { restEndpoint: 'https://rest.test' } }) }))
vi.mock('../constants/chain', () => ({ getLockerAddress: () => '' }))
vi.mock('./client', () => ({
    getRestClient: async () => ({ cosmos: { bank: { v1beta1: { spendableBalances: spendableBalancesMock } } } }),
}))

import { getAddressBalances, getAddressDenomBalance } from './bank'

const answer = (status: number, body: unknown) => vi.fn().mockResolvedValue({ status, json: async () => body })

describe('getAddressDenomBalance', () => {
    afterEach(() => vi.unstubAllGlobals())

    it('reads the balance of one denom from the by_denom route', async () => {
        const fetchMock = answer(200, { balance: { denom: 'factory/a/x', amount: '1234' } })
        vi.stubGlobal('fetch', fetchMock)
        expect(await getAddressDenomBalance('bze1pool', 'factory/a/x')).toBe('1234')
        expect(fetchMock).toHaveBeenCalledWith('https://rest.test/cosmos/bank/v1beta1/balances/bze1pool/by_denom?denom=factory%2Fa%2Fx')
    })

    it('is undefined on a failing node or an unreadable answer', async () => {
        vi.stubGlobal('fetch', answer(500, {}))
        expect(await getAddressDenomBalance('bze1pool', 'factory/a/x')).toBeUndefined()
        vi.stubGlobal('fetch', answer(200, { balance: { amount: 'abc' } }))
        expect(await getAddressDenomBalance('bze1pool', 'factory/a/x')).toBeUndefined()
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')))
        expect(await getAddressDenomBalance('bze1pool', 'factory/a/x')).toBeUndefined()
    })
})

const coins = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({ denom: `factory/bze1owner/coin${from + i}`, amount: '1' }))

describe('getAddressBalances', () => {
    beforeEach(() => {
        spendableBalancesMock.mockReset()
    })

    it('reads every page, so a wallet with more denoms than one page keeps them all', async () => {
        spendableBalancesMock
            .mockResolvedValueOnce({ balances: coins(0, 100), pagination: { next_key: btoa('k') } })
            .mockResolvedValueOnce({ balances: coins(100, 20), pagination: { next_key: null } })

        const balances = await getAddressBalances('bze1user')

        expect(balances).toHaveLength(120)
        expect(balances[0].denom).toBe('factory/bze1owner/coin0')
        expect(balances[119].denom).toBe('factory/bze1owner/coin119')
        expect(spendableBalancesMock).toHaveBeenCalledTimes(2)

        const first = spendableBalancesMock.mock.calls[0][0]
        expect(first.address).toBe('bze1user')
        expect(first.pagination.key).toHaveLength(0)
        expect(first.pagination.limit).toBe(BigInt(500))

        const second = spendableBalancesMock.mock.calls[1][0].pagination
        expect(String.fromCharCode(...second.key)).toBe('k')
        expect(second.limit).toBe(BigInt(500))
    })

    it('returns no balances when the node cannot answer', async () => {
        spendableBalancesMock.mockRejectedValue(new Error('network down'))
        vi.spyOn(console, 'error').mockImplementation(() => {})

        expect(await getAddressBalances('bze1user')).toEqual([])
    })
})
