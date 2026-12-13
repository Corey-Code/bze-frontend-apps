import React from "react";
import {describe, expect, it, vi} from "vitest";
import {act, renderHook, waitFor} from "@testing-library/react";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";

import {MSG, type ScanClient, ScanError, type ScanPage, type ScanTransfer, type ScanTx, type ScanTxSummary, type TxsParams} from "@/lib/token-activity";
import type {StakingRewardSDKType} from "@bze/bzejs/bze/rewards/store";
import {AssetsContext} from "@bze/bze-ui-kit";

import {fakeTokenTxFeed, newBlock, transferEvent} from "@/test-support/token-tx-feed";

import {ScanClientProvider} from "./scan-client";
import {useTokenActivity} from "./useTokenActivity";

const DENOM = "factory/bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l/noadmin";
const TOKEN = {denom: DENOM, symbol: "NOAD", exponent: 6};
const TRADER = "bze1fkj4ngtlqcxs83q360fl6f8jn8phzh4y6y3y5k";
const DEX = "bze18mhtjwczlzqqgvw84uz8lrdv4hqule3jp8allp";

const hash = (n: number) => n.toString(16).toUpperCase().padStart(64, "0");

const move = (n: number, over: Partial<ScanTransfer> = {}): ScanTransfer => ({
    height: 1000 - n, tx_index: 0, tx_hash: hash(n), time: "2026-11-05T21:09:16Z", seq: 1, msg_index: 0,
    msg_type: MSG.multiSwap, kind: "transfer", sender: TRADER, sender_label: null, recipient: DEX,
    recipient_label: {name: "DEX", kind: "module"}, denom: DENOM, amount: "10000000", symbol: "NOAD", exponent: 6, ...over,
});

const blockRow = (n: number): ScanTransfer => move(n, {tx_hash: null, tx_index: -1, msg_index: null, msg_type: null});

const txOf = (txHash: string): ScanTx => ({
    height: 1, tx_index: 0, hash: txHash, time: "", success: true, msg_count: 1, msg_types: [], fee: [{denom: "ubze", amount: "3823"}],
    signer: TRADER, signers: [TRADER], fee_payer: TRADER, memo: null, code: 0, error_log: null, gas_wanted: 0, gas_used: 0, messages: [],
    transfers: [{seq: 0, msg_index: null, kind: "transfer", sender: TRADER, sender_label: null, recipient: "bze1fee", recipient_label: null, denom: "ubze", amount: "3823", symbol: "BZE", exponent: 6}],
    dex: null, ibc_transfers: null,
});

type TxsFn = (params?: TxsParams) => Promise<ScanPage<ScanTxSummary>>;

/** A mock client serving `pages` of transfers in order (by cursor "1", "2"…), and `txs` for the `/txs` list (no unstakes by default). */
function mockClient(
    pages: (ScanPage<ScanTransfer> | Error)[],
    txs: TxsFn = async () => ({items: [], next_cursor: null}),
    details: Record<string, ScanTx> = {},
): ScanClient & { tokenTransfers: ReturnType<typeof vi.fn>; txs: ReturnType<typeof vi.fn>; tx: ReturnType<typeof vi.fn> } {
    const tokenTransfers = vi.fn(async (_denom: string, params?: { cursor?: string | null }) => {
        const page = pages[params?.cursor ? Number(params.cursor) : 0];
        if (page instanceof Error) throw page;
        return page;
    });

    return {
        tokenTransfers,
        txs: vi.fn(txs),
        tx: vi.fn(async (txHash: string) => details[txHash] ?? txOf(txHash)),
        token: vi.fn(), tokenEvents: vi.fn(), tokenHolders: vi.fn(), account: vi.fn(), accountActivity: vi.fn(), modules: vi.fn(),
    } as unknown as ScanClient & { tokenTransfers: ReturnType<typeof vi.fn>; txs: ReturnType<typeof vi.fn>; tx: ReturnType<typeof vi.fn> };
}

const OTHER = "factory/bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l/uctr";
const HOLDER = "bze1holderxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";

/** A `/txs` item: one message unless `over` says otherwise. */
const summary = (n: number, typeUrl: string, body: Record<string, unknown>, over: Partial<ScanTxSummary> = {}): ScanTxSummary => ({
    height: 1000 - n, tx_index: 0, hash: hash(n), time: "2026-12-10T10:00:00Z", success: true, msg_count: 1, msg_types: [typeUrl],
    fee: [{denom: "ubze", amount: "5000"}], signer: HOLDER, first_message: {type_url: typeUrl, module: "rewards", body}, ...over,
});
const poolExit = (n: number, denom = DENOM, over: Partial<ScanTxSummary> = {}) => summary(n, MSG.exitDenomReward, {creator: HOLDER, denom}, over);
const programExit = (n: number, rewardId: string, over: Partial<ScanTxSummary> = {}) => summary(n, MSG.exitStaking, {creator: HOLDER, reward_id: rewardId}, over);

/** A read pool exit transaction with its `DenomRewardExitEvent`. */
const poolExitTx = (n: number, denom: string, amount: string): ScanTx => ({
    ...txOf(hash(n)), height: 1000 - n, msg_count: 1, msg_types: [MSG.exitDenomReward], transfers: [],
    messages: [{
        msg_index: 0, type_url: MSG.exitDenomReward, sender: HOLDER, module: "rewards", body: {creator: HOLDER, denom},
        events: [{type: "bze.rewards.DenomRewardExitEvent", attrs: {denom, address: HOLDER, amount}}],
    }],
});

const PROGRAMS = [
    {reward_id: "0007", staking_denom: DENOM, prize_denom: "ubze"},
    {reward_id: "0008", staking_denom: OTHER, prize_denom: "ubze"},
] as StakingRewardSDKType[];

/** `/txs` answering each exit type from its own list, filter honoured. */
const byType = (lists: Partial<Record<string, ScanTxSummary[]>>): TxsFn => async (params) => ({items: lists[params?.type ?? ""] ?? [], next_cursor: null});

/** Renders the hook; with `tickers`, inside an assets context knowing those denoms' tickers. */
function render(client: ScanClient, rows = 5, tickers?: Record<string, string>, feed = fakeTokenTxFeed()) {
    const {Provider: FeedProvider} = feed;
    const queryClient = new QueryClient({defaultOptions: {queries: {retry: false, retryDelay: 0}}});
    const assets = tickers ? {assetsMap: new Map(Object.entries(tickers).map(([denom, ticker]) => [denom, {denom, ticker}]))} : undefined;
    const wrapper = ({children}: { children: React.ReactNode }) => (
        <QueryClientProvider client={queryClient}>
            <AssetsContext.Provider value={assets as never}>
                <FeedProvider>
                    <ScanClientProvider client={client}>{children}</ScanClientProvider>
                </FeedProvider>
            </AssetsContext.Provider>
        </QueryClientProvider>
    );

    return renderHook(() => useTokenActivity(TOKEN, {rows, loadPrograms: async () => PROGRAMS}), {wrapper});
}

describe("useTokenActivity", () => {
    it("shows rows at once, then fills each fee in from its transaction", async () => {
        const client = mockClient([{items: [move(1), move(2)], next_cursor: null}]);
        const {result} = render(client);

        expect(result.current.isLoading).toBe(true);
        await waitFor(() => expect(result.current.rows).toHaveLength(2));
        await waitFor(() => expect(result.current.rows.every((row) => row.detailed)).toBe(true));

        expect(result.current.rows[0]).toMatchObject({tag: "Swap", title: "Sold NOAD", fee: [{amount: "3823", symbol: "BZE"}]});
        expect(result.current).toMatchObject({isLoading: false, isError: false, hasMore: false});
        expect(client.tokenTransfers).toHaveBeenCalledWith(DENOM, {cursor: null, limit: 100}, expect.anything());
    });

    it("reads more pages while block rows leave fewer transactions than wanted", async () => {
        const client = mockClient([
            {items: [blockRow(1), blockRow(2), move(3)], next_cursor: "1"},
            {items: [blockRow(4), move(5)], next_cursor: "2"},
            {items: [move(6)], next_cursor: null},
        ]);
        const {result} = render(client, 2);

        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(3), hash(5)]));
        expect(result.current.isLoading).toBe(false);
        // Tx 5 only counted as complete once the page after it arrived.
        expect(client.tokenTransfers).toHaveBeenCalledTimes(3);
        expect(result.current.hasMore).toBe(true);
    });

    it("is loading, not empty, while every row so far is block-level", async () => {
        let release: (page: ScanPage<ScanTransfer>) => void = () => undefined;
        const client = mockClient([{items: [blockRow(1)], next_cursor: "1"}]);
        client.tokenTransfers.mockImplementationOnce(async () => ({items: [blockRow(1)], next_cursor: "1"}))
            .mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
        const {result} = render(client);

        await waitFor(() => expect(client.tokenTransfers).toHaveBeenCalledTimes(2));
        expect(result.current).toMatchObject({rows: [], isLoading: true});

        act(() => release({items: [], next_cursor: null}));
        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.rows).toEqual([]);
    });

    it("reports a failed first read and reads again on retry", async () => {
        const client = mockClient([new ScanError("BZE Scan unreachable", 0)]);
        const {result} = render(client);

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.isLoading).toBe(false);

        client.tokenTransfers.mockResolvedValueOnce({items: [move(1)], next_cursor: null});
        act(() => result.current.retry());
        await waitFor(() => expect(result.current.rows).toHaveLength(1));
        expect(result.current.isError).toBe(false);
    });

    it("keeps the rows shown when reading more fails, and retries that page", async () => {
        const client = mockClient([{items: [move(1), move(2)], next_cursor: "1"}, new ScanError("BZE Scan answered 502", 502)]);
        const {result} = render(client, 1);

        await waitFor(() => expect(result.current.rows).toHaveLength(1));
        act(() => result.current.loadMore());
        await waitFor(() => expect(result.current.isLoadMoreError).toBe(true));
        expect(result.current.rows).toHaveLength(1);

        client.tokenTransfers.mockResolvedValueOnce({items: [move(3)], next_cursor: null});
        act(() => result.current.retry());
        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1), hash(2)]));
        expect(result.current.isLoadMoreError).toBe(false);
    });

    it("merges the token's unstakes by height: a pool exit with its amount, a program exit without", async () => {
        const txs = byType({
            [MSG.exitDenomReward]: [poolExit(2), poolExit(4, OTHER)],
            [MSG.exitStaking]: [programExit(3, "0007"), programExit(5, "0008")],
        });
        const client = mockClient([{items: [move(1), move(6)], next_cursor: null}], txs, {[hash(2)]: poolExitTx(2, DENOM, "700000")});
        const {result} = render(client);

        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1), hash(2), hash(3), hash(6)]));
        await waitFor(() => expect(result.current.rows[1].amount).toBe("700000"));
        expect(result.current.rows[1]).toMatchObject({tag: "Unstake", title: "Unstaked from the holders pool", actor: HOLDER, fee: [{denom: "ubze", amount: "5000"}], detailed: true});
        expect(result.current.rows[2]).toMatchObject({tag: "Unstake", title: "Unstaked from reward program #7", amount: null});
        expect(client.txs).toHaveBeenCalledWith({type: MSG.exitDenomReward, status: "success", cursor: null, limit: 100}, expect.anything());
        expect(client.txs).toHaveBeenCalledWith({type: MSG.exitStaking, status: "success", cursor: null, limit: 100}, expect.anything());
        // Other tokens' pool exits are never read.
        expect(client.tx).not.toHaveBeenCalledWith(hash(4), expect.anything());
    });

    it("keeps only the real exits when Scan ignores the type filter, and reads no further pages", async () => {
        const unfiltered: ScanPage<ScanTxSummary> = {
            items: [poolExit(2), summary(3, MSG.multiSwap, {}), programExit(4, "0007"), poolExit(5, DENOM, {success: false})],
            next_cursor: "more",
        };
        const client = mockClient([{items: [move(1)], next_cursor: null}], async () => unfiltered, {[hash(2)]: poolExitTx(2, DENOM, "1")});
        const {result} = render(client);

        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1), hash(2), hash(4)]));
        expect(result.current.rows.map((row) => row.title)).toEqual(["Sold NOAD", "Unstaked from the holders pool", "Unstaked from reward program #7"]);
        expect(client.txs).toHaveBeenCalledTimes(2);
    });

    it("reads the next exit pages while Scan honours the filter", async () => {
        const txs: TxsFn = async (params) => params?.type !== MSG.exitStaking
            ? {items: [], next_cursor: null}
            : params.cursor ? {items: [programExit(4, "0007")], next_cursor: null} : {items: [programExit(2, "0008")], next_cursor: "2"};
        const client = mockClient([{items: [move(1)], next_cursor: null}], txs);
        const {result} = render(client);

        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1), hash(4)]));
        expect(client.txs).toHaveBeenCalledWith({type: MSG.exitStaking, status: "success", cursor: "2", limit: 100}, expect.anything());
    });

    it("reads a several-message exit to tell its token", async () => {
        const multi = poolExit(2, DENOM, {msg_count: 2, msg_types: [MSG.claimDenomRewards, MSG.exitDenomReward], first_message: {type_url: MSG.claimDenomRewards, module: "rewards", body: {}}});
        const detail = poolExitTx(2, DENOM, "42");
        detail.messages = [{msg_index: 0, type_url: MSG.claimDenomRewards, sender: HOLDER, module: "rewards", body: {}, events: []}, {...detail.messages[0], msg_index: 1}];
        const client = mockClient([{items: [move(1)], next_cursor: null}], byType({[MSG.exitDenomReward]: [multi]}), {[hash(2)]: detail});
        const {result} = render(client);

        await waitFor(() => expect(result.current.rows[1]).toMatchObject({txHash: hash(2), amount: "42", more: 1}));
    });

    it("keeps the transfer row of an exit that also moved the token (one row per hash)", async () => {
        const client = mockClient(
            [{items: [move(2, {msg_type: MSG.exitDenomReward, sender: "bze1rewards", recipient: TRADER})], next_cursor: null}],
            byType({[MSG.exitDenomReward]: [poolExit(2)]}),
            {[hash(2)]: poolExitTx(2, DENOM, "5")},
        );
        const {result} = render(client);

        await waitFor(() => expect(client.txs).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(result.current.rows.every((row) => row.detailed)).toBe(true));
        expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(2)]);
        expect(result.current.rows[0].title).toBe("Started unstaking");
    });

    it("holds back exits older than the transfers loaded until their page arrives", async () => {
        const client = mockClient(
            [{items: [move(1), move(2), move(3)], next_cursor: "1"}, {items: [move(9)], next_cursor: null}],
            byType({[MSG.exitStaking]: [programExit(5, "0007")]}),
        );
        const {result} = render(client, 2);

        await waitFor(() => expect(client.txs).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1), hash(2)]));
        act(() => result.current.loadMore());
        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1), hash(2), hash(3), hash(5)]));
    });

    it("shows the transfer rows when reading the unstakes fails", async () => {
        const client = mockClient([{items: [move(1)], next_cursor: null}], async () => {
            throw new ScanError("BZE Scan answered 502", 502);
        });
        const {result} = render(client);

        await waitFor(() => expect(result.current.rows).toHaveLength(1));
        expect(result.current).toMatchObject({isError: false, isLoading: false});
    });

    it("names a program unstake by its prize's ticker when the asset is known", async () => {
        const client = mockClient([{items: [move(1)], next_cursor: null}], byType({[MSG.exitStaking]: [programExit(3, "0007")]}));
        const {result} = render(client, 5, {ubze: "BZE"});

        await waitFor(() => expect(result.current.rows[1]?.title).toBe("Unstaked from the program paying BZE"));
    });

    it("shows one exit type when reading the other fails", async () => {
        const txs: TxsFn = async (params) => {
            if (params?.type === MSG.exitDenomReward) throw new ScanError("BZE Scan answered 502", 502);
            return {items: [programExit(2, "0007")], next_cursor: null};
        };
        const client = mockClient([{items: [move(1)], next_cursor: null}], txs);
        const {result} = render(client);

        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1), hash(2)]));
    });

    it("holds back everything older than where a cut-short exit read stopped, until more exits are read", async () => {
        // Program exits: five pages of other tokens' exits (heights 990…986) and more after them.
        const txs: TxsFn = async (params) => {
            if (params?.type !== MSG.exitStaking) return {items: [], next_cursor: null};
            const page = params.cursor ? Number(params.cursor) : 0;
            return page < 5
                ? {items: [programExit(10 + page, "0008")], next_cursor: String(page + 1)}
                : {items: [programExit(30, "0007")], next_cursor: null};
        };
        const client = mockClient([{items: [move(1), move(50)], next_cursor: null}], txs);
        const {result} = render(client);

        await waitFor(() => expect(client.txs).toHaveBeenCalledTimes(6));
        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1)]));
        expect(result.current.hasMore).toBe(true);

        act(() => result.current.loadMore());
        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1), hash(30), hash(50)]));
        expect(client.txs).toHaveBeenCalledWith({type: MSG.exitStaking, status: "success", cursor: "5", limit: 100}, expect.anything());
        expect(result.current.hasMore).toBe(false);
    });

    it("keeps a failed exit type's place and floor while the other type reads on, and retries it next time", async () => {
        let programFailures = 1;
        const txs: TxsFn = async (params) => {
            const page = params?.cursor ? Number(params.cursor) : 0;
            if (params?.type === MSG.exitDenomReward) {
                // Other tokens' pool exits, heights 980…976, then one more page.
                return page < 5 ? {items: [poolExit(20 + page, OTHER)], next_cursor: String(page + 1)} : {items: [poolExit(60, OTHER)], next_cursor: null};
            }
            if (page < 5) return {items: [programExit(10 + page, "0008")], next_cursor: String(page + 1)};
            if (programFailures-- > 0) throw new ScanError("BZE Scan answered 502", 502);
            return {items: [programExit(30, "0007")], next_cursor: null};
        };
        const client = mockClient([{items: [move(1), move(50)], next_cursor: null}], txs);
        const {result} = render(client);

        await waitFor(() => expect(client.txs).toHaveBeenCalledTimes(10));
        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1)]));

        // The pool exits finish, the program exits fail: still held back at the program exits' floor.
        act(() => result.current.loadMore());
        await waitFor(() => expect(client.txs).toHaveBeenCalledTimes(12));
        await waitFor(() => expect(result.current.isLoadingMore).toBe(false));
        expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1)]);
        expect(result.current).toMatchObject({hasMore: true, isLoadMoreError: false});

        act(() => result.current.loadMore());
        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1), hash(30), hash(50)]));
        expect(client.txs).toHaveBeenLastCalledWith({type: MSG.exitStaking, status: "success", cursor: "5", limit: 100}, expect.anything());
    });

    it("reports reading more exits failing, and retries it", async () => {
        // The read and both of its automatic retries fail.
        let failures = 3;
        const txs: TxsFn = async (params) => {
            if (params?.type !== MSG.exitStaking) return {items: [], next_cursor: null};
            const page = params.cursor ? Number(params.cursor) : 0;
            if (page < 5) return {items: [programExit(10 + page, "0008")], next_cursor: String(page + 1)};
            if (failures-- > 0) throw new ScanError("BZE Scan answered 502", 502);
            return {items: [programExit(30, "0007")], next_cursor: null};
        };
        const client = mockClient([{items: [move(1), move(50)], next_cursor: null}], txs);
        const {result} = render(client);

        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1)]));
        act(() => result.current.loadMore());
        await waitFor(() => expect(result.current.isLoadMoreError).toBe(true));
        expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1)]);

        act(() => result.current.retry());
        await waitFor(() => expect(result.current.rows.map((row) => row.txHash)).toEqual([hash(1), hash(30), hash(50)]));
        expect(result.current.isLoadMoreError).toBe(false);
    });

    it("refetches the transfers and the stake exits after a transaction touching the token", async () => {
        // Scan's newest transaction is past the block, so the refetch doesn't wait for a retry.
        const txs: TxsFn = async (params) => ({items: params?.type ? [] : [summary(0, MSG.multiSwap, {}, {height: 5000})], next_cursor: null});
        const client = mockClient([{items: [move(1)], next_cursor: null}], txs);
        const feed = fakeTokenTxFeed();
        const {result} = render(client, 5, undefined, feed);
        await waitFor(() => expect(result.current.rows).toHaveLength(1));
        const exitReads = () => client.txs.mock.calls.filter(([params]) => params?.type).length;
        const transferReads = client.tokenTransfers.mock.calls.length;
        const exitReadsBefore = exitReads();

        await feed.push(newBlock(1001, [transferEvent(`10000000${DENOM}`)]));

        // A few seconds later (Scan indexing), both lists are read again.
        await waitFor(() => {
            expect(client.tokenTransfers.mock.calls.length).toBeGreaterThan(transferReads);
            expect(exitReads()).toBeGreaterThan(exitReadsBefore);
        }, {timeout: 6_000});
        expect(client.txs).toHaveBeenCalledWith({limit: 1});
    }, 10_000);
});
