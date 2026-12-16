import BigNumber from 'bignumber.js';
import type {SwapRouteResult} from '../types/liquidity_pool';
import type {FeeCoin} from '../types/fees';
import {uAmountToBigNumberAmount, prettyAmount} from './amount';
import {networkFeeText} from './network_fee';

/** Max slippage, in percent, every swap form starts with. A setting the user saved wins over it. */
export const DEFAULT_MAX_SLIPPAGE = 1;

/** How the summary names a token: its decimals and ticker, falling back to the denom. */
export interface SwapFeeAssetLookup {
    decimals: (denom: string) => number;
    ticker: (denom: string) => string;
}

/**
 * The route's pool fees in the token the user pays with (micro units), from the router's
 * `totalFees` (output token): `totalFees ÷ outputWithoutFees × amountIn`. A one-pool swap gives
 * exactly that pool's fee. Undefined when the route cannot say (no fee-free output yet).
 * Display only, never part of a transaction.
 */
export function swapFeeInPayToken(route: Pick<SwapRouteResult, 'totalFees' | 'outputWithoutFees'>, amountIn: BigNumber): BigNumber | undefined {
    const without = route.outputWithoutFees;
    if (!without || !without.isFinite() || without.lte(0) || !amountIn.isFinite()) return undefined;

    return route.totalFees.dividedBy(without).multipliedBy(amountIn);
}

export interface SwapFeeLine {
    key: 'swap' | 'taker' | 'network';
    label: string;
    /** "≈ 0.0062 CTR (3 pools)" — the fee in the token it is really paid in. */
    text: string;
}

export interface SwapFeeLinesInput {
    route?: Pick<SwapRouteResult, 'totalFees' | 'outputWithoutFees' | 'feesPerHop'> | null;
    /** Amount sold, micro units of `payDenom`. */
    amountIn?: BigNumber;
    payDenom: string;
    /** The DEX (taker) fee as the chain will take it: `useFeeEstimate().resolvedFee`. */
    takerFee?: FeeCoin;
    /** The transaction (gas) fee from the gas table, in the denom it is paid in, micro units. Shown as a ceiling ("up to"). */
    networkFee?: FeeCoin;
    assets: SwapFeeAssetLookup;
    /** Amount formatter; defaults to the kit's `prettyAmount`. */
    format?: (amount: BigNumber) => string;
}

/**
 * The rows of one swap fee summary, each fee in the token it is really paid in: the pool swap fee
 * (in the token sold), the DEX taker fee (the token the chain takes it in) and the network fee.
 * Rows whose amount is not known yet are left out.
 */
export function buildSwapFeeLines(input: SwapFeeLinesInput): SwapFeeLine[] {
    const {route, amountIn, payDenom, takerFee, networkFee, assets, format = (a) => prettyAmount(a)} = input;
    const lines: SwapFeeLine[] = [];
    const coinText = (coin: FeeCoin) => `≈ ${format(uAmountToBigNumberAmount(coin.amount, assets.decimals(coin.denom)))} ${assets.ticker(coin.denom)}`;

    const swapFee = route && amountIn ? swapFeeInPayToken(route, amountIn) : undefined;
    if (route && swapFee) {
        const pools = route.feesPerHop.length;
        const text = `≈ ${format(uAmountToBigNumberAmount(swapFee, assets.decimals(payDenom)))} ${assets.ticker(payDenom)}`;
        lines.push({key: 'swap', label: 'Swap Fee', text: pools > 1 ? `${text} (${pools} pools)` : text});
    }
    if (takerFee) lines.push({key: 'taker', label: 'DEX fee', text: coinText(takerFee)});
    if (networkFee) {
        // From the gas table: a ceiling, never a simulated fee.
        const amount = format(uAmountToBigNumberAmount(networkFee.amount, assets.decimals(networkFee.denom)));
        lines.push({key: 'network', label: 'Network fee', text: networkFeeText({amount, ticker: assets.ticker(networkFee.denom)})});
    }

    return lines;
}
