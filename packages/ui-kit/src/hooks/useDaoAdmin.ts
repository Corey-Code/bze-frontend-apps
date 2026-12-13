'use client'

import {useEffect, useState} from "react";
import type {Dao} from "../types/dao";
import {
    daoOfAdminLookup,
    defaultDaoAdminLookupServices,
    lookupDaoAdmin,
    type DaoAdminLookup,
    type DaoAdminLookupServices,
} from "../utils/dao/admin-lookup";

export interface UseDaoAdminsResult {
    /** One answer per address; an address missing here is still loading. */
    lookups: Record<string, DaoAdminLookup>;
    isLoading: boolean;
}

/**
 * DAO-admin lookups for a set of addresses. Cached for five minutes. A 501 node or a failed lookup
 * never throws, it reads as `unsupported` / `failed`.
 */
export function useDaoAdmins(addresses: ReadonlyArray<string | undefined>, services: DaoAdminLookupServices = defaultDaoAdminLookupServices): UseDaoAdminsResult {
    const key = [...new Set(addresses.filter((a): a is string => !!a))].sort().join(',')
    const [state, setState] = useState<{ key: string; lookups: Record<string, DaoAdminLookup> } | undefined>(undefined)

    useEffect(() => {
        if (!key) return
        let cancelled = false
        const list = key.split(',')
        Promise.all(list.map(async (a) => [a, await lookupDaoAdmin(a, services)] as const)).then((entries) => {
            if (!cancelled) setState({key, lookups: Object.fromEntries(entries)})
        })
        return () => { cancelled = true }
    }, [key, services])

    const ready = state?.key === key
    return {lookups: ready ? state.lookups : ({} as Record<string, DaoAdminLookup>), isLoading: key !== '' && !ready}
}

export interface UseDaoAdminResult {
    /** undefined while loading and without an address. */
    lookup: DaoAdminLookup | undefined;
    /** The DAO, when the address is a DAO's account. */
    dao: Dao | undefined;
    isLoading: boolean;
}

/** The DAO behind one address, when the address is a DAO's account. */
export function useDaoAdmin(address: string | undefined, services: DaoAdminLookupServices = defaultDaoAdminLookupServices): UseDaoAdminResult {
    const {lookups, isLoading} = useDaoAdmins([address], services)
    const lookup = address ? lookups[address] : undefined
    return {lookup, dao: daoOfAdminLookup(lookup), isLoading}
}
