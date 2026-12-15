'use client';

import {useCallback} from "react";
import {type QueryClient, useQueryClient} from "@tanstack/react-query";

import {useLiveUpdater} from "@/hooks/token-site/useTokenLiveUpdates";
import type {ScanClient} from "@/lib/token-activity";
import {createActivityUpdater, type LiveUpdater} from "@/lib/token-site/live-updates";

import {scanKeys} from "./queries";
import {useScanClient} from "./scan-client";

type SharedUpdater = { updater: LiveUpdater; users: number };

// A page can show the token's activity twice (the snippet and the list). Both refetch the same
// queries, so they share one updater per token (for a query client and a Scan client): one check
// of Scan's height and one refetch per burst, not one per mounted list.
const sharedUpdaters = new WeakMap<QueryClient, WeakMap<ScanClient, Map<string, SharedUpdater>>>();

function acquireUpdater(queryClient: QueryClient, client: ScanClient, denom: string, create: () => LiveUpdater): LiveUpdater {
    let byClient = sharedUpdaters.get(queryClient);
    if (!byClient) sharedUpdaters.set(queryClient, byClient = new WeakMap());
    let byDenom = byClient.get(client);
    if (!byDenom) byClient.set(client, byDenom = new Map());
    const updaters = byDenom;

    let shared = updaters.get(denom);
    if (!shared) updaters.set(denom, shared = {updater: create(), users: 0});
    const entry = shared;
    entry.users++;

    let released = false;
    return {
        // Every user hears the same block: the updater takes a height any number of times.
        onTokenTx: (height) => entry.updater.onTokenTx(height),
        // The pending update is dropped only when the last user leaves.
        stop: () => {
            if (released) return;
            released = true;
            if (--entry.users > 0) return;
            entry.updater.stop();
            if (updaters.get(denom) === entry) updaters.delete(denom);
        },
    };
}

/**
 * Refetches the token's Scan reads (`scanKeys.token(denom)`: transfers, activity, stats…) and
 * the stake exits after transactions touching `denom`: a few seconds after the burst (Scan
 * indexes a block a few seconds after it), once more when Scan hadn't reached the block yet.
 * Scan's newest indexed block is its newest transaction's (`/txs`, newest first). Hooks mounted
 * for the same token share one updater.
 */
export function useLiveTokenActivity(denom: string): void {
    const client = useScanClient();
    const queryClient = useQueryClient();

    const create = useCallback(() => acquireUpdater(queryClient, client, denom, () => createActivityUpdater({
        refetch: async () => {
            await Promise.all([
                queryClient.invalidateQueries({queryKey: scanKeys.token(denom)}),
                queryClient.invalidateQueries({queryKey: scanKeys.stakeExits()}),
            ]);
        },
        scanHeight: async () => (await client.txs({limit: 1})).items[0]?.height,
    })), [client, queryClient, denom]);

    useLiveUpdater(denom, create);
}
