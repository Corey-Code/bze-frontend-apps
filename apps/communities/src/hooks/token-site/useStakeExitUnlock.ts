'use client';

import {useMemo, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import type {StakingRewardSDKType} from "@bze/bzejs/bze/rewards/store";
import {getAddressPendingUnlock, getStakingRewards, parsePendingUnlockIndex, useTokenDenomReward} from "@bze/bze-ui-kit";

import {stakingProgramsKey} from "@/hooks/token-activity";
import {type ExitUnlock, exitUnlock, type StakeExit} from "@/lib/token-activity";

type PoolExit = Extract<StakeExit, { kind: "pool" }>;
type ProgramExit = Extract<StakeExit, { kind: "program" }>;

/** Every reward program by id (chain read), only once `enabled` (a transaction with a program exit). */
export function useExitPrograms(enabled: boolean): ReadonlyMap<string, StakingRewardSDKType> | undefined {
    const {data} = useQuery({
        queryKey: stakingProgramsKey,
        queryFn: async () => (await getStakingRewards()).list,
        enabled,
    });

    return useMemo(() => (data ? new Map(data.map((program) => [program.reward_id, program])) : undefined), [data]);
}

/** A holders pool exit's unlock: the pool's lock from the chain, the amount from the exit event. */
export function usePoolExitUnlock(exit: PoolExit, time: string): ExitUnlock | undefined {
    const {item} = useTokenDenomReward(exit.denom);
    const [now] = useState(() => new Date());

    return exitUnlock({exit, time, lockDays: item?.denomReward.lock, now});
}

/**
 * A reward program exit's unlock: the program's lock, and whether the signer still has a pending
 * unlock in that program (the chain's pending-unlock store, `<epoch>/<rewardId>/<address>`).
 * Undefined until the pending unlocks are read.
 */
export function useProgramExitUnlock(exit: ProgramExit, lockDays: number, time: string, signer: string): ExitUnlock | undefined {
    const [now] = useState(() => new Date());
    const {data: entries} = useQuery({
        queryKey: ["token-site", "pending-unlocks", signer],
        queryFn: () => getAddressPendingUnlock(signer),
        enabled: Boolean(signer),
    });

    if (!entries) return undefined;
    const pending = entries.flatMap((entry) => {
        const parsed = parsePendingUnlockIndex(entry.index);
        return parsed?.kind === "staking-reward" && parsed.rewardId === exit.rewardId ? [{unlockEpoch: parsed.epoch}] : [];
    });

    return exitUnlock({exit, time, lockDays, pending, now});
}
