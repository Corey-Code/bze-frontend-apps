import {describe, it, expect, vi} from "vitest";
import type {DenomRewardSchedule} from "@bze/bze-ui-kit";

import {createPoolSchedulesCache} from "./pool-schedules";

const AAA = "factory/bze1owner/uaaa";
const BBB = "factory/bze1owner/ubbb";

const schedule = (staking_denom: string): DenomRewardSchedule =>
    ({schedule_id: "1", staking_denom, prize_denom: "ubze", daily_amount: "100", duration: 30, payouts: 2});

describe("createPoolSchedulesCache", () => {
    it("reads each pool once and serves it from the cache until the TTL passes", async () => {
        let time = 0;
        const fetchSchedules = vi.fn(async (denom: string) => [schedule(denom)]);
        const cache = createPoolSchedulesCache(fetchSchedules, 1000, () => time);

        const first = await cache.get([AAA, BBB, AAA]);
        expect([...first.keys()]).toEqual([AAA, BBB]);
        expect(first.get(AAA)).toEqual([schedule(AAA)]);
        expect(fetchSchedules).toHaveBeenCalledTimes(2);

        time = 999;
        await cache.get([AAA]);
        expect(fetchSchedules).toHaveBeenCalledTimes(2);

        time = 1000;
        await cache.get([AAA]);
        expect(fetchSchedules).toHaveBeenCalledTimes(3);
    });

    it("maps a pool whose schedules can't be read to undefined and tries again next time", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const fetchSchedules = vi.fn(async (denom: string) => {
            if (denom === BBB) throw new Error("node down");
            return [schedule(denom)];
        });
        const cache = createPoolSchedulesCache(fetchSchedules, 1000, () => 0);

        const result = await cache.get([AAA, BBB]);
        expect(result.get(AAA)).toEqual([schedule(AAA)]);
        expect(result.has(BBB)).toBe(true);
        expect(result.get(BBB)).toBeUndefined();

        await cache.get([BBB]);
        expect(fetchSchedules).toHaveBeenCalledTimes(3);
    });
});
