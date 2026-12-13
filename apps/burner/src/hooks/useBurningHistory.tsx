import {useEffect, useMemo, useState} from 'react';

import { getBlockTimeByHeight, useAssetsValue, uAmountToBigNumberAmount, formatDate, BurnHistoryItem, useAssets, parseCoins } from '@bze/bze-ui-kit';
import { useBurnerContext } from './useBurnerContext';
import BigNumber from 'bignumber.js';

/** Shown when no block time can be found for a burn (neither the node nor Scan has the block). */
const MISSING_BURN_TIME = '—';

/** One burned coin with its block time, before amounts and prices are applied. */
interface TimedBurn {
    denom: string;
    uAmount: string;
    blockHeight: string;
    timestamp: string;
    date?: Date;
}

export function useBurningHistory(filterDenom?: string) {
    const [timedBurns, setTimedBurns] = useState<TimedBurn[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const { denomDecimals, isLoading: isLoadingAssets } = useAssets();
    const { totalUsdValue } = useAssetsValue();
    const {burnHistory: burnHistoryContext, isLoading: isLoadingContext} = useBurnerContext()

    // Block times are looked up only here, and only for burns that hold a coin this page shows.
    // Prices and decimals stay out of this effect, so their arrival never repeats the lookups.
    useEffect(() => {
        if (isLoadingContext) {
            return;
        }

        let cancelled = false;
        const load = async () => {
            const perBurn = await Promise.all(burnHistoryContext.map(async (burnedCoin) => {
                // A burn can hold several coins ("1000ubze,2000ibc/hash"); keep the non-zero ones this page shows.
                const coins = parseCoins(burnedCoin.burned)
                    .filter(coin => coin.amount !== "0")
                    .filter(coin => !filterDenom || coin.denom === filterDenom);
                if (coins.length === 0) {
                    return [];
                }

                // One lookup per burn, shared by all of its coins.
                const blockTime = await getBlockTimeByHeight(BigNumber(burnedCoin.height));
                const date = blockTime ? new Date(blockTime) : undefined;
                const timestamp = date ? formatDate(date) : MISSING_BURN_TIME;

                return coins.map((coin): TimedBurn => ({
                    denom: coin.denom,
                    uAmount: coin.amount,
                    blockHeight: burnedCoin.height,
                    timestamp,
                    date,
                }));
            }));

            const burns = perBurn.flat();
            // Newest first.
            burns.sort((a, b) => BigNumber(b.blockHeight).comparedTo(BigNumber(a.blockHeight)) ?? 0);

            if (cancelled) return;
            setTimedBurns(burns);
            setIsLoading(false);
        }

        load();

        return () => {
            cancelled = true;
        };
    }, [isLoadingContext, burnHistoryContext, filterDenom]);

    // Amounts and USD values are worked out from the loaded burns, so prices fill in without new lookups.
    const burnHistory = useMemo((): BurnHistoryItem[] => timedBurns.map(({uAmount, ...burn}) => {
        const amount = uAmountToBigNumberAmount(uAmount, denomDecimals(burn.denom));

        return {
            ...burn,
            amount,
            usdValue: totalUsdValue([{ denom: burn.denom, amount }]),
        };
    }), [timedBurns, denomDecimals, totalUsdValue]);

    return {
        burnHistory,
        isLoading: isLoading || isLoadingAssets,
    };
}
