import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The circuit and halted-denoms readers forget their cached list on demand (after a guardian tx).
const { store, haltedDenomsMock } = vi.hoisted(() => ({ store: new Map<string, string>(), haltedDenomsMock: vi.fn() }))

vi.mock('../storage/settings', () => ({ getSettings: () => ({ endpoints: { restEndpoint: 'https://rest.example' } }) }))
vi.mock('../storage/storage', () => ({
    getFromLocalStorage: (k: string) => store.get(k) ?? null,
    setInLocalStorage: (k: string, v: string) => { store.set(k, v); return true },
    removeFromLocalStorage: (k: string) => { store.delete(k) },
}))
vi.mock('./client', () => ({ getRestClient: async () => ({ bze: { tradebin: { haltedDenoms: haltedDenomsMock } } }) }))

import { getDisabledMessages, invalidateDisabledMessages } from './circuit'
import { getHaltedDenoms, invalidateHaltedDenoms } from './halted_denoms'

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

beforeEach(() => {
    store.clear()
    haltedDenomsMock.mockReset()
})

afterEach(() => vi.unstubAllGlobals())

describe('invalidateDisabledMessages', () => {
    it('makes the next read ask the chain again', async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce(json({ disabled_list: [] })).mockResolvedValueOnce(json({ disabled_list: ['/bze.tradebin.MsgMultiSwap'] }))
        vi.stubGlobal('fetch', fetchMock)

        expect(await getDisabledMessages()).toEqual([])
        expect(await getDisabledMessages()).toEqual([])
        invalidateDisabledMessages()

        expect(await getDisabledMessages()).toEqual(['/bze.tradebin.MsgMultiSwap'])
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })
})

describe('invalidateHaltedDenoms', () => {
    it('makes the next read ask the chain again', async () => {
        haltedDenomsMock.mockResolvedValueOnce({ denoms: [] }).mockResolvedValueOnce({ denoms: ['utoken'] })

        expect(await getHaltedDenoms()).toEqual([])
        expect(await getHaltedDenoms()).toEqual([])
        invalidateHaltedDenoms()

        expect(await getHaltedDenoms()).toEqual(['utoken'])
        expect(haltedDenomsMock).toHaveBeenCalledTimes(2)
    })
})
