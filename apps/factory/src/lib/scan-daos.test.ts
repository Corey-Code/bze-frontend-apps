import { describe, expect, it, vi } from 'vitest'
import { createBrowserScanDaos } from './scan-daos'

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status })

describe('createBrowserScanDaos', () => {
    it('byName asks the app route and returns the items', async () => {
        const get = vi.fn(async () => reply(200, { items: [{ id: 1, name: 'Hive', type: 'stake', address: 'bze1x' }] }))
        const hits = await createBrowserScanDaos(get as unknown as typeof fetch).byName('hive', 8)
        expect(get).toHaveBeenCalledWith('/api/scan/daos?q=hive&limit=8')
        expect(hits).toEqual([{ id: 1, name: 'Hive', type: 'stake', address: 'bze1x' }])
    })

    it('byName throws on an error answer or an unexpected body', async () => {
        await expect(createBrowserScanDaos((async () => reply(502)) as unknown as typeof fetch).byName('hive', 8)).rejects.toThrow()
        await expect(createBrowserScanDaos((async () => reply(200, { nope: 1 })) as unknown as typeof fetch).byName('hive', 8)).rejects.toThrow()
    })

    it('reads the probe once: 400 means Scan runs its filters, 200 means it ignores them, and a failed probe is asked again', async () => {
        const get = vi.fn().mockResolvedValueOnce(reply(500)).mockResolvedValue(reply(400))
        const scan = createBrowserScanDaos(get as unknown as typeof fetch)
        expect(await scan.filtersSupported()).toBe('unknown')
        await Promise.resolve()
        expect(await scan.filtersSupported()).toBe('yes')
        expect(await scan.filtersSupported()).toBe('yes')
        expect(get).toHaveBeenCalledTimes(2)
        expect(await createBrowserScanDaos((async () => reply(200)) as unknown as typeof fetch).filtersSupported()).toBe('no')
    })
})
