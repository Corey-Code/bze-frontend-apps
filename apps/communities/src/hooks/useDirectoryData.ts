'use client';

import {useEffect, useState} from "react";
import {
    type DenomBranding,
    type DenomReward,
    type DenomRewardSchedule,
    getAllDenomBranding,
    getAllDenomRewards,
    getDenomRewardSchedules,
    getStakingRewards,
} from "@bze/bze-ui-kit";

import {createBrandKitListCache} from "@/lib/brand-kit";
import type {StakingRewardLike} from "@/lib/directory-facts";
import {createPoolSchedulesCache} from "@/lib/pool-schedules";

const brandKits = createBrandKitListCache(getAllDenomBranding);
const poolSchedules = createPoolSchedulesCache(getDenomRewardSchedules);

export interface DirectoryData {
    /** Brand kit per denom; empty while loading or when the query failed (neutral cards). */
    kits: ReadonlyMap<string, DenomBranding>;
    /** Every holders pool (DR); empty while loading or when the query failed. */
    denomRewards: DenomReward[];
    /** The schedules of each holders pool by staking denom; `undefined` = could not be read. */
    poolSchedules: ReadonlyMap<string, DenomRewardSchedule[] | undefined>;
    /** Every reward program (SR), finished ones included; empty while loading or on failure. */
    stakingRewards: StakingRewardLike[];
    isLoading: boolean;
}

const loadDenomRewards = async (): Promise<DenomReward[]> => {
    try {
        return await getAllDenomRewards();
    } catch (e) {
        console.error("failed to load the denom rewards", e);
        return [];
    }
};

/** The holders pools with their schedules (one read per pool, cached a few minutes). */
const loadPools = async (): Promise<Pick<DirectoryData, "denomRewards" | "poolSchedules">> => {
    const denomRewards = await loadDenomRewards();
    return {denomRewards, poolSchedules: await poolSchedules.get(denomRewards.map((dr) => dr.staking_denom))};
};

/**
 * The chain data the token directory needs on top of the assets context: brand kits (cached for
 * a few minutes), holders pools with their schedules and reward programs. Every source fails
 * open to "none"; a pool whose schedules can't be read is left without them.
 */
export function useDirectoryData(): DirectoryData {
    const [data, setData] = useState<DirectoryData>({
        kits: new Map(),
        denomRewards: [],
        poolSchedules: new Map(),
        stakingRewards: [],
        isLoading: true,
    });

    useEffect(() => {
        let cancelled = false;

        Promise.all([brandKits.get(), loadPools(), getStakingRewards()]).then(([kits, pools, sr]) => {
            if (cancelled) return;
            setData({kits, ...pools, stakingRewards: sr.list ?? [], isLoading: false});
        });

        return () => { cancelled = true; };
    }, []);

    return data;
}
