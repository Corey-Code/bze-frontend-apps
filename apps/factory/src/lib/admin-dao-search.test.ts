import { beforeEach, describe, expect, it, vi } from 'vitest'

// The admin field's search with the x/dao queries mocked; BZE Scan does not answer (fetch fails).
const m = vi.hoisted(() => ({ supported: vi.fn(), byAddress: vi.fn(), getDaos: vi.fn() }))

vi.mock('@bze/bze-ui-kit', async (importActual) => {
    const actual = await importActual<typeof import('@bze/bze-ui-kit')>()
    return { ...actual, isDaoModuleSupported: m.supported, getDaoByAddress: m.byAddress, getDaos: m.getDaos }
})

import { adminDaoSearch } from './admin-dao-search'

const DAO_ADDRESS = 'bze1sx6ep2vtlzsdj73tseeq3ydahqyt0ey2gs3tg0'
const DAO = { id: '7', name: 'Honey Guild', type: 'DAO_TYPE_STATIC_LIST', address: DAO_ADDRESS }

beforeEach(() => {
    localStorage.clear()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    m.supported.mockReset().mockResolvedValue(true)
    m.byAddress.mockReset().mockResolvedValue(DAO)
    m.getDaos.mockReset().mockResolvedValue({ items: [DAO], nextKey: null })
})

describe('adminDaoSearch', () => {
    it('names the DAO behind a valid address', async () => {
        expect(await adminDaoSearch.byAddress(DAO_ADDRESS)).toEqual({ id: '7', name: 'Honey Guild', address: DAO_ADDRESS, governed: 'Governed by a member list' })
    })

    it('does not look up an address that is still being typed', async () => {
        expect(await adminDaoSearch.byAddress(DAO_ADDRESS.slice(0, -3))).toBeNull()
        expect(m.byAddress).not.toHaveBeenCalled()
    })

    it('asks nothing of a node without x/dao', async () => {
        m.supported.mockResolvedValue(false)
        expect(await adminDaoSearch.byAddress(DAO_ADDRESS)).toBeNull()
        expect(m.byAddress).not.toHaveBeenCalled()
        expect(await adminDaoSearch.search('Honey')).toEqual({ state: 'unavailable' })
        expect(m.getDaos).not.toHaveBeenCalled()
    })

    it('asks BZE Scan nothing on a node without x/dao, even when Scan would answer', async () => {
        const scan = vi.fn(async (url: string) => (url.includes('member=')
            ? new Response('', { status: 400 })
            : new Response(JSON.stringify({ items: [{ id: 7, name: 'Honey Guild', type: 'DAO_TYPE_STATIC_LIST', address: DAO_ADDRESS }] }), { status: 200 })))
        vi.stubGlobal('fetch', scan)
        m.supported.mockResolvedValue(false)
        expect(await adminDaoSearch.search('Honey')).toEqual({ state: 'unavailable' })
        expect(scan).not.toHaveBeenCalled()
        expect(m.getDaos).not.toHaveBeenCalled()

        m.supported.mockResolvedValue(true)
        const answer = await adminDaoSearch.search('Honey')
        expect(answer).toEqual({ state: 'ok', items: [{ id: '7', name: 'Honey Guild', address: DAO_ADDRESS, governed: 'Governed by a member list' }] })
        expect(scan).toHaveBeenCalled()
    })
})
