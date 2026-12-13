'use client'

import { useEffect, useState } from 'react'
import { useDaoAdmin as useSharedDaoAdmin, useDaoAdmins as useSharedDaoAdmins } from '@bze/bze-ui-kit'
import type { Dao, DaoControllerResponse } from '@bze/bze-ui-kit'
import { defaultDaoAdminServices, type DaoAdminServices } from '@/lib/dao-admin'

/**
 * DAO-admin lookups for a set of addresses: the token page asks for one, "Created by you" for the admins
 * of the wallet's own tokens. The lookup is ui-kit's, shared with the DEX; only the default queries are the Factory's.
 */
export function useDaoAdmins(addresses: ReadonlyArray<string | undefined>, services: DaoAdminServices = defaultDaoAdminServices) {
    return useSharedDaoAdmins(addresses, services)
}

/** The DAO behind one address, when the address is a DAO's account. */
export function useDaoAdmin(address: string | undefined, services: DaoAdminServices = defaultDaoAdminServices) {
    return useSharedDaoAdmin(address, services)
}

/** Who ultimately controls a DAO. undefined while loading and when the lookup failed (the line is just left out). */
export function useDaoController(dao: Pick<Dao, 'id'> | undefined, services: DaoAdminServices = defaultDaoAdminServices): DaoControllerResponse | undefined {
    const id = dao?.id
    const [state, setState] = useState<{ id: string; controller: DaoControllerResponse | undefined } | undefined>(undefined)

    useEffect(() => {
        if (!id) return
        let cancelled = false
        services.controller(id).then(
            (controller) => { if (!cancelled) setState({ id, controller: controller ?? undefined }) },
            () => { if (!cancelled) setState({ id, controller: undefined }) },
        )
        return () => { cancelled = true }
    }, [id, services])

    return id && state?.id === id ? state.controller : undefined
}

/** Whether the node runs x/dao; undefined until known and when the check failed. */
export function useDaoModuleSupported(services: DaoAdminServices = defaultDaoAdminServices): boolean | undefined {
    const [supported, setSupported] = useState<boolean | undefined>(undefined)
    useEffect(() => {
        let cancelled = false
        services.isSupported().then(
            (v) => { if (!cancelled) setSupported(v) },
            () => { if (!cancelled) setSupported(undefined) },
        )
        return () => { cancelled = true }
    }, [services])
    return supported
}
