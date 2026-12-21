import { describe, it, expect } from "vitest";
import BigNumber from "bignumber.js";

import { MIN_CLAIMABLE_REWARD, isClaimableReward } from "./claimable-rewards";

describe("isClaimableReward", () => {
    it("is 0.0001 BZE", () => {
        expect(MIN_CLAIMABLE_REWARD).toBe(0.0001);
    });

    it("claims only rewards strictly above the threshold", () => {
        expect(isClaimableReward(new BigNumber("0.0002"))).toBe(true);
        expect(isClaimableReward("0.00010001")).toBe(true);
        expect(isClaimableReward(new BigNumber("0.0001"))).toBe(false);
        expect(isClaimableReward("0.00005")).toBe(false);
        expect(isClaimableReward(0)).toBe(false);
    });
});
