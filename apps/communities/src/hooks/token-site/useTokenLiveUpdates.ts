'use client';

import {createContext, createElement, type ReactNode, useCallback, useContext, useEffect, useRef} from "react";
import {getChainFeed, getSettings, getStakingRewards} from "@bze/bze-ui-kit";

import {
    createStakedUpdater,
    eventsTouchToken,
    type LiveUpdater,
    NEW_BLOCK_QUERY,
    newBlockHeight,
    newBlockTxEvents,
    programExitIds,
} from "@/lib/token-site/live-updates";

/** Where a token page hears of new blocks, and how it tells which token a reward program stakes. */
export interface TokenTxFeed {
    /** Calls `handler` with every NewBlock notification; returns the unsubscribe. */
    subscribe: (handler: (result: unknown) => void) => () => void;
    /** Every reward program, read only when a block holds an exit of a program not seen yet. */
    loadPrograms: () => Promise<{ reward_id: string; staking_denom: string }[]>;
}

/** The app's shared chain feed (it joins the app listener's NewBlock subscription). */
export const chainTokenTxFeed: TokenTxFeed = {
    subscribe: (handler) => {
        const rpcEndpoint = getSettings().endpoints.rpcEndpoint;
        if (!rpcEndpoint) return () => {};
        return getChainFeed(rpcEndpoint).subscribe(NEW_BLOCK_QUERY, handler);
    },
    loadPrograms: async () => (await getStakingRewards()).list,
};

const TokenTxFeedContext = createContext<TokenTxFeed>(chainTokenTxFeed);

type Program = { reward_id: string; staking_denom: string };

// Every live hook of a page hears the same block, so they share one read of the program list
// while it is under way.
const programReads = new WeakMap<TokenTxFeed, Promise<Program[]>>();

function readPrograms(feed: TokenTxFeed): Promise<Program[]> {
    let read = programReads.get(feed);
    if (!read) {
        const started = feed.loadPrograms();
        const done = () => {
            if (programReads.get(feed) === started) programReads.delete(feed);
        };
        started.then(done, done);
        programReads.set(feed, started);
        read = started;
    }
    return read;
}

/** Swaps the feed the live hooks below listen to (tests); the app uses the chain feed by default. */
export function TokenTxFeedProvider({feed, children}: { feed: TokenTxFeed; children: ReactNode }) {
    return createElement(TokenTxFeedContext.Provider, {value: feed}, children);
}

/**
 * Calls `onTokenTx(height)` for every new block with a transaction touching `denom` (see
 * lib/token-site/live-updates.ts), while mounted. The feed (`TokenTxFeedProvider`) is read when
 * the denom changes.
 */
export function useTokenTxFeed(denom: string, onTokenTx: (height: number) => void): void {
    const feed = useContext(TokenTxFeedContext);
    const onTokenTxRef = useRef(onTokenTx);
    const feedRef = useRef(feed);
    useEffect(() => {
        onTokenTxRef.current = onTokenTx;
        feedRef.current = feed;
    }, [onTokenTx, feed]);

    useEffect(() => {
        if (!denom) return;
        let active = true;
        // Reward id -> staking denom; a program's staking denom never changes.
        const programDenoms = new Map<string, string>();

        const handle = async (result: unknown) => {
            const height = newBlockHeight(result);
            if (height === undefined) return;
            const events = newBlockTxEvents(result);
            if (programExitIds(events).some((id) => !programDenoms.has(id))) {
                try {
                    for (const program of await readPrograms(feedRef.current)) {
                        programDenoms.set(program.reward_id, program.staking_denom);
                    }
                } catch (e) {
                    console.error("failed to load the reward programs", e);
                }
            }
            if (active && eventsTouchToken(events, denom, programDenoms)) onTokenTxRef.current(height);
        };

        const unsubscribe = feedRef.current.subscribe((result) => void handle(result));
        return () => {
            active = false;
            unsubscribe();
        };
    }, [denom]);
}

/** Runs `create`'s updater while `denom` stays, and hands it each transaction touching `denom`. */
export function useLiveUpdater(denom: string, create: () => LiveUpdater): void {
    const createRef = useRef(create);
    useEffect(() => {
        createRef.current = create;
    }, [create]);

    const updater = useRef<LiveUpdater | undefined>(undefined);
    useEffect(() => {
        if (!denom) return;
        const current = createRef.current();
        updater.current = current;
        return () => {
            current.stop();
            if (updater.current === current) updater.current = undefined;
        };
    }, [denom]);

    const onTokenTx = useCallback((height: number) => updater.current?.onTokenTx(height), []);
    useTokenTxFeed(denom, onTokenTx);
}

/** Re-reads Staked (`reload`) after transactions touching `denom`, once per burst (debounced with a cap). */
export function useLiveStaked(denom: string, reload: () => void | Promise<void>): void {
    const reloadRef = useRef(reload);
    useEffect(() => {
        reloadRef.current = reload;
    }, [reload]);

    const create = useCallback(() => createStakedUpdater(() => reloadRef.current()), []);
    useLiveUpdater(denom, create);
}
