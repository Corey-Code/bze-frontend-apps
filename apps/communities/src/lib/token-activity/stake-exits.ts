import BigNumber from "bignumber.js";

import type {ActivityRow, TxGroup} from "./rows";
import {MSG} from "./tags";
import type {ScanTx, ScanTxSummary} from "./types";

// Unstakes in the token's Activity. A locked unstake moves no coins when it is sent, so it has
// no transfer row; the transactions holding one are read from Scan's `/txs?type=` list, one
// exit type at a time, and merged into the transfer rows by height.
//
// - Holders pool (denom reward) exits name their denom in the body and their amount in the
//   `DenomRewardExitEvent`.
// - Reward program (staking reward) exits name only the program; its staking denom comes from
//   the program list, and the chain emits no amount.
// Only top-level messages count (an exit inside an authz or DAO wrapper is not found).

/** The message types of a stake exit. */
export const STAKE_EXIT_TYPES = [MSG.exitDenomReward, MSG.exitStaking] as const;

const DR_EXIT_EVENT = "bze.rewards.DenomRewardExitEvent";

/** One exit message: from the holders pool of `denom`, or from reward program `rewardId`. */
export type StakeExit =
    | { kind: "pool"; denom: string; /** Base units, from the exit event; absent until the transaction is read. */ amount?: string }
    | { kind: "program"; rewardId: string };

/**
 * What one `/txs?type=` page holds of that type: the executed transactions that really contain
 * it, and whether Scan honoured the filter (a Scan without it ignores `type` and answers the
 * whole list).
 */
export function exitsOfPage(items: ScanTxSummary[], type: string): { matches: ScanTxSummary[]; honoured: boolean } {
    const has = (item: ScanTxSummary) => item.msg_types.includes(type);

    return {matches: items.filter((item) => item.success && has(item)), honoured: items.every(has)};
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);

/** A text or number attribute as a base-unit amount. */
const amountOf = (value: unknown): string | undefined => {
    const raw = typeof value === "number" ? String(value) : text(value);
    return raw && new BigNumber(raw).isFinite() ? raw : undefined;
};

function exitOf(typeUrl: string, body: Record<string, unknown> | null | undefined): StakeExit | undefined {
    if (typeUrl === MSG.exitDenomReward) {
        const denom = text(body?.denom);
        return denom ? {kind: "pool", denom} : undefined;
    }
    if (typeUrl === MSG.exitStaking) {
        const rewardId = text(body?.reward_id);
        return rewardId ? {kind: "program", rewardId} : undefined;
    }

    return undefined;
}

/**
 * The exits a list item shows without reading the transaction: only a one-message transaction's
 * `first_message` is surely the exit. `undefined` when the transaction must be read.
 */
export function exitsOfSummary(tx: ScanTxSummary): StakeExit[] | undefined {
    if (tx.msg_count !== 1 || !tx.first_message) return undefined;
    const exit = exitOf(tx.first_message.type_url, tx.first_message.body);

    return exit ? [exit] : undefined;
}

/** Every top-level exit of a read transaction, a holders pool exit with its amount from its event. */
export function exitsOfTx(tx: ScanTx): StakeExit[] {
    const exits: StakeExit[] = [];
    for (const message of tx.messages) {
        const exit = exitOf(message.type_url, message.body);
        if (!exit) continue;
        if (exit.kind === "pool") {
            const event = message.events.find((e) => e.type === DR_EXIT_EVENT && text(e.attrs.denom) === exit.denom);
            const amount = amountOf(event?.attrs.amount);
            exits.push(amount ? {...exit, amount} : exit);
        } else {
            exits.push(exit);
        }
    }

    return exits;
}

/**
 * The exit of `exits` that unstakes `denom`: its holders pool first, else a program staking it
 * (`programDenoms`: reward id → staking denom).
 */
export function tokenExit(exits: StakeExit[], denom: string, programDenoms: ReadonlyMap<string, string>): StakeExit | undefined {
    return exits.find((exit) => exit.kind === "pool" && exit.denom === denom)
        ?? exits.find((exit) => exit.kind === "program" && programDenoms.get(exit.rewardId) === denom);
}

/**
 * A program as the app names it: "the program paying BZE" from its prize's ticker, else
 * "reward program #7" (reward id "0007") when the prize asset is unknown.
 */
export const programName = (rewardId: string, prizeTicker?: string): string => {
    if (prizeTicker) return `the program paying ${prizeTicker}`;
    const n = Number(rewardId);
    return `reward program #${Number.isSafeInteger(n) ? n : rewardId}`;
};

/** The exit's title: "Unstaked from the holders pool", "Unstaked from the program paying BZE". */
export const exitTitle = (exit: StakeExit, prizeTicker?: string): string =>
    exit.kind === "pool" ? "Unstaked from the holders pool" : `Unstaked from ${programName(exit.rewardId, prizeTicker)}`;

/** An unstake in the Activity list, placed among the transfer rows by height and index. */
export interface StakeExitEntry {
    txIndex: number;
    row: ActivityRow;
}

/**
 * The Activity row of an exit transaction: a holders pool exit shows its amount (null until
 * the transaction is read), a program exit none (the chain doesn't say).
 */
export function stakeExitEntry(tx: ScanTxSummary, exit: StakeExit, prizeTicker?: string): StakeExitEntry {
    return {
        txIndex: tx.tx_index,
        row: {
            txHash: tx.hash,
            height: tx.height,
            time: tx.time,
            tag: "Unstake",
            more: Math.max(tx.msg_count - 1, 0),
            title: exitTitle(exit, prizeTicker),
            actor: tx.signer,
            actorLabel: null,
            amount: exit.kind === "pool" ? exit.amount ?? null : null,
            direction: "none",
            sideEffects: [],
            fee: tx.fee.map((coin) => ({...coin, symbol: null, exponent: null})),
            chain: null,
            detailed: true,
        },
    };
}

export type ActivityEntry = { kind: "transfers"; group: TxGroup } | { kind: "exit"; exit: StakeExitEntry };

/** A transaction's place in the chain: newest first is height, then index, descending. */
export interface TxPosition {
    height: number;
    txIndex: number;
}

const notOlder = (a: TxPosition, b: TxPosition) => a.height !== b.height ? a.height > b.height : a.txIndex >= b.txIndex;

/** `a` ran before `b`. */
export const isOlder = (a: TxPosition, b: TxPosition): boolean => !notOlder(a, b);

/**
 * The transfer groups and the exits in one list, newest first. An exit whose transaction has
 * transfer rows (an unlocked exit pays back at once) keeps the transfer row. Nothing older than
 * what both lists are sure of shows: while the transfers have more pages, exits older than the
 * last group loaded wait for them; while the exits were cut short (`exitsFloor`, the last
 * transaction their read reached), everything older than that waits for more exits.
 */
export function mergeStakeExits(groups: TxGroup[], exits: StakeExitEntry[], moreTransfers: boolean, exitsFloor?: TxPosition): ActivityEntry[] {
    const hashes = new Set(groups.map((group) => group.txHash.toUpperCase()));
    const oldest = groups[groups.length - 1];
    const keptGroups = exitsFloor ? groups.filter((group) => notOlder(group, exitsFloor)) : groups;
    const kept = exits.filter((exit) => {
        const at = {height: exit.row.height, txIndex: exit.txIndex};
        if (hashes.has(exit.row.txHash.toUpperCase())) return false;
        if (exitsFloor && !notOlder(at, exitsFloor)) return false;
        if (!moreTransfers) return true;
        return oldest !== undefined && notOlder(at, oldest);
    });

    const entries: ActivityEntry[] = [
        ...keptGroups.map((group) => ({kind: "transfers" as const, group})),
        ...kept.map((exit) => ({kind: "exit" as const, exit})),
    ];
    const position = (entry: ActivityEntry): TxPosition => entry.kind === "transfers"
        ? {height: entry.group.height, txIndex: entry.group.txIndex}
        : {height: entry.exit.row.height, txIndex: entry.exit.txIndex};

    return entries.sort((a, b) => {
        const [pa, pb] = [position(a), position(b)];
        return pb.height - pa.height || pb.txIndex - pa.txIndex;
    });
}

/** Where an exited stake is: on its way back until `date`, or back since `date`. */
export interface ExitUnlock {
    state: "unlocking" | "unlocked";
    date: Date;
    /** Base units: a pool exit's event amount. A program exit has none (the chain doesn't say). */
    amount?: string;
}

export interface ExitUnlockInput {
    exit: StakeExit;
    /** When the exit transaction ran (RFC 3339). */
    time: string;
    /** The pool's or program's lock in days; undefined when unknown. */
    lockDays: number | undefined;
    /**
     * A program exit's pending unlocks of the signer in that program, from the chain; while the
     * lock runs, none means nothing is on its way back and there is no line.
     */
    pending?: { unlockEpoch: number }[];
    now: Date;
}

/**
 * The transaction page's unlock line. The chain pays an exited stake back `lock` days after the
 * exit (at the next hour epoch); with no lock it pays it in the exit itself and there is no
 * line. Only a pool exit has an amount: a program's pending unlocks merge every exit of the
 * same hour, so theirs is not this exit's.
 */
export function exitUnlock({exit, time, lockDays, pending, now}: ExitUnlockInput): ExitUnlock | undefined {
    const start = new Date(time).getTime();
    if (lockDays === undefined || lockDays <= 0 || !Number.isFinite(start)) return undefined;

    const date = new Date(start + lockDays * 24 * 60 * 60 * 1000);
    const amount = exit.kind === "pool" && exit.amount ? {amount: exit.amount} : {};
    if (date.getTime() <= now.getTime()) return {state: "unlocked", date, ...amount};
    if (exit.kind === "program" && pending && pending.length === 0) return undefined;

    return {state: "unlocking", date, ...amount};
}
