import { governedByText, type Dao, type DaoNameSearch, type DaoPage, type DaoPageRequest, type FoundDao } from '@bze/bze-ui-kit'

/** The chain side: the DAO list (the fallback) and the DAO behind an account. Injected. */
export interface DaoDirectory {
    getDaos(page?: DaoPageRequest): Promise<DaoPage<Dao>>;
    getDaoByAddress(address: string): Promise<Dao | null>;
}

/** What BZE Scan's DAO name search answers, as the search reads it. */
export interface ScanDaoHit {
    id: number | string;
    name: string;
    type: string;
    address: string;
}

/** BZE Scan's DAO list through the app's own route. Injected, so it can be swapped. */
export interface ScanDaos {
    /** 'yes' when Scan runs its filters; an older Scan ignores `q` and answers every DAO. 'unknown': not answering. */
    filtersSupported(): Promise<'yes' | 'no' | 'unknown'>;
    byName(q: string, limit: number): Promise<ScanDaoHit[]>;
}

const PAGE = 200
const MAX_PAGES = 10
const LIMIT = 8

const found = (d: { id: number | string; name: string; address: string; type: string }): FoundDao =>
    ({ id: String(d.id), name: d.name, address: d.address, governed: governedByText(d.type) })

/**
 * The Create-DAO flow's name search for the Admin step. The first source is BZE Scan's name search,
 * the one the DAO app uses to nominate (only when Scan runs its filters). When Scan is down, or
 * is an older one, it falls back to the chain's DAO list (the first 2,000 DAOs, read once), so the
 * field stays useful. A list that cannot be read answers `unavailable`: paste only.
 */
export function createDaoNameSearch(directory: DaoDirectory, scan?: ScanDaos): DaoNameSearch {
    let all: Promise<Dao[]> | undefined
    const load = (): Promise<Dao[]> => {
        all ??= (async () => {
            const out: Dao[] = []
            let key: string | undefined
            for (let i = 0; i < MAX_PAGES; i++) {
                const page = await directory.getDaos({ limit: PAGE, key })
                out.push(...page.items)
                if (!page.nextKey) break
                key = page.nextKey
            }
            return out
        })().catch((e) => { all = undefined; throw e })
        return all
    }
    const fromScan = async (q: string): Promise<FoundDao[] | undefined> => {
        if (!scan) return undefined
        try {
            if (await scan.filtersSupported() !== 'yes') return undefined
            return (await scan.byName(q, LIMIT)).map(found)
        } catch {
            return undefined
        }
    }
    return {
        async search(term) {
            const q = term.trim()
            if (q.length < 2) return { state: 'ok', items: [] }
            const hits = await fromScan(q)
            if (hits) return { state: 'ok', items: hits }
            try {
                const needle = q.toLowerCase()
                return { state: 'ok', items: (await load()).filter(d => d.name.toLowerCase().includes(needle)).slice(0, LIMIT).map(found) }
            } catch {
                return { state: 'unavailable' }
            }
        },
        async byAddress(address) {
            try {
                const dao = await directory.getDaoByAddress(address.trim())
                return dao ? found(dao) : null
            } catch {
                return null
            }
        },
    }
}
