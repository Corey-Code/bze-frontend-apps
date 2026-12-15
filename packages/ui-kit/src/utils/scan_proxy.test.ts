import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createScanRouteProxyHandler, type ScanProxyFetcher, type ScanProxyRoute } from './scan_proxy'

const BASE = 'https://scan.test'
const ROUTES: ScanProxyRoute[] = [
    [/^things$/, ['tag', 'limit']],
    [/^things\/\d+$/, []],
]

let fetcher: ReturnType<typeof vi.fn<ScanProxyFetcher>>
let GET: ReturnType<typeof createScanRouteProxyHandler>['GET']

const call = (path: string, search = '') =>
    GET(new Request(`https://app.test/api/scan/${path}${search}`), { params: Promise.resolve({ path: path.split('/') }) })

beforeEach(() => {
    fetcher = vi.fn<ScanProxyFetcher>()
    ;({ GET } = createScanRouteProxyHandler({ baseUrl: `${BASE}//`, routes: ROUTES, fetcher }))
})

afterEach(() => vi.restoreAllMocks())

describe('createScanRouteProxyHandler', () => {
    it("forwards a listed route to Scan's /api/v1 with only its own parameters, repeated ones kept, empty ones dropped", async () => {
        fetcher.mockResolvedValue(new Response('{"items":[1]}', { status: 200, headers: { 'Cache-Control': 'public, max-age=60' } }))
        const res = await call('things', '?tag=a&tag=b&tag=&evil=1&limit=5')

        expect(fetcher).toHaveBeenCalledTimes(1)
        expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/api/v1/things?tag=a&tag=b&limit=5`)
        expect(fetcher.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal)
        expect(res.status).toBe(200)
        expect(res.headers.get('Content-Type')).toBe('application/json')
        // read fresh, whatever Scan's own header says
        expect(res.headers.get('Cache-Control')).toBe('no-store')
        expect(await res.json()).toEqual({ items: [1] })
    })

    it('a route without parameters forwards none', async () => {
        fetcher.mockResolvedValue(new Response('{}', { status: 200 }))
        await call('things/7', '?tag=a')
        expect(fetcher.mock.calls[0][0]).toBe(`${BASE}/api/v1/things/7`)
    })

    it('answers 404 for a route that is not listed, without calling Scan', async () => {
        for (const path of ['other', 'things/x', 'things/7/more']) {
            const res = await call(path)
            expect(res.status).toBe(404)
            expect(await res.json()).toEqual({ error: 'not found' })
            expect(res.headers.get('Cache-Control')).toBe('no-store')
        }
        expect(fetcher).not.toHaveBeenCalled()
    })

    it("passes Scan's 400 and 404 through with their bodies and maps any other failure to 502", async () => {
        fetcher.mockResolvedValueOnce(new Response('{"error":"bad tag"}', { status: 400 }))
        const refused = await call('things', '?tag=x')
        expect(refused.status).toBe(400)
        expect(await refused.json()).toEqual({ error: 'bad tag' })

        fetcher.mockResolvedValueOnce(new Response('{"error":"none"}', { status: 404 }))
        expect((await call('things/7')).status).toBe(404)

        fetcher.mockResolvedValueOnce(new Response('{"error":"boom"}', { status: 500 }))
        const failed = await call('things')
        expect(failed.status).toBe(502)
        expect(await failed.json()).toEqual({ error: 'boom' })
        expect(failed.headers.get('Cache-Control')).toBe('no-store')
    })

    it('answers 502 when Scan cannot be reached', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
        fetcher.mockRejectedValueOnce(new Error('down'))
        const res = await call('things')
        expect(res.status).toBe(502)
        expect(await res.json()).toEqual({ error: 'BZE Scan unavailable' })
        expect(logged).toHaveBeenCalled()
    })
})
