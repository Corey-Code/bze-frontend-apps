import {
    getDaoByAddress,
    getDaoController,
    isDaoModuleSupported,
    truncateAddress,
} from '@bze/bze-ui-kit'
import type { Dao, DaoAdminLookupServices, DaoControllerResponse } from '@bze/bze-ui-kit'

// x/dao (chain v8.3.0): a token's admin can be a DAO's account. The lookup itself is ui-kit's (shared
// with the DEX); these helpers word it.

export { lookupDaoAdmin, daoOfAdminLookup as daoOf, daoPageHref, DAO_ADMIN_CACHE_TTL_SECONDS } from '@bze/bze-ui-kit'
export type { DaoAdminLookup } from '@bze/bze-ui-kit'

/** What the admin lookups need from the chain; the defaults are the ui-kit x/dao queries. */
export interface DaoAdminServices extends DaoAdminLookupServices {
    controller: (daoId: string) => Promise<DaoControllerResponse | null>;
}

export const defaultDaoAdminServices: DaoAdminServices = {
    isSupported: isDaoModuleSupported,
    byAddress: getDaoByAddress,
    controller: getDaoController,
}

/** "DAO Honey Guild (#7)". */
export const daoLabel = (dao: Pick<Dao, 'id' | 'name'>) => `DAO ${dao.name} (#${dao.id})`

/** How the DAO decides. `tickerOf` names the staked token of a stake DAO when it is known. */
export function daoTypeLine(dao: Pick<Dao, 'type' | 'electorate'>, tickerOf: (denom: string) => string | undefined = () => undefined): string {
    if (dao.type === 'DAO_TYPE_STATIC_LIST') return 'Voted by its members'
    const ticker = dao.electorate?.dr_denom ? tickerOf(dao.electorate.dr_denom) : undefined
    return ticker ? `Voted by the stakers of ${ticker}` : 'Voted by the stakers of its staking rewards'
}

/** Who ultimately controls the DAO, from its admin chain. */
export function daoControllerLine(controller: DaoControllerResponse): string {
    switch (controller.end_reason) {
        case 'SELF_OWNED':
            return 'Controlled by its voters'
        case 'ACCOUNT':
            return `Controlled by ${truncateAddress(controller.controller)}`
        case 'CYCLE':
            return `Controlled by DAO ${truncateAddress(controller.controller)} (its admins form a loop)`
        case 'DEPTH_CAP':
            return 'Controlled through a chain of more than 16 DAOs'
        default:
            return ''
    }
}

/** The review step's extra line when the new admin is a DAO. */
export const daoHandoverNote = (ticker: string) =>
    `From now on, changes to ${ticker} need this DAO: a proposal its voters pass, or its admin.`

/** The hint under the address field. */
export const daoAddressHint = (ticker: string) => `Hand ${ticker} to a DAO: paste the DAO's address.`
