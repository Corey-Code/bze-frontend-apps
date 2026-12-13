import {getChainNativeAssetDenom, getUSDCDenom} from "../constants/assets";
import {createMarketId} from "../utils/market";
import BigNumber from "bignumber.js";
import {useCallback, useMemo} from "react";
import {useAssetsContext} from "./useAssets";
import {toBigNumber, uAmountToBigNumberAmount} from "../utils/amount";

export function useAssetPrice(denom: string) {
    const {usdPricesMap, marketsDataMap, isLoadingPrices} = useAssetsContext()

    const usdDenom = useMemo(() => getUSDCDenom(), []);
    const bzeDenom = useMemo(() => getChainNativeAssetDenom(), [])

    // The 24h change of the token's order-book market (USDC first, then BZE). Without such a
    // market there is no figure: `change` stays 0 for older callers and `hasChange` is false.
    const marketChange = useMemo(() => {
        const marketData = marketsDataMap.get(createMarketId(denom, usdDenom))
        if (marketData) {
            return marketData.change
        }

        const marketData2 = marketsDataMap.get(createMarketId(denom, bzeDenom))
        if (marketData2) {
            return marketData2.change
        }

        return undefined
    }, [marketsDataMap, denom, usdDenom, bzeDenom]);

    const change = marketChange ?? 0
    const hasChange = marketChange !== undefined

    const price = useMemo(() => {
        const zeroBN = toBigNumber(0)
        if (denom === '') return zeroBN;

        if (denom === usdDenom) return toBigNumber(1)

        return usdPricesMap.get(denom) || zeroBN
    }, [usdPricesMap, denom, usdDenom]);

    const totalUsdValue = useCallback((amount: BigNumber): BigNumber => {
        return price.multipliedBy(amount)
    }, [price]);

    const uAmountUsdValue = useCallback((amount: BigNumber, decimals: number): BigNumber => {
        return totalUsdValue(uAmountToBigNumberAmount(amount, decimals))
    }, [totalUsdValue]);

    const isUSDC = useMemo(() => denom === usdDenom, [denom, usdDenom]);
    const hasPrice = useMemo(() => price.gt(0), [price]);

    return {
        price,
        change,
        hasChange,
        totalUsdValue,
        uAmountUsdValue,
        isLoading: isLoadingPrices,
        hasPrice,
        isUSDC,
    }
}
