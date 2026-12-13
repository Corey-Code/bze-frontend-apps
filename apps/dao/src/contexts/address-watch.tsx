'use client';

import {createContext, useContext, useEffect, useRef, useState, type ReactNode} from 'react';

/**
 * Accounts a page wants to hear about while it is open (W10: the DAO page's treasury). The chain
 * listener asks which addresses are watched and tells the watchers when coins moved to or from one.
 */
export interface AddressWatchRegistry {
    /** Starts watching `address`; the returned function stops it. */
    watch(address: string, onMove: () => void): () => void;
    /** The addresses watched right now. */
    addresses(): string[];
    /** Coins moved to or from `address`. */
    notify(address: string): void;
    /** Something may have moved for every watched address (the listener is polling or caught up). */
    notifyAll(): void;
}

export function createAddressWatchRegistry(): AddressWatchRegistry {
    const watchers = new Map<string, Set<() => void>>();
    const call = (address: string) => watchers.get(address)?.forEach((onMove) => onMove());
    return {
        watch(address, onMove) {
            const set = watchers.get(address) ?? new Set<() => void>();
            set.add(onMove);
            watchers.set(address, set);
            return () => {
                set.delete(onMove);
                if (set.size === 0 && watchers.get(address) === set) watchers.delete(address);
            };
        },
        addresses: () => [...watchers.keys()],
        notify: call,
        notifyAll: () => [...watchers.keys()].forEach(call),
    };
}

const AddressWatchContext = createContext<AddressWatchRegistry | null>(null);

/** Holds the app's one registry; `registry` is injected by tests. */
export const AddressWatchProvider = ({registry, children}: {registry?: AddressWatchRegistry; children: ReactNode}) => {
    const [own] = useState(createAddressWatchRegistry);
    return <AddressWatchContext.Provider value={registry ?? own}>{children}</AddressWatchContext.Provider>;
};

/** The registry, for the chain listener; null outside the provider. */
export const useAddressWatchRegistry = (): AddressWatchRegistry | null => useContext(AddressWatchContext);

/**
 * Calls `onMove` whenever coins move to or from `address`, while the calling component is mounted.
 * Does nothing outside the provider or without an address.
 */
export function useWatchAddress(address: string | null | undefined, onMove: () => void): void {
    const registry = useContext(AddressWatchContext);
    const onMoveRef = useRef(onMove);
    useEffect(() => {
        onMoveRef.current = onMove;
    }, [onMove]);
    useEffect(() => {
        if (!registry || !address) return;
        return registry.watch(address, () => onMoveRef.current());
    }, [registry, address]);
}
