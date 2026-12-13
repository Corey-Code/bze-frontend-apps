'use client';

import {useCallback} from "react";
import {useQueryClient} from "@tanstack/react-query";

import {useLiveUpdater, type TokenTxFeed} from "@/hooks/token-site/useTokenLiveUpdates";
import {createActivityUpdater} from "@/lib/token-site/live-updates";

import {scanKeys} from "./queries";
import {useScanClient} from "./scan-client";

/**
 * Refetches the token's Scan reads (`scanKeys.token(denom)`: transfers, activity, stats…) and
 * the stake exits after transactions touching `denom`: a few seconds after the burst (Scan
 * indexes a block a few seconds after it), once more when Scan hadn't reached the block yet.
 * Scan's newest indexed block is its newest transaction's (`/txs`, newest first).
 */
export function useLiveTokenActivity(denom: string, feed?: TokenTxFeed): void {
    const client = useScanClient();
    const queryClient = useQueryClient();

    const create = useCallback(() => createActivityUpdater({
        refetch: async () => {
            await Promise.all([
                queryClient.invalidateQueries({queryKey: scanKeys.token(denom)}),
                queryClient.invalidateQueries({queryKey: scanKeys.stakeExits()}),
            ]);
        },
        scanHeight: async () => (await client.txs({limit: 1})).items[0]?.height,
    }), [client, queryClient, denom]);

    useLiveUpdater(denom, create, feed);
}
