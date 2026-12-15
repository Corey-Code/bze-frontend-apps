import { useMemo, useEffect, useState, useCallback } from "react";
import { useLiquidityPools } from "./useLiquidityPools";
import { getChainNativeAssetDenom } from "../constants/assets";
import { useAssetsContext } from "./useAssets";
import { toBigNumber } from "../utils/amount";
import { getTradebinParams } from "../query/tradebin_params";

// Fallback if on-chain params can't be fetched
const DEFAULT_MIN_LIQUIDITY_FOR_FEE_TOKEN = 100000000000;

/**
 * The tokens that can pay network fees right now (BZE first) and the rule behind them. It only reads:
 * the user's saved fee token is never rewritten here. While the saved token is not a valid fee token
 * (its BZE pool got too shallow, or it got halted), `useTxFeeDenom` / `useTx` pay in BZE instead, and
 * use the saved token again as soon as it is valid. Only the user changes the saved choice.
 */
export function useFeeTokens() {
    const { pools, isLoading: poolsLoading } = useLiquidityPools();
    const { assetsMap, isLoading: assetsLoading } = useAssetsContext();
    const nativeDenom = getChainNativeAssetDenom();

    const [minLiquidity, setMinLiquidity] = useState<number>(DEFAULT_MIN_LIQUIDITY_FOR_FEE_TOKEN);

    // Fetch on-chain min liquidity param (cached for 5 minutes)
    useEffect(() => {
        getTradebinParams().then(params => {
            if (params?.minNativeLiquidityForModuleSwap) {
                const val = Number(params.minNativeLiquidityForModuleSwap);
                if (!isNaN(val) && val > 0) {
                    setMinLiquidity(val);
                }
            }
        });
    }, []);

    const feeTokens = useMemo(() => {
        if (poolsLoading || assetsLoading) {
            return [];
        }

        const feeTokenDenoms = new Set<string>();

        pools.forEach(pool => {
            if (pool.base === nativeDenom && toBigNumber(pool.reserve_base).gt(minLiquidity)) {
                feeTokenDenoms.add(pool.quote);
            } else if (pool.quote === nativeDenom && toBigNumber(pool.reserve_quote).gt(minLiquidity)) {
                feeTokenDenoms.add(pool.base);
            }
        });

        const tokens = Array.from(feeTokenDenoms)
            .map(denom => assetsMap.get(denom))
            // The chain refuses a halted denom as fee denom (tradebin HaltedDenoms).
            .filter((asset): asset is NonNullable<typeof asset> => asset !== undefined && !asset.halted)
            .sort((a, b) => {
                if (!a || !b) return 0;
                return a.denom.localeCompare(b.denom);
            })

        const bzeAsset = assetsMap.get(nativeDenom);
        if (!bzeAsset) {
            return tokens;
        }

        return [bzeAsset, ...tokens];
    }, [pools, poolsLoading, assetsLoading, nativeDenom, assetsMap, minLiquidity]);

    // Valid fee denoms derived from feeTokens
    const validFeeDenoms = useMemo(() => {
        return new Set(feeTokens.map(t => t.denom));
    }, [feeTokens]);

    const isValidFeeDenom = useCallback((denom: string): boolean => {
        return denom === nativeDenom || validFeeDenoms.has(denom);
    }, [nativeDenom, validFeeDenoms]);

    return {
        feeTokens,
        isLoading: poolsLoading || assetsLoading,
        nativeDenom,
        isValidFeeDenom,
        minLiquidity,
    };
}
