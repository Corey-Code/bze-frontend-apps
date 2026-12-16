import { describe, expect, it, vi } from 'vitest'
import type { Dao } from '@bze/bze-ui-kit'
import { createDaoNameSearch, type DaoDirectory, type ScanDaos } from './dao-name-search'

const dao = (id: number, name: string, type = 'DAO_TYPE_STATIC_LIST') => ({ id: String(id), name, address: `bze1dao${id}`, type }) as unknown as Dao

const directory = (pages: Dao[][], over: Partial<DaoDirectory> = {}): DaoDirectory => ({
    getDaos: vi.fn(async (req) => {
        const i = req?.key ? Number(req.key) : 0
        return { items: pages[i], nextKey: i + 1 < pages.length ? String(i + 1) : null }
    }),
    getDaoByAddress: vi.fn(async () => null),
    ...over,
})

const scanOf = (over: Partial<ScanDaos> = {}): ScanDaos => ({
    filtersSupported: vi.fn(async () => 'yes' as const),
    byName: vi.fn(async () => [{ id: 7, name: 'Scan Hive', type: 'stake', address: 'bze1scan7' }]),
    ...over,
})

describe('createDaoNameSearch with the chain list only', () => {
    it('finds DAOs by part of the name, any case, across pages, with how they are governed', async () => {
        const search = createDaoNameSearch(directory([[dao(1, 'Hive Council')], [dao(2, 'Honey Stakers', 'DAO_TYPE_STAKE'), dao(3, 'Other')]]))
        expect(await search.search('ho')).toEqual({
            state: 'ok',
            items: [{ id: '2', name: 'Honey Stakers', address: 'bze1dao2', governed: 'Governed by stakers' }],
        })
        expect(await search.search('HIVE')).toMatchObject({ items: [{ name: 'Hive Council', governed: 'Governed by a member list' }] })
    })

    it('reads the list once, and caps the answer at eight', async () => {
        const dir = directory([Array.from({ length: 20 }, (_, i) => dao(i, `Council ${i}`))])
        const search = createDaoNameSearch(dir)
        const answer = await search.search('council')
        expect(answer.state === 'ok' && answer.items).toHaveLength(8)
        await search.search('council 1')
        expect(dir.getDaos).toHaveBeenCalledTimes(1)
    })

    it('answers nothing under two letters, and unavailable when the list cannot be read (then retries)', async () => {
        const getDaos = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue({ items: [dao(1, 'Hive')], nextKey: null })
        const search = createDaoNameSearch(directory([[]], { getDaos }))
        expect(await search.search('h')).toEqual({ state: 'ok', items: [] })
        expect(getDaos).not.toHaveBeenCalled()
        expect(await search.search('hive')).toEqual({ state: 'unavailable' })
        expect(await search.search('hive')).toMatchObject({ state: 'ok', items: [{ name: 'Hive' }] })
    })

    it('byAddress names the DAO behind an account, and never throws', async () => {
        const search = createDaoNameSearch(directory([[]], { getDaoByAddress: vi.fn().mockResolvedValueOnce(dao(4, 'Hive')).mockRejectedValueOnce(new Error('x')) }))
        expect(await search.byAddress(' bze1dao4 ')).toMatchObject({ id: '4', name: 'Hive' })
        expect(await search.byAddress('bze1dao4')).toBeNull()
    })
})

describe('createDaoNameSearch with BZE Scan', () => {
    it("uses Scan's name search first, and never reads the chain list", async () => {
        const dir = directory([[dao(1, 'Hive Council')]])
        const scan = scanOf()
        const answer = await createDaoNameSearch(dir, scan).search(' hive ')
        expect(answer).toEqual({ state: 'ok', items: [{ id: '7', name: 'Scan Hive', address: 'bze1scan7', governed: 'Governed by stakers' }] })
        expect(scan.byName).toHaveBeenCalledWith('hive', 8)
        expect(dir.getDaos).not.toHaveBeenCalled()
    })

    it.each([
        ['Scan is down', scanOf({ byName: vi.fn().mockRejectedValue(new Error('down')) })],
        ['Scan is an older one that ignores the filters', scanOf({ filtersSupported: vi.fn(async () => 'no' as const) })],
        ['Scan did not answer the probe', scanOf({ filtersSupported: vi.fn(async () => 'unknown' as const) })],
    ])('falls back to the chain list when %s', async (_why, scan) => {
        const answer = await createDaoNameSearch(directory([[dao(1, 'Hive Council')]]), scan).search('hive')
        expect(answer).toMatchObject({ state: 'ok', items: [{ id: '1', name: 'Hive Council' }] })
    })
})
