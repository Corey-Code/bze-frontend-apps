import {useCallback, useEffect, useRef, useState} from "react";
import {getStakedAmount, StakedAmount, StakedAmountQueries} from "../query/staked_amount";

export interface UseStakedAmountResult {
    /** Undefined while loading or when the read failed. */
    stakedAmount?: StakedAmount;
    isLoading: boolean;
    /** The last read of the DR failed: the amount is unknown, or (after a failed reload) the previous one. */
    hasError: boolean;
    /** Reads the amount again (e.g. after a transaction); the current value stays until it answers. */
    reload: () => Promise<void>;
}

interface StakedAmountState {
    denom: string;
    stakedAmount?: StakedAmount;
    hasError: boolean;
}

/**
 * `getStakedAmount(denom)` as a hook; formatting is left to the app. Only the latest read lands:
 * a late answer for an earlier denom (or an earlier reload) is dropped. `queries` is read when a
 * read starts, so passing a new object on every render does not trigger reads.
 */
export function useStakedAmount(denom: string, queries?: StakedAmountQueries): UseStakedAmountResult {
    const [state, setState] = useState<StakedAmountState | undefined>(undefined);
    const latestRequest = useRef(0);
    const queriesRef = useRef(queries);

    useEffect(() => {
        queriesRef.current = queries;
    }, [queries]);

    const reload = useCallback(async () => {
        if (!denom) return;
        const request = ++latestRequest.current;
        try {
            const stakedAmount = await getStakedAmount(denom, queriesRef.current);
            if (request === latestRequest.current) setState({denom, stakedAmount, hasError: false});
        } catch (e) {
            console.error('failed to load the staked amount of', denom, e);
            // A failed reload keeps the amount already shown (flagged by hasError).
            if (request === latestRequest.current) {
                setState((previous) => ({
                    denom,
                    stakedAmount: previous?.denom === denom ? previous.stakedAmount : undefined,
                    hasError: true,
                }));
            }
        }
    }, [denom]);

    useEffect(() => {
        void reload();
        // Leaving the denom (or unmounting) drops any read still in flight.
        return () => { latestRequest.current++; };
    }, [reload]);

    const current = state?.denom === denom ? state : undefined;

    return {
        stakedAmount: current?.stakedAmount,
        isLoading: denom !== '' && current === undefined,
        hasError: current?.hasError ?? false,
        reload,
    };
}
