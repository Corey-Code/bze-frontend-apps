'use client';

import type {EncodeObject, StdFee} from '@bze/bzejs/types';
import BigNumber from 'bignumber.js';
import {useEffect, useMemo, useRef, useState} from 'react';
import {getChainNativeAssetDenom} from '../constants/assets';
import {uAmountToBigNumberAmount} from '../utils/amount';
import type {UseGasFeeEstimateResult} from './useGasFeeEstimate';

/** Simulates a message list and returns the fee it would be signed with (`useBZETx().simulateFee`). */
export type SimulateFee = (messages: EncodeObject[], memo: string | undefined) => Promise<StdFee>;

export interface UseReviewGasFeeOptions {
    /**
     * The table estimate of the transaction (`useGasFeeEstimate(spec)`): what is shown until the
     * simulation answers and when it fails. Passed in, so this hook needs no providers of its own.
     */
    estimate: UseGasFeeEstimateResult;
    /** The final messages the wallet will sign. Undefined while the form is incomplete. */
    messages?: EncodeObject[];
    /** `useBZETx().simulateFee`. Without it the table estimate is all there is. */
    simulateFee?: SimulateFee;
    /** Only simulate when true: the Review step is showing and the wallet is connected. Default true. */
    enabled?: boolean;
    memo?: string;
}

export interface UseReviewGasFeeResult extends UseGasFeeEstimateResult {
    /** The amount is the simulated fee (not the table's ceiling). */
    isSimulated: boolean;
    /** A simulation is in flight; the table estimate is shown meanwhile. */
    isSimulating: boolean;
}

/** Stable text of a message list; messages hold bigints and byte arrays that JSON.stringify refuses or flattens. */
export function messagesKey(messages: EncodeObject[]): string {
    return JSON.stringify(messages, (_k, v) => {
        if (typeof v === 'bigint') return `${v}n`;
        if (v instanceof Uint8Array) return `bytes:${Array.from(v).join(',')}`;
        return v;
    });
}

/**
 * The network fee at the Review step: the real fee, simulated once for the final messages.
 *
 * While the user types, the fee comes from the gas table ({@link useGasFeeEstimate}), a ceiling
 * that MAX and the affordability check rely on. At the Review step the messages are final, so
 * this simulates them once (again only when they or the fee token change, or after a failed try when the signing
 * client changes, e.g. it was not ready yet) and returns that fee in the same shape as the table
 * estimate. If the simulation fails, the table estimate stays. Display only: affordability checks
 * keep using the table.
 */
export function useReviewGasFee(options: UseReviewGasFeeOptions): UseReviewGasFeeResult {
    const {estimate: table, messages, simulateFee, enabled = true, memo} = options;
    const key = enabled && messages && messages.length > 0 ? `${table.denom}|${memo ?? ''}|${messagesKey(messages)}` : undefined;

    const [simulated, setSimulated] = useState<{key: string; fee: StdFee}>();
    const simulateRef = useRef(simulateFee);
    simulateRef.current = simulateFee;
    const messagesRef = useRef(messages);
    messagesRef.current = messages;
    const latestKey = useRef<string | undefined>(undefined);
    latestKey.current = key;
    const succeeded = useRef<string | undefined>(undefined);
    const inFlight = useRef<string | undefined>(undefined);

    useEffect(() => {
        const run = simulateRef.current;
        const msgs = messagesRef.current;
        if (!key || !run || !msgs || succeeded.current === key || inFlight.current === key) return;
        inFlight.current = key;
        run(msgs, memo)
            .then(fee => {
                if (!fee.amount?.length) throw new Error('simulation returned no fee');
                succeeded.current = key;
                if (latestKey.current === key) setSimulated({key, fee});
            })
            .catch(() => { /* the table estimate stays */ })
            .finally(() => { if (inFlight.current === key) inFlight.current = undefined; });
        // `simulateFee` is in the deps only so a failed try runs again once the signing client is ready;
        // `succeeded` / `inFlight` keep every other re-run from simulating a second time.
    }, [key, memo, simulateFee]);

    const fee = key && simulated?.key === key ? simulated.fee : undefined;
    const feeCoin = fee?.amount[0];

    return useMemo(() => {
        // The simulation pays in the same token the table assumed; if the chain data moved in between and
        // it is another one, its decimals are unknown here, so the table's number stays.
        if (!fee || !feeCoin || feeCoin.denom !== table.denom || !table.asset) {
            return {...table, isSimulated: false, isSimulating: Boolean(key) && Boolean(simulateFee)};
        }
        const amount = new BigNumber(feeCoin.amount);
        const isNative = feeCoin.denom === getChainNativeAssetDenom();
        const gas = new BigNumber(fee.gas);
        return {
            ...table,
            amount,
            displayAmount: uAmountToBigNumberAmount(amount, table.asset.decimals),
            isNative,
            estimate: {denom: feeCoin.denom, amount, gas, nativeAmount: isNative ? amount : (table.estimate?.nativeAmount ?? amount), isNative},
            isSimulated: true,
            isSimulating: false,
        };
    }, [fee, feeCoin, table, key, simulateFee]);
}
