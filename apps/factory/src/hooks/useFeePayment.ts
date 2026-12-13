'use client'

import {
    FeeCoin,
    TxSpec,
    canAffordTx,
    prettyAmount,
    toBigNumber,
    uAmountToBigNumberAmount,
    useAssets,
    useBalances,
    useFeeEstimate,
    useGasFeeEstimate,
} from '@bze/bze-ui-kit'
import type BigNumber from 'bignumber.js'
import { notEnoughShortText } from '@/lib/format'

/**
 * How the chain will charge a creation fee, mirroring the keeper's charging order: when
 * the transaction fee token differs from the fee's native denom, the chain first tries
 * to capture the equivalent amount in that token (and swaps it) — and silently falls
 * back to charging the native denom when the balance is short. The transaction's gas
 * fee is deducted before any of that, so it is reserved from the relevant balance first.
 *
 * - 'native'       — fee token is the fee denom itself; balance covers fee + gas.
 * - 'alt'          — alternative fee token selected and its balance covers the estimated
 *                    converted amount (pool math, swap fee included) + gas.
 * - 'fallback'     — alternative selected but short; native balance covers the fee, so
 *                    the chain will charge native instead.
 * - 'insufficient' — neither balance covers the fee (or the gas itself cannot be paid).
 */
export type FeePaymentMethod = 'native' | 'alt' | 'fallback' | 'insufficient'

export interface FeePaymentOptions {
    /**
     * The message captures its fee BEFORE it moves `spent` (MsgCreateLiquidityPool: fee, then
     * the starting reserves). The chain then picks the fee token on the balance left after gas
     * alone, so the fee is resolved without `spent`, and the wallet must still hold `spent` +
     * the resolved fee + gas, per denom, or the transfer after the fee fails on chain.
     * Default (spend first): `spent` is reserved before the fee token is picked.
     */
    feeFirst?: boolean;
}

/**
 * Thin factory-flavoured view over ui-kit's shared fee engine (`useFeeEstimate`, pool
 * math) plus the gas estimate of `txKind` (`useGasFeeEstimate`). Pass the kind(s) of the
 * message(s) the form will send so the balance check accounts for the gas fee too, and in
 * `spent` every other coin the transaction takes from the wallet (starting amounts, budgets).
 */
export function useFeePayment(fee?: FeeCoin, txKind?: TxSpec, spent?: FeeCoin[], options: FeePaymentOptions = {}) {
    const { feeFirst = false } = options
    const gasFee = useGasFeeEstimate(txKind)
    const estimate = useFeeEstimate(fee, { gasFee: txKind ? gasFee.estimate : undefined, reserved: feeFirst ? undefined : spent })
    const { getBalanceByDenom } = useBalances()
    const { denomTicker, denomDecimals } = useAssets()

    // Everything the tx takes, per denom: the spend, the gas and the fee the chain will take (the
    // native one until the fee token is settled). Fee first, this decides whether it is payable;
    // otherwise it only says how much is missing when the balance check fails.
    const afford = fee
        ? canAffordTx({
            spend: spent,
            gasFee: { denom: gasFee.denom, amount: gasFee.amount },
            moduleFee: estimate.resolvedFee ?? fee,
            balanceOf: denom => getBalanceByDenom(denom).amount,
        })
        : undefined
    const feeDenom = (estimate.resolvedFee ?? fee)?.denom
    const shortfall = afford?.shortfalls.find(s => s.denom === feeDenom) ?? afford?.shortfalls[0]
    const display = (denom: string, amount: BigNumber) => prettyAmount(uAmountToBigNumberAmount(amount, denomDecimals(denom)))

    const resolved: FeePaymentMethod = estimate.method === 'preferred'
        ? 'alt'
        : (estimate.method ?? 'insufficient')
    const method: FeePaymentMethod = feeFirst && estimate.resolvedFee && afford && !afford.canAfford ? 'insufficient' : resolved

    // Never a blank line: when the fee can't be paid but the summed check names no denom, count the
    // native fee + gas + spend in that denom against its balance, or just say it is not enough.
    let shortMessage = shortfall ? notEnoughShortText(denomTicker(shortfall.denom), display(shortfall.denom, shortfall.missing)) : undefined
    if (!shortMessage && fee && method === 'insufficient') {
        const sameDenom = [...(spent ?? []), { denom: gasFee.denom, amount: gasFee.amount.toFixed(0) }].filter(c => c.denom === fee.denom)
        const missing = sameDenom
            .reduce((sum, c) => sum.plus(toBigNumber(c.amount)), toBigNumber(fee.amount))
            .minus(getBalanceByDenom(fee.denom).amount)
        shortMessage = notEnoughShortText(denomTicker(fee.denom), missing.gt(0) ? display(fee.denom, missing) : undefined)
    }

    return {
        isLoading: estimate.isLoading || gasFee.isLoading,
        isAltSelected: estimate.isPreferredSelected,
        /** Estimated fee in the selected fee token (display units); undefined when the token can't be used. */
        altAmount: estimate.preferredDisplayAmount,
        altBalanceDisplay: estimate.preferredBalanceDisplay,
        nativeAsset: estimate.nativeAsset,
        altAsset: estimate.preferredAsset,
        /** True when the chain will take the fee from the selected (non-native) fee token. */
        paysWithAlt: method === 'alt',
        method,
        /** The fee is payable one way or the other, gas included — safe to submit. */
        canPayFee: Boolean(fee) && method !== 'insufficient',
        /** The gas fee reserved by the check (zero when no `txKind` was given). */
        gasFee,
        /**
         * "Not enough BZE: 6 BZE short.": the denom the wallet is short of once fee, gas and `spent` are summed
         * (the fee's denom first, else a `spent` one, so it can be set while the fee itself is payable).
         * Always set when the fee can't be paid; undefined when the wallet holds enough of everything.
         */
        shortMessage,
        /** The raw shared-engine result, for callers that need more detail. */
        estimate,
    }
}
