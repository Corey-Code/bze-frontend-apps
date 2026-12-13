import { getDaos, isDaoModuleSupported, validateBZEBech32Address, type DaoNameSearch } from '@bze/bze-ui-kit'
import { createDaoNameSearch } from './dao-name-search'
import { createBrowserScanDaos } from './scan-daos'
import { daoOf, defaultDaoAdminServices, lookupDaoAdmin } from './dao-admin'

/**
 * The name search behind a token's admin field (token wizard, Transfer admin). On a node without
 * x/dao no DAO can be an admin, so nothing is searched there (BZE Scan included) and no address is
 * looked up. The DAO behind an address goes through the shared admin lookup (cached), and only for
 * a valid address, not for one still being typed.
 */
function createAdminDaoSearch(): DaoNameSearch {
    const inner = createDaoNameSearch({
        getDaos,
        getDaoByAddress: async (address) => (validateBZEBech32Address(address).isValid
            ? daoOf(await lookupDaoAdmin(address, defaultDaoAdminServices)) ?? null
            : null),
    }, createBrowserScanDaos())
    const supported = () => isDaoModuleSupported().catch(() => false)
    return {
        async search(term) {
            return (await supported()) ? inner.search(term) : { state: 'unavailable' }
        },
        async byAddress(address) {
            return (await supported()) ? inner.byAddress(address) : null
        },
    }
}

export const adminDaoSearch: DaoNameSearch = createAdminDaoSearch()
