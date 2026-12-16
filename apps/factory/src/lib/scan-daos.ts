import type { ScanDaoHit, ScanDaos } from './dao-name-search'

/** BZE Scan's DAO list through the Factory's own `/api/scan/*` route (the browser side). */
export function createBrowserScanDaos(get: typeof fetch = (...a) => fetch(...a)): ScanDaos {
    let probe: Promise<'yes' | 'no' | 'unknown'> | undefined
    return {
        filtersSupported() {
            if (!probe) {
                const attempt = get('/api/scan/daos?member=not-an-address&limit=1').then(
                    (r): 'yes' | 'no' | 'unknown' => (r.status === 400 ? 'yes' : r.status === 200 ? 'no' : 'unknown'),
                    (): 'yes' | 'no' | 'unknown' => 'unknown',
                )
                probe = attempt
                // only a definite answer is kept; an unanswered probe is asked again
                void attempt.then((v) => { if (v === 'unknown' && probe === attempt) probe = undefined })
            }
            return probe
        },
        async byName(q, limit) {
            const r = await get(`/api/scan/daos?${new URLSearchParams({ q, limit: String(limit) })}`)
            if (!r.ok) throw new Error(`BZE Scan answered HTTP ${r.status}`)
            const body = await r.json() as { items?: ScanDaoHit[] }
            if (!Array.isArray(body.items)) throw new Error('BZE Scan answered with an unexpected body')
            return body.items
        },
    }
}
