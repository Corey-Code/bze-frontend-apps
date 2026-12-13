import BigNumber from "bignumber.js";
import {LiquidityPoolSDKType} from "@bze/bzejs/bze/tradebin/store";

export interface LiquidityPoolData {
    usdVolume: BigNumber;
    usdValue: BigNumber;
    usdFees: BigNumber;
    isComplete: boolean;
    apr: string;
    poolId: string;
    base: string;
    quote: string;
    baseVolume: BigNumber;
    quoteVolume: BigNumber;
}

export interface UserPoolData {
    userLiquidityUsd: BigNumber;
    userSharesPercentage: number;
}

export interface SwapRouteResult {
    route: string[];
    path: string[];
    pools: LiquidityPoolSDKType[];
    expectedOutput: BigNumber;
    priceImpact: BigNumber;
    /** Pool fees of the whole route, in the output token. */
    totalFees: BigNumber;
    /** The output the route would give with no pool fee, in the output token. Zero or missing: unknown. */
    outputWithoutFees?: BigNumber;
    feesPerHop: BigNumber[];
}
