import BigNumber from "bignumber.js";
import {getDenomReward} from "./denom_rewards";
import {getStakingRewards} from "./rewards";
import {DenomReward} from "../types/denom_rewards";

/** The fields of a staking reward (SR) the staked amount reads. */
export interface StakingRewardStake {
    staking_denom: string;
    staked_amount?: string;
    payouts: number | bigint | string;
    duration: number | bigint | string;
}

/**
 * How much of a token is staked, in base units: everything locked in its denom reward (DR) plus
 * every staking reward (SR) that stakes it, finished SRs included ("staked" is what is locked,
 * not what is earning). The parts are kept apart for callers that show a breakdown.
 */
export interface StakedAmount {
    total: BigNumber;
    /** The DR's `staked_amount`; 0 without a DR. */
    denomReward: BigNumber;
    /** SRs staking the token that still have payouts left. */
    activeStakingRewards: BigNumber;
    /** SRs staking the token that paid all their days but still hold stakes. */
    finishedStakingRewards: BigNumber;
}

const amountOf = (value: string | undefined): BigNumber => {
    const amount = new BigNumber(value || 0);
    return amount.isFinite() ? amount : new BigNumber(0);
};

/** The staked amount of `denom` from data already loaded: its DR (if any) and the SR list. */
export function sumStakedAmount(
    denom: string,
    denomReward: Pick<DenomReward, 'staked_amount'> | undefined,
    stakingRewards: Iterable<StakingRewardStake>,
): StakedAmount {
    let activeStakingRewards = new BigNumber(0);
    let finishedStakingRewards = new BigNumber(0);
    for (const reward of stakingRewards) {
        if (reward.staking_denom !== denom) continue;
        const staked = amountOf(reward.staked_amount);
        if (Number(reward.payouts) < Number(reward.duration)) {
            activeStakingRewards = activeStakingRewards.plus(staked);
        } else {
            finishedStakingRewards = finishedStakingRewards.plus(staked);
        }
    }
    const fromDenomReward = amountOf(denomReward?.staked_amount);

    return {
        total: fromDenomReward.plus(activeStakingRewards).plus(finishedStakingRewards),
        denomReward: fromDenomReward,
        activeStakingRewards,
        finishedStakingRewards,
    };
}

/** The chain reads `getStakedAmount` needs, injected so it can run against mocks. */
export interface StakedAmountQueries {
    getDenomReward: (denom: string) => Promise<Pick<DenomReward, 'staked_amount'> | undefined>;
    getStakingRewards: () => Promise<{ list?: StakingRewardStake[] }>;
}

const chainQueries: StakedAmountQueries = {
    getDenomReward,
    getStakingRewards: () => getStakingRewards(),
};

/**
 * Reads the staked amount of `denom` from the chain (see `StakedAmount`). A plain async function,
 * so it can be called again after a transaction, outside React. Throws when the DR read fails
 * (never mistaken for "no DR"); a failed SR list read counts as no SRs (ui-kit fails it open).
 */
export async function getStakedAmount(
    denom: string,
    queries: StakedAmountQueries = chainQueries,
): Promise<StakedAmount> {
    const [denomReward, stakingRewards] = await Promise.all([
        queries.getDenomReward(denom),
        queries.getStakingRewards(),
    ]);

    return sumStakedAmount(denom, denomReward, stakingRewards.list ?? []);
}
