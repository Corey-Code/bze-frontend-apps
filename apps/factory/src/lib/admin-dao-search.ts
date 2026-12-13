import { getDaos, isDaoModuleSupported, validateBZEBech32Address, type DaoNameSearch } from '@bze/bze-ui-kit'
import { createDaoNameSearch } from './dao-name-search'
import { createBrowserScanDaos } from './scan-daos'
import { daoOf, defaultDaoAdminServices, lookupDaoAdmin } from './dao-admin'

/**
 * The name search behind a token's admin field (token wizard, Transfer admin). The DAO behind an
 * address goes through the shared admin lookup (cached, and never asked on a node without x/dao),
 * and only for a valid address, not for one still being typed; the chain's DAO list is only read
 * on a node that runs x/dao.
 */
export const adminDaoSearch: DaoNameSearch = createDaoNameSearch({
    getDaos: async (page) => {
        if (!(await isDaoModuleSupported())) throw new Error('this node does not run x/dao')
        return getDaos(page)
    },
    getDaoByAddress: async (address) => (validateBZEBech32Address(address).isValid
        ? daoOf(await lookupDaoAdmin(address, defaultDaoAdminServices)) ?? null
        : null),
}, createBrowserScanDaos())
