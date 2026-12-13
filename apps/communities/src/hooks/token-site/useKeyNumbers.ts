'use client';

import {useMemo} from "react";
import BigNumber from "bignumber.js";
import {
    uAmountToBigNumberAmount,
    useAsset,
    useAssetLiquidityPools,
    useAssetPrice,
    useStakedAmount,
} from "@bze/bze-ui-kit";

import {useBurningHistory} from "@/hooks/useBurningHistory";
import {useLiveStaked} from "@/hooks/token-site/useTokenLiveUpdates";

/** The token page's key numbers in display units (USD for cap and volume); absent = hidden. */
export interface KeyNumbers {
    marketCap?: BigNumber;
    supply?: BigNumber;
    staked?: BigNumber;
    burned?: BigNumber;
    volume24h?: BigNumber;
}

/** Business Logic R3: market cap, supply, staked, burned and 24h volume, each when computable. */
export function useKeyNumbers(denom: string): KeyNumbers {
    const {asset} = useAsset(denom);
    const {price, hasPrice} = useAssetPrice(denom);
    const {assetPools, assetPoolsData} = useAssetLiquidityPools(denom);
    const {burnHistory, isLoading: burnsLoading} = useBurningHistory(denom);
    // Staked T in base units (ui-kit): holders pool + every program staking T, finished ones
    // included. Hidden while loading or when the holders pool could not be read.
    const {stakedAmount, reload: reloadStaked} = useStakedAmount(denom);
    const stakedBase = stakedAmount?.total;
    // Read again after transactions touching the token (debounced, see useLiveStaked).
    useLiveStaked(denom, reloadStaked);

    return useMemo(() => {
        const numbers: KeyNumbers = {};
        if (!asset) return numbers;

        const supply = uAmountToBigNumberAmount(asset.supply.toString(), asset.decimals);
        numbers.supply = supply;
        if (hasPrice) numbers.marketCap = supply.multipliedBy(price);
        if (stakedBase) numbers.staked = uAmountToBigNumberAmount(stakedBase, asset.decimals);
        if (!burnsLoading) {
            numbers.burned = burnHistory.reduce((sum, burn) => sum.plus(burn.amount), new BigNumber(0));
        }
        if (assetPools.length > 0) {
            numbers.volume24h = Array.from(assetPoolsData.values())
                .reduce((sum, pool) => sum.plus(pool.usdVolume), new BigNumber(0));
        }

        return numbers;
    }, [asset, hasPrice, price, stakedBase, burnsLoading, burnHistory, assetPools, assetPoolsData]);
}
