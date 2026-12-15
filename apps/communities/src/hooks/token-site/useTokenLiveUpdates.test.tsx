import React from "react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {act, renderHook} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

import {scanKeys, ScanClientProvider} from "@/hooks/token-activity";
import {useLiveTokenActivity} from "@/hooks/token-activity/useLiveTokenActivity";
import type {ScanClient} from "@/lib/token-activity";
import {chainEvent, fakeTokenTxFeed, newBlock, transferEvent} from "@/test-support/token-tx-feed";

import {TokenTxFeedProvider, useLiveStaked, useTokenTxFeed} from "./useTokenLiveUpdates";

const TOKEN = "factory/bze1owner/upage";

const event = chainEvent;
const transfer = transferEvent;

/** The shared fake feed, with `wrapper` for renderHook. */
function fakeFeed(programs: { reward_id: string; staking_denom: string }[] = []) {
    const fake = fakeTokenTxFeed(programs);
    return {...fake, wrapper: fake.Provider};
}

describe("useTokenTxFeed", () => {
    afterEach(() => vi.restoreAllMocks());

    it("reports the blocks with a transaction touching the token, and only those", async () => {
        const {push, wrapper} = fakeFeed();
        const onTokenTx = vi.fn();
        renderHook(() => useTokenTxFeed(TOKEN, onTokenTx), {wrapper});

        await push(newBlock(10, [transfer("5ubze")]));
        await push(newBlock(11, [transfer(`5${TOKEN}`)]));

        expect(onTokenTx.mock.calls).toEqual([[11]]);
    });

    it("tells a program exit's token from the reward programs, read once per unknown program", async () => {
        const {push, loadPrograms, wrapper} = fakeFeed([{reward_id: "7", staking_denom: TOKEN}, {reward_id: "8", staking_denom: "ubze"}]);
        const onTokenTx = vi.fn();
        renderHook(() => useTokenTxFeed(TOKEN, onTokenTx), {wrapper});

        const exit = (id: string) => [event("bze.rewards.StakingRewardExitEvent", {reward_id: `"${id}"`})];
        await push(newBlock(20, exit("8")));
        await push(newBlock(21, exit("7")));
        await push(newBlock(22, exit("7")));

        expect(onTokenTx.mock.calls).toEqual([[21], [22]]);
        expect(loadPrograms).toHaveBeenCalledTimes(1);
    });

    it("an exit of a program the list did not hold is asked about again on the next such block (the read may have failed empty)", async () => {
        const {push, loadPrograms, wrapper} = fakeFeed([]);
        const onTokenTx = vi.fn();
        renderHook(() => useTokenTxFeed(TOKEN, onTokenTx), {wrapper});

        const exit = [event("bze.rewards.StakingRewardExitEvent", {reward_id: "\"7\""})];
        await push(newBlock(30, exit));
        loadPrograms.mockResolvedValue([{reward_id: "7", staking_denom: TOKEN}]);
        await push(newBlock(31, exit));

        expect(loadPrograms).toHaveBeenCalledTimes(2);
        expect(onTokenTx.mock.calls).toEqual([[31]]);
    });

    it("a failed read of the programs is tried again on the next such block", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const {push, loadPrograms, wrapper} = fakeFeed([{reward_id: "7", staking_denom: TOKEN}]);
        loadPrograms.mockRejectedValueOnce(new Error("node down"));
        const onTokenTx = vi.fn();
        renderHook(() => useTokenTxFeed(TOKEN, onTokenTx), {wrapper});

        const exit = [event("bze.rewards.StakingRewardExitEvent", {reward_id: "\"7\""})];
        await push(newBlock(40, exit));
        await push(newBlock(41, exit));

        expect(loadPrograms).toHaveBeenCalledTimes(2);
        expect(onTokenTx.mock.calls).toEqual([[41]]);
    });

    it("hooks hearing the same block share one read of the programs", async () => {
        const {push, loadPrograms, wrapper} = fakeFeed([{reward_id: "7", staking_denom: TOKEN}]);
        const first = vi.fn();
        const second = vi.fn();
        renderHook(() => {
            useTokenTxFeed(TOKEN, first);
            useTokenTxFeed(TOKEN, second);
        }, {wrapper});

        await push(newBlock(50, [event("bze.rewards.StakingRewardExitEvent", {reward_id: "\"7\""})]));

        expect(loadPrograms).toHaveBeenCalledTimes(1);
        expect(first.mock.calls).toEqual([[50]]);
        expect(second.mock.calls).toEqual([[50]]);
    });

    it("unsubscribes on unmount", () => {
        const {handlers, wrapper} = fakeFeed();
        const {unmount} = renderHook(() => useTokenTxFeed(TOKEN, vi.fn()), {wrapper});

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
                <TokenTxFeedProvider feed={feed}>
                    <ScanClientProvider client={client}>{children}</ScanClientProvider>
                </TokenTxFeedProvider>
            </QueryClientProvider>
        );
        const view = renderHook(() => {
            useLiveStaked(TOKEN, reloadStaked);
            useLiveTokenActivity(TOKEN);
        }, {wrapper});

        // One activity refetch = the token's Scan reads + the stake exits.
        const refetchesOf = (denom: string) => invalidate.mock.calls.filter(([filters]) =>
            JSON.stringify(filters?.queryKey) === JSON.stringify(scanKeys.token(denom))).length;
        const refetches = () => refetchesOf(TOKEN);
        const exitRefetches = () => invalidate.mock.calls.filter(([filters]) =>
            JSON.stringify(filters?.queryKey) === JSON.stringify(scanKeys.stakeExits())).length;

        return {push, reloadStaked, refetches, refetchesOf, exitRefetches, scanTxs, wrapper, ...view};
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

    it("two activity lists of one token share one updater: one Scan check and one refetch per burst, at the same delays", async () => {
        const page = renderPage(() => 99);
        // a page can mount the activity twice (the snippet and the list)
        renderHook(() => useLiveTokenActivity(TOKEN), {wrapper: page.wrapper});

        await page.push(newBlock(100, [transfer(`5${TOKEN}`)]));
        await advance(2_999);
        expect(page.scanTxs).not.toHaveBeenCalled();
        await advance(1);
        expect(page.scanTxs).toHaveBeenCalledTimes(1);
        expect(page.refetches()).toBe(0);

        // Scan was behind: the one later refetch
        await advance(5_000);
        expect(page.refetches()).toBe(1);
        expect(page.exitRefetches()).toBe(1);
        await advance(60_000);
        expect(page.refetches()).toBe(1);
        expect(page.scanTxs).toHaveBeenCalledTimes(1);
    });

    it("a list that closes leaves the other one's pending update alone; the last one closing drops it", async () => {
        const page = renderPage(() => 100);
        const other = renderHook(() => useLiveTokenActivity(TOKEN), {wrapper: page.wrapper});

        await page.push(newBlock(100, [transfer(`5${TOKEN}`)]));
        other.unmount();
        await advance(3_000);
        expect(page.refetches()).toBe(1);
        expect(page.scanTxs).toHaveBeenCalledTimes(1);

        // the other way round: the page's own hook closes first, the second list still gets its update
        const again = renderHook(() => useLiveTokenActivity(TOKEN), {wrapper: page.wrapper});
        await page.push(newBlock(100, [transfer(`5${TOKEN}`)]));
        page.unmount();
        await advance(3_000);
        expect(page.refetches()).toBe(2);

        // and once the last one closes, a pending update is dropped
        await page.push(newBlock(100, [transfer(`5${TOKEN}`)]));
        again.unmount();
        await advance(60_000);
        expect(page.refetches()).toBe(2);
    });

    it("a token's updater is its own: another token on the same page refetches separately", async () => {
        const OTHER = "factory/bze1owner/uother";
        const page = renderPage(() => 100);
        renderHook(() => useLiveTokenActivity(OTHER), {wrapper: page.wrapper});

        await page.push(newBlock(100, [transfer(`5${OTHER}`)]));
        await advance(60_000);
        expect(page.refetches()).toBe(0);
        expect(page.refetchesOf(OTHER)).toBe(1);
        expect(page.scanTxs).toHaveBeenCalledTimes(1);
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
