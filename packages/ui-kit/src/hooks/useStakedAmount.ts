import {useCallback, useEffect, useState} from "react";
import {getStakedAmount, StakedAmount} from "../query/staked_amount";

export interface UseStakedAmountResult {
    /** Undefined while loading or when the read failed. */
    stakedAmount?: StakedAmount;
    isLoading: boolean;
    /** The DR of the token could not be read, so the amount is unknown. */
    hasError: boolean;
    reload: () => Promise<void>;
}

interface StakedAmountState {
    denom: string;
    stakedAmount?: StakedAmount;
    hasError: boolean;
}

/** `getStakedAmount(denom)` as a hook; formatting is left to the app. */
export function useStakedAmount(denom: string): UseStakedAmountResult {
    const [state, setState] = useState<StakedAmountState | undefined>(undefined);

    const reload = useCallback(async () => {
        if (!denom) return;
        try {
            const stakedAmount = await getStakedAmount(denom);
            setState({denom, stakedAmount, hasError: false});
        } catch (e) {
            console.error('failed to load the staked amount of', denom, e);
            setState({denom, hasError: true});
        }
    }, [denom]);

    useEffect(() => {
        void reload();
    }, [reload]);

    const current = state?.denom === denom ? state : undefined;

    return {
        stakedAmount: current?.stakedAmount,
        isLoading: denom !== '' && current === undefined,
        hasError: current?.hasError ?? false,
        reload,
    };
}
