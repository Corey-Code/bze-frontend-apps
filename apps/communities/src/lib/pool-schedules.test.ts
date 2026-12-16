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

    it("two callers asking before the first read answered share one read per pool", async () => {
        const release = new Map<string, (s: DenomRewardSchedule[]) => void>();
        const fetchSchedules = vi.fn((denom: string) => new Promise<DenomRewardSchedule[]>((resolve) => release.set(denom, resolve)));
        const cache = createPoolSchedulesCache(fetchSchedules, 1000, () => 0);

        const first = cache.get([AAA, BBB]);
        const second = cache.get([BBB, AAA]);
        expect(fetchSchedules).toHaveBeenCalledTimes(2);
        release.get(AAA)!([schedule(AAA)]);
        release.get(BBB)!([schedule(BBB)]);

        expect((await first).get(BBB)).toEqual([schedule(BBB)]);
        expect((await second).get(AAA)).toEqual([schedule(AAA)]);
        expect(fetchSchedules).toHaveBeenCalledTimes(2);
    });

    it("a shared read that fails answers undefined to every caller and is read again next time", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        let fail: (e: Error) => void = () => {};
        const fetchSchedules = vi.fn()
            .mockImplementationOnce(() => new Promise<DenomRewardSchedule[]>((_, reject) => { fail = reject; }))
            .mockResolvedValueOnce([schedule(AAA)]);
        const cache = createPoolSchedulesCache(fetchSchedules, 1000, () => 0);

        const first = cache.get([AAA]);
        const second = cache.get([AAA]);
        fail(new Error("node down"));
        expect((await first).get(AAA)).toBeUndefined();
        expect((await second).get(AAA)).toBeUndefined();
        expect(fetchSchedules).toHaveBeenCalledTimes(1);

        expect((await cache.get([AAA])).get(AAA)).toEqual([schedule(AAA)]);
        expect(fetchSchedules).toHaveBeenCalledTimes(2);
    });

    it("a read that throws at once is not kept either", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const fetchSchedules = vi.fn<(denom: string) => Promise<DenomRewardSchedule[]>>()
            .mockImplementationOnce(() => { throw new Error("no client"); })
            .mockResolvedValueOnce([schedule(AAA)]);
        const cache = createPoolSchedulesCache(fetchSchedules, 1000, () => 0);

        expect((await cache.get([AAA])).get(AAA)).toBeUndefined();
        expect((await cache.get([AAA])).get(AAA)).toEqual([schedule(AAA)]);
        expect(fetchSchedules).toHaveBeenCalledTimes(2);
    });
});
