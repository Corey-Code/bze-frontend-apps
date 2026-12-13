'use client';

import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {getAddressStakingRewards, getStakingRewards, useTokenDenomReward} from "@bze/bze-ui-kit";

import {type ExitUnlock, exitUnlock, type StakeExit} from "@/lib/token-activity";

/** A holders pool exit's unlock: the pool's lock from the chain, the amount from the exit event. */
export function usePoolExitUnlock(exit: Extract<StakeExit, { kind: "pool" }>, time: string): ExitUnlock | undefined {
    const {item} = useTokenDenomReward(exit.denom);
    const [now] = useState(() => new Date());

    return exitUnlock({exit, time, lockDays: item?.denomReward.lock, now});
}

export interface ProgramExitUnlock {
    unlock?: ExitUnlock;
    /** The program's staking denom; undefined until read (or when the program is gone). */
    stakingDenom?: string;
}

/** A reward program exit's unlock: the program's lock and the signer's pending unlocks in it, from the chain. */
export function useProgramExitUnlock(exit: Extract<StakeExit, { kind: "program" }>, time: string, signer: string): ProgramExitUnlock {
    const [now] = useState(() => new Date());
    const {data} = useQuery({
        queryKey: ["token-site", "program-exit-unlock", exit.rewardId, signer],
        queryFn: async () => {
            const [all, staking] = await Promise.all([getStakingRewards(), getAddressStakingRewards(signer)]);
            const program = all.list.find((item) => item.reward_id === exit.rewardId);
            return {lock: program?.lock, stakingDenom: program?.staking_denom, pending: staking.unlocking.get(exit.rewardId) ?? []};
        },
        enabled: Boolean(signer),
    });

    return {
        unlock: data ? exitUnlock({exit, time, lockDays: data.lock, pending: data.pending, now}) : undefined,
        stakingDenom: data?.stakingDenom,
    };
}
