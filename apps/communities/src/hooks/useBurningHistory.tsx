import {useEffect, useMemo, useState} from 'react';

import {
    getBlockTimeByHeight,
    useAssetsValue,
    uAmountToBigNumberAmount,
    formatDate,
    BurnHistoryItem,
    useAssets,
    parseCoins,
} from '@bze/bze-ui-kit';
import BigNumber from 'bignumber.js';

import {useCommunitiesContext} from './useCommunitiesContext';

type BurnedCoins = ReturnType<typeof useCommunitiesContext>['burnHistory'];

/** One burned coin of the token, base units, with its block's time when it could be read. */
interface LoadedBurn {
    denom: string;
    baseAmount: string;
    blockHeight: string;
    timestamp: string;
    date?: Date;
}

/**
 * Loads in flight or done, per burner history list and token. Every caller on a page gets the same
 * list from the context, so the key numbers and the Burn section share one load and one block time
 * lookup per burn. A new list (after a burn) is a new key; already read block times come from the
 * ui-kit cache.
 */
const loads = new WeakMap<BurnedCoins, Map<string, Promise<LoadedBurn[]>>>();

/** Keeps only the token's coins first, then looks up one block time per height. */
async function loadBurns(history: BurnedCoins, filterDenom: string | undefined): Promise<LoadedBurn[]> {
    const times = new Map<string, Promise<Date | undefined>>();
    const blockTime = (height: string) => {
        let time = times.get(height);
        if (!time) {
            time = getBlockTimeByHeight(BigNumber(height));
            times.set(height, time);
        }
        return time;
    };

    const perBurn = await Promise.all(history.map(async (burnedCoin) => {
        // A single burn entry can contain multiple coins ("1000ubze,2000ibc/hash").
        const coins = parseCoins(burnedCoin.burned)
            .filter((coin) => coin.amount !== "0" && (!filterDenom || coin.denom === filterDenom));
        if (coins.length === 0) {
            return [];
        }

        const date = await blockTime(burnedCoin.height);
        const timestamp = date ? formatDate(new Date(date)) : 'unknown';

        return coins.map((coin) => ({
            denom: coin.denom,
            baseAmount: coin.amount,
            blockHeight: burnedCoin.height,
            timestamp,
            date,
        }));
    }));

    // Newest first, by block height.
    return perBurn.flat().sort((a, b) => BigNumber(b.blockHeight).comparedTo(BigNumber(a.blockHeight)) ?? 0);
}

function sharedLoad(history: BurnedCoins, filterDenom: string | undefined): Promise<LoadedBurn[]> {
    const byDenom = loads.get(history) ?? new Map<string, Promise<LoadedBurn[]>>();
    loads.set(history, byDenom);

    const key = filterDenom ?? '';
    const existing = byDenom.get(key);
    if (existing) return existing;

    const load = loadBurns(history, filterDenom);
    byDenom.set(key, load);
    // A burn without a time is read again by the next page that mounts (the ui-kit lookup knows
    // which heights are really missing and which only failed this time).
    load.then(
        (burns) => { if (burns.some((burn) => !burn.date)) byDenom.delete(key); },
        () => byDenom.delete(key),
    );

    return load;
}

/**
 * Processed burn history for a token, sourced from the burner module's full burn
 * history (there is no per-denom endpoint on chain — Business Logic §6). Pass a
 * denom to keep only that token's burns; each item carries amount, USD value at
 * display time, block height and timestamp. Block times are looked up only for the
 * kept burns, once per page however many components ask; prices never trigger a new
 * lookup (USD is computed on render).
 */
export function useBurningHistory(filterDenom?: string) {
    const {denomDecimals, isLoading: isLoadingAssets} = useAssets();
    const {totalUsdValue} = useAssetsValue();
    const {burnHistory: burnHistoryContext, isLoading: isLoadingContext} = useCommunitiesContext();
    const [loaded, setLoaded] = useState<{ denom?: string; burns: LoadedBurn[] }>();

    useEffect(() => {
        if (isLoadingContext) {
            return;
        }

        let cancelled = false;
        sharedLoad(burnHistoryContext, filterDenom)
            .then((burns) => {
                if (!cancelled) setLoaded({denom: filterDenom, burns});
            })
            .catch((e) => console.error('failed to load the burn history', e));

        return () => { cancelled = true; };
    }, [isLoadingContext, burnHistoryContext, filterDenom]);

    const current = loaded?.denom === filterDenom ? loaded : undefined;

    const burnHistory = useMemo<BurnHistoryItem[]>(() => (current?.burns ?? []).map((burn) => {
        const amount = uAmountToBigNumberAmount(burn.baseAmount, denomDecimals(burn.denom));

        return {
            denom: burn.denom,
            amount,
            usdValue: totalUsdValue([{denom: burn.denom, amount}]),
            blockHeight: burn.blockHeight,
            timestamp: burn.timestamp,
            date: burn.date,
        };
    }), [current, denomDecimals, totalUsdValue]);

    return {
        burnHistory,
        isLoading: !current || isLoadingAssets,
    };
}
