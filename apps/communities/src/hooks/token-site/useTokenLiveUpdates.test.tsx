import React from "react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, renderHook} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import type {TendermintEvent} from "@bze/bze-ui-kit";

import {scanKeys, ScanClientProvider} from "@/hooks/token-activity";
import {useLiveTokenActivity} from "@/hooks/token-activity/useLiveTokenActivity";
import type {ScanClient} from "@/lib/token-activity";

import {type TokenTxFeed, useLiveStaked, useTokenTxFeed} from "./useTokenLiveUpdates";

const TOKEN = "factory/bze1owner/upage";

const event = (type: string, attributes: Record<string, string> = {}): TendermintEvent => ({
    type,
    attributes: Object.entries(attributes).map(([key, value]) => ({key, value, index: true})),
});
const transfer = (amount: string) => event("transfer", {recipient: "bze1to", sender: "bze1from", amount});

const newBlock = (height: number, ...txEvents: TendermintEvent[][]) => ({
    data: {value: {
        block: {header: {height: String(height)}},
        result_finalize_block: {events: [], tx_results: txEvents.map((events) => ({code: 0, events}))},
    }},
});

/** A feed the test pushes blocks into. */
function fakeFeed(programs: { reward_id: string; staking_denom: string }[] = []) {
    const handlers = new Set<(result: unknown) => void>();
    const loadPrograms = vi.fn(async () => programs);
    const feed: TokenTxFeed = {
        subscribe: (handler) => {
            handlers.add(handler);
            return () => { handlers.delete(handler); };
        },
        loadPrograms,
    };
    const push = async (result: unknown) => {
        await act(async () => {
            handlers.forEach((handler) => handler(result));
            // Let a program read (a resolved promise) finish.
            for (let i = 0; i < 5; i++) await Promise.resolve();
        });
    };
    return {feed, push, loadPrograms, handlers};
}

describe("useTokenTxFeed", () => {
    it("reports the blocks with a transaction touching the token, and only those", async () => {
        const {feed, push} = fakeFeed();
        const onTokenTx = vi.fn();
        renderHook(() => useTokenTxFeed(TOKEN, onTokenTx, feed));

        await push(newBlock(10, [transfer("5ubze")]));
        await push(newBlock(11, [transfer(`5${TOKEN}`)]));

        expect(onTokenTx.mock.calls).toEqual([[11]]);
    });

    it("tells a program exit's token from the reward programs, read once per unknown program", async () => {
        const {feed, push, loadPrograms} = fakeFeed([{reward_id: "7", staking_denom: TOKEN}, {reward_id: "8", staking_denom: "ubze"}]);
        const onTokenTx = vi.fn();
        renderHook(() => useTokenTxFeed(TOKEN, onTokenTx, feed));

        const exit = (id: string) => [event("bze.rewards.StakingRewardExitEvent", {reward_id: `"${id}"`})];
        await push(newBlock(20, exit("8")));
        await push(newBlock(21, exit("7")));
        await push(newBlock(22, exit("7")));

        expect(onTokenTx.mock.calls).toEqual([[21], [22]]);
        expect(loadPrograms).toHaveBeenCalledTimes(1);
    });

    it("unsubscribes on unmount", () => {
        const {feed, handlers} = fakeFeed();
        const {unmount} = renderHook(() => useTokenTxFeed(TOKEN, vi.fn(), feed));

        expect(handlers.size).toBe(1);
        unmount();
        expect(handlers.size).toBe(0);
    });
});

describe("token page live updates (Staked + activity)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    /** Both live hooks of a token page, on one fake feed; Scan's newest indexed block is `scanHeight()`. */
    function renderPage(scanHeight: () => number) {
        const {feed, push} = fakeFeed();
        const reloadStaked = vi.fn();
        const queryClient = new QueryClient();
        const invalidate = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue(undefined);
        const scanTxs = vi.fn(async () => ({items: [{height: scanHeight()}], next_cursor: null}));
        const client = {txs: scanTxs} as unknown as ScanClient;
        const wrapper = ({children}: { children: React.ReactNode }) => (
            <QueryClientProvider client={queryClient}>
                <ScanClientProvider client={client}>{children}</ScanClientProvider>
            </QueryClientProvider>
        );
        const view = renderHook(() => {
            useLiveStaked(TOKEN, reloadStaked, feed);
            useLiveTokenActivity(TOKEN, feed);
        }, {wrapper});

        // One activity refetch = the token's Scan reads + the stake exits.
        const refetches = () => invalidate.mock.calls.filter(([filters]) =>
            JSON.stringify(filters?.queryKey) === JSON.stringify(scanKeys.token(TOKEN))).length;
        const exitRefetches = () => invalidate.mock.calls.filter(([filters]) =>
            JSON.stringify(filters?.queryKey) === JSON.stringify(scanKeys.stakeExits())).length;

        return {push, reloadStaked, refetches, exitRefetches, scanTxs, ...view};
    }

    const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

    it("a matching transaction reloads Staked once and refetches the activity after the delay", async () => {
        const page = renderPage(() => 100);

        await page.push(newBlock(100, [transfer(`5${TOKEN}`)]));
        await advance(2_000);
        expect(page.reloadStaked).toHaveBeenCalledTimes(1);
        expect(page.refetches()).toBe(0);

        await advance(1_000);
        expect(page.refetches()).toBe(1);
        expect(page.exitRefetches()).toBe(1);

        await advance(60_000);
        expect(page.reloadStaked).toHaveBeenCalledTimes(1);
        expect(page.refetches()).toBe(1);
    });

    it("duplicate events give one update", async () => {
        const page = renderPage(() => 101);

        await page.push(newBlock(100, [transfer(`5${TOKEN}`)], [transfer(`1${TOKEN}`)]));
        await page.push(newBlock(100, [transfer(`5${TOKEN}`)]));
        await page.push(newBlock(101, [event("bze.rewards.DenomRewardExitEvent", {denom: `"${TOKEN}"`})]));
        await advance(60_000);

        expect(page.reloadStaked).toHaveBeenCalledTimes(1);
        expect(page.refetches()).toBe(1);
        expect(page.scanTxs).toHaveBeenCalledTimes(1);
    });

    it("refetches once more, later, when the transaction isn't in Scan yet", async () => {
        const page = renderPage(() => 99);

        await page.push(newBlock(100, [transfer(`5${TOKEN}`)]));
        await advance(3_000);
        expect(page.refetches()).toBe(0);

        await advance(5_000);
        expect(page.refetches()).toBe(1);
        await advance(60_000);
        expect(page.refetches()).toBe(1);
    });

    it("ignores transactions not touching the token", async () => {
        const page = renderPage(() => 100);

        await page.push(newBlock(100, [transfer("5ubze")], [event("bze.rewards.DenomRewardExitEvent", {denom: "\"ubze\""})]));
        await advance(60_000);

        expect(page.reloadStaked).not.toHaveBeenCalled();
        expect(page.refetches()).toBe(0);
        expect(page.scanTxs).not.toHaveBeenCalled();
    });

    it("drops pending updates when the page closes", async () => {
        const page = renderPage(() => 100);

        await page.push(newBlock(100, [transfer(`5${TOKEN}`)]));
        page.unmount();
        await advance(60_000);

        expect(page.reloadStaked).not.toHaveBeenCalled();
        expect(page.refetches()).toBe(0);
    });
});
