'use client'

import { useEffect, useRef, useState } from 'react'
import { useDaoAdmin as useSharedDaoAdmin, useDaoAdmins as useSharedDaoAdmins } from '@bze/bze-ui-kit'
import type { Dao, DaoControllerResponse } from '@bze/bze-ui-kit'
import { daoOf, defaultDaoAdminServices, lookupDaoAdmin, type DaoAdminServices } from '@/lib/dao-admin'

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

/** The latest `services`, read by effects that must not run again when a caller passes a new object each render. */
function useLatestServices(services: DaoAdminServices) {
    const ref = useRef(services)
    useEffect(() => {
        ref.current = services
    }, [services])
    return ref
}

/** Who ultimately controls a DAO: the end of its admin chain and, when that is another DAO, that DAO. */
export interface DaoControl {
    controller: DaoControllerResponse;
    /** The controlling DAO when it is not this one and the lookup found it. */
    controllerDao?: Dao;
}

/**
 * Who ultimately controls a DAO. undefined while loading and when the controller query failed (the
 * line is just left out). The controlling DAO's name is looked up before the answer is given, so the
 * line never switches from an address to a name; a failed name lookup leaves `controllerDao` unset.
 */
export function useDaoController(dao: Pick<Dao, 'id' | 'address'> | undefined, services: DaoAdminServices = defaultDaoAdminServices): DaoControl | undefined {
    const id = dao?.id
    const address = dao?.address
    const [state, setState] = useState<{ id: string; control: DaoControl | undefined } | undefined>(undefined)
    const servicesRef = useLatestServices(services)

    useEffect(() => {
        if (!id) return
        let cancelled = false
        const resolve = async (): Promise<DaoControl | undefined> => {
            const services = servicesRef.current
            const controller = await services.controller(id).catch(() => null)
            if (!controller) return undefined
            const otherDao = controller.end_reason === 'SELF_OWNED' && controller.controller !== address
            if (!otherDao) return { controller }
            return { controller, controllerDao: daoOf(await lookupDaoAdmin(controller.controller, services)) }
        }
        resolve().then((control) => { if (!cancelled) setState({ id, control }) })
        return () => { cancelled = true }
    }, [id, address, servicesRef])

    return id && state?.id === id ? state.control : undefined
}

/** Whether the node runs x/dao; undefined until known and when the check failed. */
export function useDaoModuleSupported(services: DaoAdminServices = defaultDaoAdminServices): boolean | undefined {
    const [supported, setSupported] = useState<boolean | undefined>(undefined)
    const servicesRef = useLatestServices(services)
    useEffect(() => {
        let cancelled = false
        servicesRef.current.isSupported().then(
            (v) => { if (!cancelled) setSupported(v) },
            () => { if (!cancelled) setSupported(undefined) },
        )
        return () => { cancelled = true }
    }, [servicesRef])
    return supported
}
