'use client';

import {useCallback, useMemo, useState} from "react";
import {useInfiniteQuery, useQueries, useQuery} from "@tanstack/react-query";
import type {StakingRewardSDKType} from "@bze/bzejs/bze/rewards/store";
import {getStakingRewards} from "@bze/bze-ui-kit";

import {
    activityRow,
    type ActivityRow,
    type ActivityToken,
    exitsOfPage,
    exitsOfSummary,
    exitsOfTx,
    groupTransfers,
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
} from "@/lib/token-activity";

import {scanKeys, scanRetry} from "./queries";
import {useScanClient} from "./scan-client";

export interface TokenActivityOptions {
    /** Rows wanted at first, and how many more each `loadMore` asks for. */
    rows?: number;
    /** Transfer rows read per Scan page (100 at most). */
    pageSize?: number;
    /** Every reward program (any staking denom), to tell which program unstakes are the token's; defaults to the chain's. */
    loadPrograms?: () => Promise<StakingRewardSDKType[]>;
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

// Stake-exit pages read per exit type. Exits are rare: this reaches far back. A Scan that ignores
// `type` answers the whole transaction list, so its first page is the only one read.
const MAX_EXIT_PAGES = 5;
const EXIT_PAGE_SIZE = 100;

const chainPrograms = async (): Promise<StakingRewardSDKType[]> => (await getStakingRewards()).list;

/** The executed stake-exit transactions of every token, newest first, by Scan's `/txs?type=`. */
async function readStakeExits(client: ScanClient, signal: AbortSignal): Promise<ScanTxSummary[]> {
    const byType = await Promise.all(STAKE_EXIT_TYPES.map(async (type) => {
        const found: ScanTxSummary[] = [];
        let cursor: string | null = null;
        for (let read = 0; read < MAX_EXIT_PAGES; read++) {
            const page: ScanPage<ScanTxSummary> = await client.txs({type, status: "success", cursor, limit: EXIT_PAGE_SIZE}, signal);
            const {matches, honoured} = exitsOfPage(page.items, type);
            found.push(...matches);
            cursor = page.next_cursor;
            if (!honoured || !cursor) break;
        }
        return found;
    }));

    const seen = new Set<string>();
    return byType.flat().filter((tx) => {
        const hash = tx.hash.toUpperCase();
        if (seen.has(hash)) return false;
        seen.add(hash);
        return true;
    });
}

/**
 * The token's Activity: one row per transaction (see lib/token-activity/rows.ts), newest first.
 * Each row's transaction is read for its fee, signer and message count; the row shows at once
 * and fills in when it arrives. The token's unstakes (lib/token-activity/stake-exits.ts) are
 * merged in by height; reading them failing leaves them out and nothing else.
 */
export function useTokenActivity(
    token: ActivityToken | undefined,
    {rows: step = 25, pageSize = 100, loadPrograms = chainPrograms}: TokenActivityOptions = {},
): TokenActivity {
    const client = useScanClient();
    const denom = token?.denom ?? "";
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

    const exitTxs = useQuery({
        queryKey: scanKeys.tokenStakeExits(denom),
        queryFn: ({signal}) => readStakeExits(client, signal),
        enabled: Boolean(denom),
        retry: scanRetry,
    }).data;
    const programs = useQuery({
        queryKey: ["rewards", "staking-programs"],
        queryFn: () => loadPrograms(),
        enabled: Boolean(exitTxs?.some((tx) => tx.msg_types.includes(MSG.exitStaking))),
    }).data;
    const programDenoms = useMemo(
        () => new Map((programs ?? []).map((program) => [program.reward_id, program.staking_denom])),
        [programs],
    );
    // An exit transaction is read when its list item can't tell the exit (several messages) or
    // when it is this token's holders pool exit (the amount is in its event).
    const exitReads = useMemo(() => (exitTxs ?? []).filter((tx) => {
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
        for (const tx of exitTxs ?? []) {
            const detail = exitDetails.get(tx.hash.toUpperCase());
            const found = detail ? exitsOfTx(detail) : exitsOfSummary(tx);
            const exit = found && tokenExit(found, denom, programDenoms);
            if (exit) entries.push(stakeExitEntry(tx, exit));
        }
        return entries;
    }, [exitTxs, exitDetails, denom, programDenoms]);

    const entries = useMemo(() => mergeStakeExits(groups, exits, hasNextPage), [groups, exits, hasNextPage]);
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

    const loadMore = useCallback(() => {
        const next = wanted + step;
        setWanted(next);
        if (entries.length < next && hasNextPage && !isFetchingNextPage) void fetchNextPage();
    }, [wanted, step, entries.length, hasNextPage, isFetchingNextPage, fetchNextPage]);
    const retry = useCallback(() => {
        if (isFetchNextPageError) void fetchNextPage();
        else void refetch();
    }, [isFetchNextPageError, fetchNextPage, refetch]);

    const isError = transfers.isError && !data;

    return {
        rows,
        isLoading: Boolean(token) && transfers.isPending && !isError,
        isError,
        isLoadingMore: isFetchingNextPage,
        isLoadMoreError: isFetchNextPageError,
        hasMore: entries.length > wanted || hasNextPage,
        loadMore,
        retry,
    };
}
