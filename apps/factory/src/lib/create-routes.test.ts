import { describe, it, expect } from "vitest";
import { simpleRewardHref } from "./create-routes";

describe("simpleRewardHref", () => {
    it("is the bare form without a query", () => {
        expect(simpleRewardHref()).toBe("/reward/new");
    });

    it("prefills the staked token and the reward token", () => {
        expect(simpleRewardHref({ staking: "ulp/abc", prize: "utok" })).toBe("/reward/new?staking=ulp%2Fabc&prize=utok");
    });

    it("prefills the unstaking lock when one is given", () => {
        expect(simpleRewardHref({ staking: "utok", lock: 5 })).toBe("/reward/new?staking=utok&lock=5");
        expect(simpleRewardHref({ staking: "utok", lock: 0 })).toBe("/reward/new?staking=utok&lock=0");
    });

    it("leaves the lock out when none is given", () => {
        expect(simpleRewardHref({ staking: "utok" })).not.toContain("lock=");
    });
});
