import {getDaoByAddress, isDaoModuleSupported} from "../../query/dao";
import {getChainId} from "../../constants/chain";
import {getFromLocalStorage, setInLocalStorage} from "../../storage/storage";
import type {Dao} from "../../types/dao";

// x/dao (chain v8.3.0): a token's admin can be a DAO's account. One lookup, shared by every app
// that names such an admin (the Factory's token pages, the DEX asset details).

/** What the lookup needs from the chain; the defaults are the x/dao queries. Injected so tests swap them. */
export interface DaoAdminLookupServices {
    isSupported: () => Promise<boolean>;
    byAddress: (address: string) => Promise<Dao | null>;
}

export const defaultDaoAdminLookupServices: DaoAdminLookupServices = {
    isSupported: isDaoModuleSupported,
    byAddress: getDaoByAddress,
}

/**
 * The answer for one address. `none`: not a DAO's account. `unsupported`: the node does not run x/dao
 * (v8.2.x). `failed`: the lookup broke. The last two read like `none` in the UI: no DAO wording, no error.
 */
export type DaoAdminLookup =
    | { status: 'dao'; dao: Dao }
    | { status: 'none' }
    | { status: 'unsupported' }
    | { status: 'failed' }

/** The lookup's cache lifetime, in seconds (the storage helper's unit). */
export const DAO_ADMIN_CACHE_TTL_SECONDS = 5 * 60

// Per network, so a testnet answer is never read on mainnet.
const cacheKey = (address: string) => `dao-admin-${getChainId()}-${address}`

function readCache(address: string): DaoAdminLookup | undefined {
    try {
        const raw = getFromLocalStorage(cacheKey(address))
        if (!raw) return undefined
        const parsed = JSON.parse(raw) as { dao: Dao | null }
        return parsed.dao ? {status: 'dao', dao: parsed.dao} : undefined
    } catch {
        return undefined
    }
}

/** Looks one address up: is it a DAO's account? Only a DAO answer is cached. */
export async function lookupDaoAdmin(address: string, services: DaoAdminLookupServices = defaultDaoAdminLookupServices): Promise<DaoAdminLookup> {
    const cached = readCache(address)
    if (cached) return cached
    try {
        if (!(await services.isSupported())) return {status: 'unsupported'}
        const dao = await services.byAddress(address)
        // Only a DAO is cached: an address that is no DAO's yet may become one (create a DAO, then hand over).
        if (dao) setInLocalStorage(cacheKey(address), JSON.stringify({dao}), DAO_ADMIN_CACHE_TTL_SECONDS)
        return dao ? {status: 'dao', dao} : {status: 'none'}
    } catch {
        return {status: 'failed'}
    }
}

/** The DAO behind a lookup, when there is one. */
export const daoOfAdminLookup = (lookup: DaoAdminLookup | undefined): Dao | undefined => lookup?.status === 'dao' ? lookup.dao : undefined

/** The DAO's page in the DAO app. */
export function daoPageHref(baseUrl: string, daoId: string): string {
    return `${baseUrl.replace(/\/+$/, '')}/dao/${encodeURIComponent(daoId)}`
}
