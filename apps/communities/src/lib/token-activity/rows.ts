import BigNumber from "bignumber.js";

import {formatUnits} from "./format";
import {exitsOfTx} from "./stake-exits";
import {type ActivityTag, MSG, tagOf} from "./tags";
import type {ScanBalance, ScanLabel, ScanTransfer, ScanTx, ScanTxMessage} from "./types";

// The Token Activity row model: one row per transaction that moved the token, built from the
// token's transfer rows (`/token/transfers`) grouped by tx hash, enriched by the transaction
// (`/txs/{hash}`) once it is read: the fee, the signer and the message count.
//
// Skipped: rows with no transaction (unlocks completing, burner and raffle burns, epoch payouts),
// and a transaction whose only rows are its fee (it paid the fee in the token, moved nothing).
// Token events are not rows here; they belong to the History tab.

/** The token the activity is about. */
export interface ActivityToken {
    denom: string;
    symbol: string;
    exponent: number;
}

/** The transfer rows of one transaction, newest transaction first. */
export interface TxGroup {
    txHash: string;
    height: number;
    txIndex: number;
    time: string;
    /** The rows of its messages (`msg_index` set), in Scan's order. */
    moves: ScanTransfer[];
    /** Its fee rows, present only when the fee was paid in the token. */
    feeRows: ScanTransfer[];
}

/** A side effect of a row's transaction: the token it paid the actor (`in`) or took (`out`), base units. */
export interface ActivitySideEffect {
    direction: "in" | "out";
    amount: string;
    /** "rewards paid out", "paid out", "received", "sent". */
    label: string;
}

export interface ActivityRow {
    txHash: string;
    height: number;
    time: string;
    tag: ActivityTag;
    /** Other messages in the transaction ("+N"); 0 for none. */
    more: number;
    title: string;
    /** Who did it: the signer once the transaction is read, else the party the rows show. */
    actor: string | null;
    actorLabel: ScanLabel | null;
    /**
     * The token moved by the row's own message, in base units (never negative); null when unknown
     * (a reward program unstake, a holders pool unstake until its transaction is read, a stake of another token).
     */
    amount: string | null;
    /** Whether the actor received the token, sent it, or neither (only moved others'). */
    direction: "in" | "out" | "none";
    /**
     * What else the transaction moved for the actor besides the row's own amount, e.g. the rewards
     * a stake paid out; empty for none (a plain transfer's amount is already its net).
     */
    sideEffects: ActivitySideEffect[];
    /** The fee it paid; null until the transaction is read (unless it paid it in the token). */
    fee: ScanBalance[] | null;
    /** A cross-chain row's other chain, when known. */
    chain: string | null;
    /** The transaction (`/txs/{hash}`) has been read. */
    detailed: boolean;
}

/**
 * The transactions in `transfers` (newest first, as Scan sends them, possibly several pages
 * flattened). With `hasMore`, the last transaction may continue on the next page, so it is
 * held back until that page arrives.
 */
export function groupTransfers(transfers: ScanTransfer[], hasMore: boolean): TxGroup[] {
    const groups = new Map<string, TxGroup>();
    for (const row of transfers) {
        if (!row.tx_hash) continue;
        let group = groups.get(row.tx_hash);
        if (!group) {
            group = {txHash: row.tx_hash, height: row.height, txIndex: row.tx_index, time: row.time, moves: [], feeRows: []};
            groups.set(row.tx_hash, group);
        }
        (row.msg_index === null ? group.feeRows : group.moves).push(row);
    }

    const list = [...groups.values()];
    const lastHash = [...transfers].reverse().find((row) => row.tx_hash)?.tx_hash;
    const complete = hasMore && lastHash ? list.filter((group) => group.txHash !== lastHash) : list;

    return complete.filter((group) => group.moves.length > 0);
}

const isPartyLabel = (label: ScanLabel | null): boolean => !label || (label.kind !== "module" && label.kind !== "ibc_escrow");

/** The party the rows show as acting: the first non-module sender, else the first non-module recipient. */
function partyOf(moves: ScanTransfer[]): {address: string; label: ScanLabel | null} | null {
    for (const row of moves) {
        if (row.sender && isPartyLabel(row.sender_label)) return {address: row.sender, label: row.sender_label};
    }
    for (const row of moves) {
        if (row.recipient && isPartyLabel(row.recipient_label)) return {address: row.recipient, label: row.recipient_label};
    }
    return null;
}

/** The `@type` of each message an authz MsgExec runs, in order. */
function innerTypes(message: ScanTxMessage | undefined): string[] {
    const msgs = message?.body?.msgs;
    if (!Array.isArray(msgs)) return [];

    return msgs
        .map((m) => (m as {"@type"?: unknown})?.["@type"])
        .filter((type): type is string => typeof type === "string");
}

/** The message type the row is tagged by: the first message that moves the token, MsgExec unwrapped. */
function rowType(group: TxGroup, tx: ScanTx | undefined): {typeUrl: string | null; message: ScanTxMessage | undefined} {
    const first = group.moves.reduce((min, row) => (row.msg_index! < min.msg_index! ? row : min));
    const message = tx?.messages.find((m) => m.msg_index === first.msg_index);
    let typeUrl = first.msg_type ?? message?.type_url ?? null;

    // Scan resolves a MsgExec whose messages share one type; mixed ones keep MsgExec's own.
    if (typeUrl === MSG.exec) {
        const inner = innerTypes(message);
        typeUrl = inner[0] ?? null;
        const body = (message?.body?.msgs as Record<string, unknown>[] | undefined)?.[0];
        return {typeUrl, message: message && body ? {...message, type_url: typeUrl ?? message.type_url, body} : message};
    }

    return {typeUrl, message};
}

/** The other chain of a cross-chain row: its escrow account's label, else the transfer Scan matched. */
function chainOf(group: TxGroup, tx: ScanTx | undefined): string | null {
    for (const row of group.moves) {
        for (const label of [row.sender_label, row.recipient_label]) {
            const name = label?.kind === "ibc_escrow" ? /\(([^)]+)\)\s*$/.exec(label.name)?.[1] : undefined;
            if (name) return name;
        }
    }
    const counterparty = tx?.ibc_transfers?.find((t) => t.counterparty)?.counterparty;

    return counterparty?.pretty_name ?? counterparty?.chain_id ?? null;
}

/** The fee: the transaction's fee rows (they carry symbol and exponent), else its fee coins. */
function feeOf(group: TxGroup, tx: ScanTx | undefined): ScanBalance[] | null {
    const source = tx ? tx.transfers.filter((row) => row.msg_index === null) : group.feeRows;
    if (source.length > 0) {
        const byDenom = new Map<string, ScanBalance>();
        for (const row of source) {
            const current = byDenom.get(row.denom);
            byDenom.set(row.denom, current
                ? {...current, amount: new BigNumber(current.amount).plus(row.amount).toFixed()}
                : {denom: row.denom, amount: row.amount, symbol: row.symbol, exponent: row.exponent});
        }
        return [...byDenom.values()];
    }
    if (tx) return tx.fee.map((coin) => ({...coin, symbol: null, exponent: null}));

    return null;
}

/** A pool's "BASE / QUOTE" from its create message, with the symbols the transaction's rows show. */
function poolName(message: ScanTxMessage | undefined, tx: ScanTx | undefined, token: ActivityToken): string | null {
    const base = message?.body?.base;
    const quote = message?.body?.quote;
    if (typeof base !== "string" || typeof quote !== "string") return null;

    const symbolOf = (denom: string) => denom === token.denom
        ? token.symbol
        : tx?.transfers.find((row) => row.denom === denom && row.symbol)?.symbol;
    const [b, q] = [symbolOf(base), symbolOf(quote)];

    return b && q ? `${b} / ${q}` : null;
}

interface TitleInput {
    typeUrl: string | null;
    message: ScanTxMessage | undefined;
    direction: ActivityRow["direction"];
    amountText: string;
    chain: string | null;
    tx: ScanTx | undefined;
    token: ActivityToken;
}

function titleOf({typeUrl, message, direction, amountText, chain, tx, token}: TitleInput): string {
    const where = chain ?? "another chain";
    switch (typeUrl) {
        case MSG.multiSwap:
            return direction === "in" ? `Bought ${token.symbol}` : direction === "out" ? `Sold ${token.symbol}` : `Swapped ${token.symbol}`;
        case MSG.addLiquidity:
            return "Added liquidity";
        case MSG.removeLiquidity:
            return "Removed liquidity";
        case MSG.createLiquidityPool: {
            const pool = poolName(message, tx, token);
            return pool ? `Created the ${pool} pool` : "Created a pool";
        }
        case MSG.createOrder: {
            const side = message?.body?.order_type;
            return side === "buy" || side === "sell" ? `Placed a ${side} order` : "Placed an order";
        }
        case MSG.fillOrders:
            return "Filled orders";
        case MSG.cancelOrder:
            return "Cancelled an order";
        case MSG.joinDenomReward:
            return "Staked in the holders pool";
        case MSG.joinStaking:
            return "Staked in a reward program";
        case MSG.exitDenomReward:
        case MSG.exitStaking:
            return "Started unstaking";
        case MSG.claimDenomRewards:
        case MSG.claimStakingRewards:
            return "Claimed rewards";
        case MSG.createStakingReward:
        case MSG.createDenomReward:
        case MSG.createDenomRewardSchedule:
        case MSG.createTradingReward:
        case MSG.activateTradingReward:
            return "Started a reward program";
        case MSG.updateStakingReward:
        case MSG.updateDenomRewardSchedule:
            return "Extended a reward program";
        case MSG.distributeStakingRewards:
        case MSG.distributeDenomRewards:
            return "Added rewards";
        case MSG.fundBurner:
            return "Sent to the burner";
        case MSG.burn:
            return "Burned";
        case MSG.joinRaffle:
            return "Joined the raffle";
        case MSG.startRaffle:
            return "Started a raffle";
        case MSG.ibcTransfer:
            return `Sent to ${where}`;
        case MSG.ibcRecvPacket:
            return `Received from ${where}`;
        case MSG.ibcAcknowledgement:
        case MSG.ibcTimeout:
        case MSG.ibcTimeoutOnClose:
            return `Returned from ${where}`;
        case MSG.mint:
            return `Minted ${amountText}`;
        default:
            return direction === "in" ? `Received ${amountText}` : `Sent ${amountText}`;
    }
}

/** The stake messages: their own move goes actor → module; anything paid back in them is rewards. */
const STAKE_TYPES: ReadonlySet<string> = new Set([MSG.joinStaking, MSG.joinDenomReward]);
/** The unstake messages: they pay the rewards due, then (with no lock) the stake back. */
const UNSTAKE_TYPES: ReadonlySet<string> = new Set([MSG.exitStaking, MSG.exitDenomReward]);
/** The claim messages: their own move is the rewards paid out, module → actor. */
const CLAIM_TYPES: ReadonlySet<string> = new Set([MSG.claimStakingRewards, MSG.claimDenomRewards]);

/** What the actor got (`in`) and gave (`out`) in some moves; `incoming` holds their incoming moves, in Scan's order. */
interface ActorFlow {
    in: BigNumber;
    out: BigNumber;
    incoming: ScanTransfer[];
}

function flowOf(moves: ScanTransfer[], actor: string | null): ActorFlow {
    const flow: ActorFlow = {in: new BigNumber(0), out: new BigNumber(0), incoming: []};
    if (!actor) return flow;
    for (const row of moves) {
        if (row.recipient === actor) {
            flow.in = flow.in.plus(row.amount);
            flow.incoming.push(row);
        }
        if (row.sender === actor) flow.out = flow.out.plus(row.amount);
    }

    return flow;
}

/** The stake a holders pool exit of the token took out, from its exit event (the transaction read). */
function poolExitAmount(tx: ScanTx | undefined, denom: string): BigNumber | undefined {
    const exit = tx ? exitsOfTx(tx).find((e) => e.kind === "pool" && e.denom === denom) : undefined;
    const amount = exit?.kind === "pool" && exit.amount ? new BigNumber(exit.amount) : undefined;

    return amount?.gt(0) ? amount : undefined;
}

interface RowAmount {
    amount: string | null;
    direction: ActivityRow["direction"];
    sideEffects: ActivitySideEffect[];
}

/** The net in − out of the actor in `moves`; the largest move when the actor only moved others' tokens. */
function netAmount(moves: ScanTransfer[], actor: string | null): Pick<RowAmount, "amount" | "direction"> {
    const flow = flowOf(moves, actor);
    const net = flow.in.minus(flow.out);
    if (!net.isZero()) return {amount: net.abs().toFixed(), direction: net.gt(0) ? "in" : "out"};
    const largest = moves.reduce((max, row) => BigNumber.max(max, row.amount), new BigNumber(0));

    return {amount: largest.toFixed(), direction: "none"};
}

const sideEffect = (direction: ActivitySideEffect["direction"], amount: BigNumber, label: string): ActivitySideEffect[] =>
    amount.gt(0) ? [{direction, amount: amount.toFixed(), label}] : [];

/**
 * The amount a row shows. A plain transfer (or an untyped message) shows the actor's net in − out.
 * A typed row shows its message's own amount: the moves of the messages of its tag, a stake its
 * actor → module move, an unstake the stake it takes out, a claim the rewards paid. What else the
 * transaction paid the actor or took from them (rewards paid out on a stake, other messages) is
 * listed apart, as its side effects.
 */
function rowAmount(group: TxGroup, tx: ScanTx | undefined, actor: string | null, typeUrl: string | null, tag: ActivityTag, token: ActivityToken): RowAmount {
    if (tag === "Transfer") return {...netAmount(group.moves, actor), sideEffects: []};

    const first = group.moves.reduce((min, row) => (row.msg_index! < min.msg_index! ? row : min));
    const ownIndexes = new Set(group.moves
        .filter((row) => row.msg_index === first.msg_index || tagOf(row.msg_type) === tag)
        .map((row) => row.msg_index!));
    const own = group.moves.filter((row) => ownIndexes.has(row.msg_index!));
    const others = group.moves.filter((row) => !ownIndexes.has(row.msg_index!));

    // The other messages' moves: what they paid the actor, by kind, and what they took.
    const otherEffects: ActivitySideEffect[] = [];
    const rewardsIn = flowOf(others.filter((row) => ["Stake", "Unstake", "Claim"].includes(tagOf(row.msg_type))), actor).in;
    const othersFlow = flowOf(others, actor);
    otherEffects.push(
        ...sideEffect("in", rewardsIn, "rewards paid out"),
        ...sideEffect("in", othersFlow.in.minus(rewardsIn), "received"),
        ...sideEffect("out", othersFlow.out, "sent"),
    );

    const ownFlow = flowOf(own, actor);
    if (ownFlow.in.isZero() && ownFlow.out.isZero()) {
        // The actor isn't in its own message's moves (a grantee, a relayer): the largest move.
        return {...netAmount(own, actor), sideEffects: otherEffects};
    }

    if (typeUrl && STAKE_TYPES.has(typeUrl)) {
        // Staking another token (a program paying this one): only its rewards move this token.
        return {
            amount: ownFlow.out.gt(0) ? ownFlow.out.toFixed() : null,
            direction: ownFlow.out.gt(0) ? "out" : "none",
            sideEffects: [...sideEffect("in", ownFlow.in, "rewards paid out"), ...otherEffects],
        };
    }

    if (typeUrl && CLAIM_TYPES.has(typeUrl)) {
        return {
            amount: ownFlow.in.toFixed(),
            direction: ownFlow.in.gt(0) ? "in" : "none",
            sideEffects: [...sideEffect("out", ownFlow.out, "sent"), ...otherEffects],
        };
    }

    if (typeUrl && UNSTAKE_TYPES.has(typeUrl)) {
        // The rewards due are paid first; with no lock the stake comes back last, at its exit amount.
        // A reward program's exit has no amount on chain, so what it paid can't be told apart.
        const staked = typeUrl === MSG.exitDenomReward ? poolExitAmount(tx, token.denom) : undefined;
        if (!staked) {
            return {amount: null, direction: "none", sideEffects: [...sideEffect("in", ownFlow.in, "paid out"), ...otherEffects]};
        }
        // Limit: the transaction doesn't say whether the pool has a lock, so a locked exit whose
        // rewards happen to equal the stake exactly would read that payout as the stake coming back.
        const returned = [...ownFlow.incoming].reverse().find((row) => staked.eq(row.amount));
        const rewards = returned ? ownFlow.in.minus(returned.amount) : ownFlow.in;

        return {
            amount: staked.toFixed(),
            direction: returned ? "in" : "none",
            sideEffects: [...sideEffect("in", rewards, "rewards paid out"), ...otherEffects],
        };
    }

    return {...netAmount(own, actor), sideEffects: otherEffects};
}

/** One line per direction and label: the same kind of side effect from several messages, summed. */
function mergeEffects(effects: ActivitySideEffect[]): ActivitySideEffect[] {
    const merged = new Map<string, ActivitySideEffect>();
    for (const effect of effects) {
        const key = `${effect.direction}-${effect.label}`;
        const current = merged.get(key);
        merged.set(key, current ? {...current, amount: new BigNumber(current.amount).plus(effect.amount).toFixed()} : effect);
    }

    return [...merged.values()];
}

/** One transaction's row; `tx` is its `/txs/{hash}` answer once read. */
export function activityRow(group: TxGroup, tx: ScanTx | undefined, token: ActivityToken): ActivityRow {
    const party = tx?.signer ? {address: tx.signer, label: null} : partyOf(group.moves);
    const actor = party?.address ?? null;

    const {typeUrl, message} = rowType(group, tx);
    const tag = tagOf(typeUrl);
    const {amount, direction, sideEffects: effects} = rowAmount(group, tx, actor, typeUrl, tag, token);
    const sideEffects = mergeEffects(effects);
    const chain = tag === "Cross-chain" ? chainOf(group, tx) : null;
    const messages = tx ? tx.msg_count : new Set(group.moves.map((row) => row.msg_index)).size;
    const amountText = `${formatUnits(amount ?? "0", token.exponent)} ${token.symbol}`;

    return {
        txHash: group.txHash,
        height: group.height,
        time: group.time,
        tag,
        more: Math.max(messages - 1, 0),
        title: titleOf({typeUrl, message, direction, amountText, chain, tx, token}),
        actor,
        actorLabel: party?.label ?? null,
        amount,
        direction,
        sideEffects,
        fee: feeOf(group, tx),
        chain,
        detailed: Boolean(tx),
    };
}

/** The rows of the transfers loaded so far; `txs` holds the transactions read so far, by hash. */
export function activityRows(
    transfers: ScanTransfer[],
    {hasMore, txs, token}: {hasMore: boolean; txs: ReadonlyMap<string, ScanTx>; token: ActivityToken},
): ActivityRow[] {
    return groupTransfers(transfers, hasMore).map((group) => activityRow(group, txs.get(group.txHash), token));
}
