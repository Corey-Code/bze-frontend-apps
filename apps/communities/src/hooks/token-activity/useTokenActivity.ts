'use client';

import {useCallback, useContext, useMemo, useState} from "react";
import {useInfiniteQuery, useQueries, useQuery} from "@tanstack/react-query";
import type {StakingRewardSDKType} from "@bze/bzejs/bze/rewards/store";
import {AssetsContext, getStakingRewards} from "@bze/bze-ui-kit";

import {
    activityRow,
    type ActivityRow,
    type ActivityToken,
    exitsOfPage,
    exitsOfSummary,
    exitsOfTx,
    groupTransfers,
    isOlder,
    mergeStakeExits,
    MSG,
    type ScanClient,
    type ScanPage,
    type ScanTransfer,
    type ScanTx,
    type ScanTxSummary,
    STAKE_EXIT_TYPES,
    stakeExitEntry,
    type StakeExitEntry,
    tokenExit,
    type TxPosition,
} from "@/lib/token-activity";

import type {TokenTxFeed} from "@/hooks/token-site/useTokenLiveUpdates";

import {scanKeys, scanRetry, stakingProgramsKey} from "./queries";
import {useScanClient} from "./scan-client";
import {useLiveTokenActivity} from "./useLiveTokenActivity";

export interface TokenActivityOptions {
    /** Rows wanted at first, and how many more each `loadMore` asks for. */
    rows?: number;
    /** Transfer rows read per Scan page (100 at most). */
    pageSize?: number;
    /** Every reward program (any staking denom), to tell which program unstakes are the token's; defaults to the chain's. */
    loadPrograms?: () => Promise<StakingRewardSDKType[]>;
    /** Where new blocks come from, to refetch after the token's transactions; defaults to the app's chain feed. */
    feed?: TokenTxFeed;
}

export interface TokenActivity {
    rows: ActivityRow[];
    /** Nothing to show yet. */
    isLoading: boolean;
    /** The first read failed; nothing to show. */
    isError: boolean;
    /** Reading the rows after those shown. */
    isLoadingMore: boolean;
    /** Reading more rows failed; the rows shown stay. */
    isLoadMoreError: boolean;
    /** More rows exist after those shown. */
    hasMore: boolean;
    loadMore: () => void;
    /** Reads again what failed. */
    retry: () => void;
}

// Scan pages read for one page of rows at most, so a token whose history is nothing but
// block-level rows can't keep the loop going.
const MAX_SCAN_PAGES = 10;

/**
 * One page of rows: Scan transfer pages from `cursor` until they hold `rows` complete
 * transactions (block-level rows can fill whole Scan pages), or Scan has no more.
 */
async function readRows(
    client: ScanClient,
    denom: string,
    cursor: string | null,
    {rows, pageSize}: { rows: number; pageSize: number },
    signal: AbortSignal,
): Promise<ScanPage<ScanTransfer>> {
    const items: ScanTransfer[] = [];
    let next = cursor;
    for (let read = 0; read < MAX_SCAN_PAGES; read++) {
        const page = await client.tokenTransfers(denom, {cursor: next, limit: pageSize}, signal);
        items.push(...page.items);
        next = page.next_cursor;
        if (!next || groupTransfers(items, true).length >= rows) break;
    }

    return {items, next_cursor: next};
}

// Stake-exit pages read per exit type at a time. Exits are rare: this reaches far back, and a
// read cut short leaves a floor below which nothing shows until the next read. A Scan that
// ignores `type` answers the whole transaction list, so its first page is the only one read.
const MAX_EXIT_PAGES = 5;
const EXIT_PAGE_SIZE = 100;

const chainPrograms = async (): Promise<StakingRewardSDKType[]> => (await getStakingRewards()).list;

/**
 * Where each exit type's next read starts (`cursor` null: from the start) and the last
 * transaction it reached; null once it has nothing more.
 */
type ExitCursors = Record<string, { cursor: string | null; last?: TxPosition } | null>;

interface StakeExitsPage {
    txs: ScanTxSummary[];
    cursors: ExitCursors;
    /** The newest place a type's read stopped with more left (cut short or failed): older exits aren't all read. */
    floor?: TxPosition;
}

/**
 * The executed stake-exit transactions of every token by Scan's `/txs?type=`, from `from`
 * (null: the start). One exit type failing keeps its place, so the next read retries it, and
 * holds back what is older than the last transaction it reached; every type failing fails the read.
 */
async function readStakeExits(client: ScanClient, from: ExitCursors | null, signal: AbortSignal): Promise<StakeExitsPage> {
    const starts: ExitCursors = from ?? Object.fromEntries(STAKE_EXIT_TYPES.map((type) => [type, {cursor: null}]));
    const types = STAKE_EXIT_TYPES.filter((type) => starts[type]);
    const settled = await Promise.allSettled(types.map(async (type) => {
        const found: ScanTxSummary[] = [];
        let cursor: string | null = starts[type]?.cursor ?? null;
        let last: TxPosition | undefined = starts[type]?.last;
        for (let read = 0; read < MAX_EXIT_PAGES; read++) {
            const page: ScanPage<ScanTxSummary> = await client.txs({type, status: "success", cursor, limit: EXIT_PAGE_SIZE}, signal);
            const {matches, honoured} = exitsOfPage(page.items, type);
            found.push(...matches);
            const tail = page.items[page.items.length - 1];
            if (tail) last = {height: tail.height, txIndex: tail.tx_index};
            cursor = honoured ? page.next_cursor : null;
            if (!cursor) break;
        }
        return {found, next: cursor ? {cursor, last} : null};
    }));

    const aborted = settled.find((result) => result.status === "rejected" && (result.reason as Error)?.name === "AbortError");
    if (aborted?.status === "rejected") throw aborted.reason;
    // Every type failing is Scan failing: the read fails (and is retried) instead of finding nothing.
    const failed = settled.find((result) => result.status === "rejected");
    if (failed?.status === "rejected" && settled.every((result) => result.status === "rejected")) throw failed.reason;

    const cursors: ExitCursors = Object.fromEntries(STAKE_EXIT_TYPES.map((type) => [type, null]));
    const txs: ScanTxSummary[] = [];
    let floor: TxPosition | undefined;
    settled.forEach((result, i) => {
        const type = types[i];
        // A failed type stays where it was.
        const next = result.status === "fulfilled" ? result.value.next : starts[type];
        if (result.status === "fulfilled") txs.push(...result.value.found);
        cursors[type] = next;
        if (next?.last && (!floor || isOlder(floor, next.last))) floor = next.last;
    });

    return {txs, cursors, floor};
}

/**
 * The token's Activity: one row per transaction (see lib/token-activity/rows.ts), newest first.
 * Each row's transaction is read for its fee, signer and message count; the row shows at once
 * and fills in when it arrives. The token's unstakes (lib/token-activity/stake-exits.ts) are
 * merged in by height; reading them failing leaves them out and nothing else. While mounted,
 * transactions touching the token refetch the list (`useLiveTokenActivity`).
 */
export function useTokenActivity(
    token: ActivityToken | undefined,
    {rows: step = 25, pageSize = 100, loadPrograms = chainPrograms, feed}: TokenActivityOptions = {},
): TokenActivity {
    const client = useScanClient();
    const denom = token?.denom ?? "";
    useLiveTokenActivity(denom, feed);
    const [wanted, setWanted] = useState(step);

    const transfers = useInfiniteQuery({
        queryKey: scanKeys.tokenActivity(denom, pageSize, step),
        queryFn: ({pageParam, signal}) => readRows(client, denom, pageParam, {rows: step, pageSize}, signal),
        initialPageParam: null as string | null,
        getNextPageParam: (last: ScanPage<ScanTransfer>) => last.next_cursor ?? undefined,
        enabled: Boolean(denom),
        retry: scanRetry,
    });
    const {data, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, refetch} = transfers;

    const groups = useMemo(
        () => groupTransfers(data?.pages.flatMap((page) => page.items) ?? [], hasNextPage),
        [data, hasNextPage],
    );

    const exitPages = useInfiniteQuery({
        queryKey: scanKeys.stakeExits(),
        queryFn: ({pageParam, signal}) => readStakeExits(client, pageParam, signal),
        initialPageParam: null as ExitCursors | null,
        getNextPageParam: (last: StakeExitsPage) => (Object.values(last.cursors).some(Boolean) ? last.cursors : undefined),
        enabled: Boolean(denom),
        retry: scanRetry,
    });
    const exitTxs = useMemo(() => {
        const seen = new Set<string>();
        return (exitPages.data?.pages ?? []).flatMap((page) => page.txs).filter((tx) => {
            const hash = tx.hash.toUpperCase();
            if (seen.has(hash)) return false;
            seen.add(hash);
            return true;
        });
    }, [exitPages.data]);
    const lastExitPage = exitPages.data?.pages[exitPages.data.pages.length - 1];
    const exitsFloor = exitPages.hasNextPage ? lastExitPage?.floor : undefined;

    const programs = useQuery({
        queryKey: stakingProgramsKey,
        queryFn: () => loadPrograms(),
        enabled: exitTxs.some((tx) => tx.msg_types.includes(MSG.exitStaking)),
    }).data;
    const programsById = useMemo(() => new Map((programs ?? []).map((program) => [program.reward_id, program])), [programs]);
    const programDenoms = useMemo(
        () => new Map([...programsById].map(([id, program]) => [id, program.staking_denom])),
        [programsById],
    );
    // Program exits are named by their prize's ticker, when the app knows the asset.
    const assetsMap = useContext(AssetsContext)?.assetsMap;
    // An exit transaction is read when its list item can't tell the exit (several messages) or
    // when it is this token's holders pool exit (the amount is in its event).
    const exitReads = useMemo(() => exitTxs.filter((tx) => {
        const exits = exitsOfSummary(tx);
        return !exits || exits.some((exit) => exit.kind === "pool" && exit.denom === denom);
    }), [exitTxs, denom]);
    const exitDetailQueries = useQueries({
        queries: exitReads.map((tx) => ({
            queryKey: scanKeys.tx(tx.hash),
            queryFn: ({signal}: { signal: AbortSignal }) => client.tx(tx.hash, signal),
            staleTime: Infinity,
            retry: scanRetry,
        })),
    });
    const exitDetails = useMemo(() => {
        const map = new Map<string, ScanTx>();
        for (const query of exitDetailQueries) if (query.data) map.set(query.data.hash.toUpperCase(), query.data);
        return map;
    }, [exitDetailQueries]);
    const exits = useMemo(() => {
        const entries: StakeExitEntry[] = [];
        for (const tx of exitTxs) {
            const detail = exitDetails.get(tx.hash.toUpperCase());
            const found = detail ? exitsOfTx(detail) : exitsOfSummary(tx);
            const exit = found && tokenExit(found, denom, programDenoms);
            if (!exit) continue;
            const prize = exit.kind === "program" ? programsById.get(exit.rewardId)?.prize_denom : undefined;
            entries.push(stakeExitEntry(tx, exit, prize ? assetsMap?.get(prize)?.ticker : undefined));
        }
        return entries;
    }, [exitTxs, exitDetails, denom, programDenoms, programsById, assetsMap]);

    const entries = useMemo(() => mergeStakeExits(groups, exits, hasNextPage, exitsFloor), [groups, exits, hasNextPage, exitsFloor]);
    const shownEntries = useMemo(() => entries.slice(0, wanted), [entries, wanted]);
    const shown = useMemo(
        () => shownEntries.flatMap((entry) => (entry.kind === "transfers" ? [entry.group] : [])),
        [shownEntries],
    );

    const txQueries = useQueries({
        queries: shown.map((group) => ({
            queryKey: scanKeys.tx(group.txHash),
            queryFn: ({signal}: { signal: AbortSignal }) => client.tx(group.txHash, signal),
            // A committed transaction never changes.
            staleTime: Infinity,
            retry: scanRetry,
        })),
    });
    const txs = useMemo(() => {
        const map = new Map<string, ScanTx>();
        for (const query of txQueries) if (query.data) map.set(query.data.hash.toUpperCase(), query.data);
        return map;
    }, [txQueries]);

    const rows = useMemo(
        () => (token
            ? shownEntries.map((entry) => (entry.kind === "transfers"
                ? activityRow(entry.group, txs.get(entry.group.txHash.toUpperCase()), token)
                : entry.exit.row))
            : []),
        [shownEntries, txs, token],
    );

    const {hasNextPage: moreExits, isFetchingNextPage: isFetchingExits, fetchNextPage: fetchNextExits} = exitPages;
    const loadMore = useCallback(() => {
        const next = wanted + step;
        setWanted(next);
        if (entries.length >= next) return;
        // Transfers past the exits' floor wait for more exits; otherwise more transfers are read.
        const pastFloor = exitsFloor !== undefined && (!hasNextPage || groups.some((group) => isOlder(group, exitsFloor)));
        // Without a floor, more exits left means a type whose first read failed: try it again.
        if ((pastFloor || exitsFloor === undefined) && moreExits && !isFetchingExits) void fetchNextExits();
        if (!pastFloor && hasNextPage && !isFetchingNextPage) void fetchNextPage();
    }, [wanted, step, entries.length, exitsFloor, hasNextPage, groups, moreExits, isFetchingExits, fetchNextExits, isFetchingNextPage, fetchNextPage]);
    const exitsLoadMoreError = exitPages.isFetchNextPageError;
    const retry = useCallback(() => {
        if (exitsLoadMoreError) void fetchNextExits();
        if (isFetchNextPageError) void fetchNextPage();
        else if (!exitsLoadMoreError) void refetch();
    }, [exitsLoadMoreError, fetchNextExits, isFetchNextPageError, fetchNextPage, refetch]);

    const isError = transfers.isError && !data;

    return {
        rows,
        isLoading: Boolean(token) && transfers.isPending && !isError,
        isError,
        isLoadingMore: isFetchingNextPage || isFetchingExits,
        isLoadMoreError: isFetchNextPageError || exitsLoadMoreError,
        hasMore: entries.length > wanted || hasNextPage || Boolean(moreExits),
        loadMore,
        retry,
    };
}
