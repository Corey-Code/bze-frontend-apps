import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import BigNumber from "bignumber.js";

// The hook against mocked chain queries, without a wallet: how it reads the unbonding period.
const q = vi.hoisted(() => ({
    getAnnualProvisions: vi.fn(),
    getDistributionParams: vi.fn(),
    getStakingPool: vi.fn(),
    getStakingParams: vi.fn(),
    getValidators: vi.fn(),
}));
// one object for every render: the hook reloads when the native asset changes
const ASSETS = vi.hoisted(() => ({ nativeAsset: { denom: "ubze", ticker: "BZE", decimals: 6 }, isLoading: false }));

vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        getAnnualProvisions: q.getAnnualProvisions,
        getDistributionParams: q.getDistributionParams,
        getStakingPool: q.getStakingPool,
        getStakingParams: q.getStakingParams,
        getValidators: q.getValidators,
        useAssets: () => ASSETS,
    };
});
vi.mock("@interchain-kit/react", () => ({
    useChain: () => ({ address: undefined }),
}));

import { useNativeStakingData } from "./useNativeStakingData";

beforeEach(() => {
    q.getAnnualProvisions.mockResolvedValue(new BigNumber(1000));
    q.getDistributionParams.mockResolvedValue({ community_tax: "0.02" });
    q.getStakingPool.mockResolvedValue({ bonded_tokens: "500", not_bonded_tokens: "500" });
    q.getValidators.mockResolvedValue([]);
});

async function unlockSecondsFor(unbondingTime: string) {
    q.getStakingParams.mockResolvedValue({ unbonding_time: unbondingTime });
    const { result } = renderHook(() => useNativeStakingData());
    await waitFor(() => expect(result.current.fullData?.stakingData).toBeDefined());
    return result.current.fullData?.stakingData?.unlockSeconds;
}

describe("useNativeStakingData", () => {
    // an hour-long testnet unbonding used to come out as 0 whole days
    it("reads the unbonding period in seconds", async () => {
        expect(await unlockSecondsFor("3600s")).toBe(3600);
    });

    it("leaves the unbonding period out when the chain's value is unreadable", async () => {
        expect(await unlockSecondsFor("soon")).toBeUndefined();
    });

    // it used to be annualProvisions / 365, more than stakers get after the community tax
    it("distributes the annual provisions less the community tax over 365 days", async () => {
        q.getStakingParams.mockResolvedValue({ unbonding_time: "3600s" });
        const { result } = renderHook(() => useNativeStakingData());
        await waitFor(() => expect(result.current.fullData?.stakingData).toBeDefined());

        const daily = result.current.fullData?.stakingData?.averageDailyDistribution;
        expect(daily?.denom).toBe("ubze");
        expect(daily?.amount.toNumber()).toBeCloseTo(980 / 365, 9);
    });
});
