"use client"

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import BigNumber from 'bignumber.js'
import type { TxSpec } from '@bze/bze-ui-kit'

/** The network fee the Review step simulated, in plain values so publishing it again is a no-op. */
export interface SimulatedReviewFee {
    /** The transaction it belongs to (`JSON.stringify(txKind)`). */
    spec: string;
    denom: string;
    /** Micro units of `denom`. */
    amount: string;
    /** Display units of `denom`. */
    displayAmount: string;
    ticker: string;
}

interface ReviewFeeSlot {
    fee?: SimulatedReviewFee;
    publish: (fee: SimulatedReviewFee | undefined) => void;
}

const ReviewFeeContext = createContext<ReviewFeeSlot>({ publish: () => {} })

const sameFee = (a?: SimulatedReviewFee, b?: SimulatedReviewFee) =>
    a === b || (a !== undefined && b !== undefined
        && a.spec === b.spec && a.denom === b.denom && a.amount === b.amount && a.displayAmount === b.displayAmount && a.ticker === b.ticker)

/**
 * Holds the fee the Review step simulated, so the "You will pay" panel beside it shows that
 * same fee instead of the gas table's ceiling: one network fee per screen. Rendered by GuidedForm.
 */
export function ReviewFeeProvider({ children }: { children: React.ReactNode }) {
    const [fee, setFee] = useState<SimulatedReviewFee>()
    const publish = useCallback((next: SimulatedReviewFee | undefined) => {
        setFee(prev => sameFee(prev, next) ? prev : next)
    }, [])
    const value = useMemo(() => ({ fee, publish }), [fee, publish])
    return <ReviewFeeContext.Provider value={value}>{children}</ReviewFeeContext.Provider>
}

interface ReviewFeeSource {
    denom: string;
    amount: BigNumber;
    displayAmount: BigNumber;
    ticker: string;
    isSimulated: boolean;
}

/**
 * The Review step's side: shares its fee while it is a simulated one, and withdraws it as soon as
 * it is not (the step was left, the messages changed, the simulation failed) or the step unmounts.
 */
export function usePublishReviewFee(txKind: TxSpec | undefined, fee: ReviewFeeSource) {
    const { publish } = useContext(ReviewFeeContext)
    const spec = txKind === undefined ? undefined : JSON.stringify(txKind)
    const shared = spec !== undefined && fee.isSimulated
    const amount = fee.amount.toFixed(0)
    const displayAmount = fee.displayAmount.toFixed()
    const { denom, ticker } = fee

    useEffect(() => {
        publish(shared ? { spec, denom, amount, displayAmount, ticker } : undefined)
    }, [publish, shared, spec, denom, amount, displayAmount, ticker])

    useEffect(() => () => publish(undefined), [publish])
}

export interface ShownNetworkFee {
    denom: string;
    amount: BigNumber;
    displayAmount: BigNumber;
    ticker: string;
    /** The Review step's simulated fee; otherwise the gas table's ceiling. */
    isSimulated: boolean;
}

/**
 * The panel's side: the Review step's simulated fee when it is for the same transaction and
 * token, else the table estimate (a ceiling). Display only; balance checks keep the table.
 */
export function useShownNetworkFee(txKind: TxSpec | undefined, table: { denom: string; amount: BigNumber; displayAmount: BigNumber; ticker: string }): ShownNetworkFee {
    const { fee } = useContext(ReviewFeeContext)
    const spec = txKind === undefined ? undefined : JSON.stringify(txKind)
    if (fee && spec !== undefined && fee.spec === spec && fee.denom === table.denom) {
        return {
            denom: fee.denom,
            amount: new BigNumber(fee.amount),
            displayAmount: new BigNumber(fee.displayAmount),
            ticker: fee.ticker,
            isSimulated: true,
        }
    }
    return { denom: table.denom, amount: table.amount, displayAmount: table.displayAmount, ticker: table.ticker, isSimulated: false }
}
