import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import type {TendermintEvent} from "@bze/bze-ui-kit";

import {
    createActivityUpdater,
    createStakedUpdater,
    eventsTouchToken,
    newBlockHeight,
    newBlockTxEvents,
    programExitIds,
} from "./live-updates";

const TOKEN = "factory/bze1owner/upage";
const OTHER = "factory/bze1owner/upage2";

const event = (type: string, attributes: Record<string, string> = {}): TendermintEvent => ({
    type,
    attributes: Object.entries(attributes).map(([key, value]) => ({key, value, index: true})),
});

const transfer = (amount: string) => event("transfer", {recipient: "bze1to", sender: "bze1from", amount});

const newBlock = (height: number, blockEvents: TendermintEvent[], txEvents: TendermintEvent[][]) => ({
    data: {value: {
        block: {header: {height: String(height)}},
        result_finalize_block: {events: blockEvents, tx_results: txEvents.map((events) => ({code: 0, events}))},
    }},
});

describe("NewBlock reading", () => {
    it("reads the height and only the transactions' events", () => {
        const result = newBlock(42, [transfer(`5${TOKEN}`)], [[event("message")], [transfer("1ubze")]]);

        expect(newBlockHeight(result)).toBe(42);
        expect(newBlockTxEvents(result).map((e) => e.type)).toEqual(["message", "transfer"]);
    });

    it("reads the pre-0.38 txs_results shape", () => {
        const result = {data: {value: {block: {header: {height: "7"}}, txs_results: [{events: [transfer("1ubze")]}]}}};

        expect(newBlockTxEvents(result)).toHaveLength(1);
    });

    it("has no height or events for anything else", () => {
        expect(newBlockHeight(undefined)).toBeUndefined();
        expect(newBlockHeight({data: {value: {block: {header: {height: "x"}}}}})).toBeUndefined();
        expect(newBlockTxEvents({})).toEqual([]);
    });
});

describe("eventsTouchToken", () => {
    const programs = new Map([["7", TOKEN], ["8", OTHER]]);

    it.each([
        ["a transfer of the token", [transfer(`100${TOKEN}`)], true],
        ["a transfer holding the token among other coins", [transfer(`5ubze,100${TOKEN}`)], true],
        ["a transfer of a token whose denom starts like it", [transfer(`100${OTHER}`)], false],
        ["a transfer of other coins", [transfer("5ubze")], false],
        ["a malformed transfer amount", [transfer("lots")], false],
        ["its holders pool exit (JSON-quoted denom)", [event("bze.rewards.DenomRewardExitEvent", {denom: `"${TOKEN}"`, address: "\"bze1a\""})], true],
        ["its holders pool join (plain denom)", [event("bze.rewards.DenomRewardJoinEvent", {denom: TOKEN})], true],
        ["another token's holders pool exit", [event("bze.rewards.DenomRewardExitEvent", {denom: `"${OTHER}"`})], false],
        ["an exit of a program staking it", [event("bze.rewards.StakingRewardExitEvent", {reward_id: "\"7\""})], true],
        ["an exit of a program staking another token", [event("bze.rewards.StakingRewardExitEvent", {reward_id: "\"8\""})], false],
        ["an exit of an unknown program", [event("bze.rewards.StakingRewardExitEvent", {reward_id: "\"9\""})], false],
        ["unrelated events naming the token", [event("message", {action: TOKEN})], false],
    ])("%s → %s", (_, events, expected) => {
        expect(eventsTouchToken(events, TOKEN, programs)).toBe(expected);
    });

    it("never matches without a denom", () => {
        expect(eventsTouchToken([transfer(`1${TOKEN}`)], "", programs)).toBe(false);
    });

    it("lists the program exits' reward ids", () => {
        expect(programExitIds([
            event("bze.rewards.StakingRewardExitEvent", {reward_id: "\"3\""}),
            transfer("1ubze"),
            event("bze.rewards.StakingRewardExitEvent", {reward_id: "4"}),
        ])).toEqual(["3", "4"]);
    });
});

describe("live updaters", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const timing = {quietMs: 2_000, maxWaitMs: 10_000};

    it("reloads Staked once per burst, at least every maxWait during a long one", () => {
        const reload = vi.fn();
        const updater = createStakedUpdater(reload, timing);

        updater.onTokenTx(10);
        updater.onTokenTx(10);
        vi.advanceTimersByTime(1_999);
        expect(reload).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(reload).toHaveBeenCalledTimes(1);

        // A transaction every second for 20 s.
        for (let i = 0; i < 20; i++) {
            updater.onTokenTx(20 + i);
            vi.advanceTimersByTime(1_000);
        }
        expect(reload).toHaveBeenCalledTimes(3);
        updater.stop();
    });

    it("drops a pending Staked reload when stopped", () => {
        const reload = vi.fn();
        const updater = createStakedUpdater(reload, timing);

        updater.onTokenTx(10);
        updater.stop();
        vi.advanceTimersByTime(60_000);
        expect(reload).not.toHaveBeenCalled();
    });

    const activityTiming = {quietMs: 3_000, maxWaitMs: 10_000, retryMs: 5_000};

    it("refetches the activity once, after the quiet period, when Scan has the block", async () => {
        const refetch = vi.fn();
        const scanHeight = vi.fn().mockResolvedValue(101);
        const updater = createActivityUpdater({refetch, scanHeight}, activityTiming);

        updater.onTokenTx(100);
        updater.onTokenTx(101);
        await vi.advanceTimersByTimeAsync(2_999);
        expect(refetch).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(refetch).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(refetch).toHaveBeenCalledTimes(1);
        updater.stop();
    });

    it("waits and refetches once more when Scan hasn't reached the newest block yet", async () => {
        const refetch = vi.fn();
        const scanHeight = vi.fn().mockResolvedValue(100);
        const updater = createActivityUpdater({refetch, scanHeight}, activityTiming);

        updater.onTokenTx(101);
        await vi.advanceTimersByTimeAsync(3_000);
        expect(scanHeight).toHaveBeenCalledTimes(1);
        expect(refetch).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(5_000);
        expect(refetch).toHaveBeenCalledTimes(1);
        // Only one retry, whatever Scan says.
        await vi.advanceTimersByTimeAsync(60_000);
        expect(refetch).toHaveBeenCalledTimes(1);
        expect(scanHeight).toHaveBeenCalledTimes(1);
        updater.stop();
    });

    it("retries once when Scan's height can't be read", async () => {
        const refetch = vi.fn();
        const updater = createActivityUpdater({refetch, scanHeight: () => Promise.reject(new Error("down"))}, activityTiming);

        updater.onTokenTx(5);
        await vi.advanceTimersByTimeAsync(8_000);
        expect(refetch).toHaveBeenCalledTimes(1);
        updater.stop();
    });

    it("drops pending activity work when stopped", async () => {
        const refetch = vi.fn();
        const updater = createActivityUpdater({refetch, scanHeight: vi.fn().mockResolvedValue(100)}, activityTiming);

        updater.onTokenTx(101);
        await vi.advanceTimersByTimeAsync(3_000);
        updater.stop();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(refetch).not.toHaveBeenCalled();
    });
});
