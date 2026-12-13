import BigNumber from "bignumber.js";
import {packDaoMsgs, type GovParams} from "@bze/bze-ui-kit";
import type {EncodeObject} from "@bze/bzejs/types";
import type {MsgReopenChannel, MsgResumeAutomation, MsgUnblockDenom} from "@bze/bzejs/bze/guardian/v1/tx";
import type {MsgUnhaltDenoms} from "@bze/bzejs/bze/tradebin/tx";
import type {MsgResetCircuitBreaker} from "@bze/bzejs/cosmos/circuit/v1/tx";
import type {MsgSubmitProposal} from "@bze/bzejs/cosmos/gov/v1/tx";
import type {MsgUpdateRateLimit} from "@bze/bzejs/ratelimit/v1/tx";
import type {GuardianState, RateLimitQuota} from "@/query/guardian";
import {isValidDenom, parsePercent, type Built} from "./messages";

// The governance proposal that undoes guardian actions: one x/gov v1
// MsgSubmitProposal whose messages are signed by the gov module account. Any
// wallet may submit it. Submitting does not run the messages: the chain runs
// them only when the proposal passes, all of them or none, so a message that
// fails then (a channel that is no longer closed, a type that is no longer
// disabled) fails the whole proposal. The simulation cannot see that; the
// page's state is the only warning there is.
//
// MsgHaltChain has no undo here: the halt hits at the next block, before any
// proposal could be voted on.

export const UNDO_MSG = {
    resetCircuitBreaker: "/cosmos.circuit.v1.MsgResetCircuitBreaker",
    unblockDenom: "/bze.guardian.v1.MsgUnblockDenom",
    reopenChannel: "/bze.guardian.v1.MsgReopenChannel",
    resumeAutomation: "/bze.guardian.v1.MsgResumeAutomation",
    unhaltDenoms: "/bze.tradebin.MsgUnhaltDenoms",
    updateRateLimit: "/ratelimit.v1.MsgUpdateRateLimit",
} as const;

export const GOV_SUBMIT_PROPOSAL = "/cosmos.gov.v1.MsgSubmitProposal";

/** x/gov's MaxMetadataLen (also the title limit), and the summary's 40 times that, in bytes. */
export const MAX_TITLE_BYTES = 255;
export const MAX_METADATA_BYTES = 255;
export const MAX_SUMMARY_BYTES = 40 * 255;

/** tradebin's limit of denoms in one MsgUnhaltDenoms. */
export const MAX_UNHALT_DENOMS = 1000;

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

const refuse = (error: string): {ok: false; error: string} => ({ok: false, error});

/** What ratelimit's MsgUpdateRateLimit does besides setting the quotas. */
export const RATE_LIMIT_RESET = "Setting a rate limit again also resets its counted inflow and outflow to zero.";

const AT_EXECUTION = "If that is so when the proposal passes, the whole proposal fails and nothing in it applies.";

/** A rate limit the proposal sets again, with the quotas typed for it. */
export interface RateLimitUpdate {
    denom: string;
    channelId: string;
    send: string;
    recv: string;
}

/** What the proposer ticked. */
export interface UndoSelection {
    enableMessages: string[];
    unblockDenoms: string[];
    reopenChannels: string[];
    resumeAutomation: boolean;
    unhaltDenoms: string[];
    rateLimits: RateLimitUpdate[];
}

export const EMPTY_SELECTION: UndoSelection = {
    enableMessages: [], unblockDenoms: [], reopenChannels: [], resumeAutomation: false, unhaltDenoms: [], rateLimits: [],
};

export const rateLimitKey = (l: {denom: string; channelId: string}): string => `${l.channelId}|${l.denom}`;

/** Whether anything is ticked. */
export const isEmptySelection = (s: UndoSelection): boolean =>
    s.enableMessages.length + s.unblockDenoms.length + s.reopenChannels.length + s.unhaltDenoms.length + s.rateLimits.length === 0 && !s.resumeAutomation;

/** The selection without what the state no longer lists (after a reload): only what is in effect is offered. */
export function keepInEffect(s: UndoSelection, state: GuardianState, limits: RateLimitQuota[]): UndoSelection {
    const keys = new Set(limits.map(rateLimitKey));
    return {
        enableMessages: s.enableMessages.filter((u) => state.disabledMessages.includes(u)),
        unblockDenoms: s.unblockDenoms.filter((d) => state.blockedDenoms.includes(d)),
        reopenChannels: s.reopenChannels.filter((c) => state.closedChannels.includes(c)),
        resumeAutomation: s.resumeAutomation && state.automationPaused,
        unhaltDenoms: s.unhaltDenoms.filter((d) => state.haltedDenoms.includes(d)),
        rateLimits: s.rateLimits.filter((l) => keys.has(rateLimitKey(l))),
    };
}

const duplicates = (list: string[]): string[] => [...new Set(list.filter((v, i) => list.indexOf(v) !== i))];

export type BuiltMsgs = {ok: true; msgs: EncodeObject[]; warnings: string[]} | {ok: false; error: string};

/**
 * The undo messages, signed by `authority` (the gov module account), in the order the chain runs them:
 * message types are re-enabled first, so the messages after them are not refused by the circuit breaker.
 */
export function buildUndoMessages(authority: string, s: UndoSelection, state: GuardianState, limits: RateLimitQuota[]): BuiltMsgs {
    if (!authority) return refuse("The governance module address could not be read, so the messages have no signer. Try again.");
    if (isEmptySelection(s)) return refuse("Tick at least one thing to undo.");

    const msgs: EncodeObject[] = [];
    const warnings: string[] = [];
    const gone = (what: string, items: string[]) => {
        if (items.length > 0) warnings.push(`${items.join(", ")} ${items.length === 1 ? "no longer looks" : "no longer look"} ${what}. ${AT_EXECUTION}`);
    };

    if (s.enableMessages.length > 0) {
        const dup = duplicates(s.enableMessages);
        if (dup.length > 0) return refuse(`${dup.join(", ")} is listed twice.`);
        gone("disabled", s.enableMessages.filter((u) => !state.disabledMessages.includes(u)));
        const value: MsgResetCircuitBreaker = {authority, msgTypeUrls: s.enableMessages};
        msgs.push({typeUrl: UNDO_MSG.resetCircuitBreaker, value});
    }

    for (const denom of s.unblockDenoms) {
        if (!isValidDenom(denom)) return refuse(`${denom} is not a valid denom.`);
        const value: MsgUnblockDenom = {authority, denom};
        msgs.push({typeUrl: UNDO_MSG.unblockDenom, value});
    }
    gone("blocked", s.unblockDenoms.filter((d) => !state.blockedDenoms.includes(d)));

    for (const channelId of s.reopenChannels) {
        const value: MsgReopenChannel = {authority, channelId};
        msgs.push({typeUrl: UNDO_MSG.reopenChannel, value});
    }
    gone("closed", s.reopenChannels.filter((c) => !state.closedChannels.includes(c)));

    if (s.resumeAutomation) {
        if (!state.automationPaused) warnings.push(`Fee conversion and burning no longer look paused. ${AT_EXECUTION}`);
        const value: MsgResumeAutomation = {authority};
        msgs.push({typeUrl: UNDO_MSG.resumeAutomation, value});
    }

    if (s.unhaltDenoms.length > 0) {
        if (s.unhaltDenoms.length > MAX_UNHALT_DENOMS) return refuse(`At most ${MAX_UNHALT_DENOMS} tokens in one message.`);
        const bad = s.unhaltDenoms.find((d) => !isValidDenom(d));
        if (bad) return refuse(`${bad} is not a valid denom.`);
        const dup = duplicates(s.unhaltDenoms);
        if (dup.length > 0) return refuse(`${dup.join(", ")} is listed twice.`);
        // tradebin skips a denom that is not halted: no failure, only nothing to do
        const value: MsgUnhaltDenoms = {authority, denoms: s.unhaltDenoms};
        msgs.push({typeUrl: UNDO_MSG.unhaltDenoms, value});
    }

    for (const update of s.rateLimits) {
        const name = `${update.denom} on ${update.channelId}`;
        const current = limits.find((l) => rateLimitKey(l) === rateLimitKey(update));
        if (!current) return refuse(`The rate limit for ${name} is no longer listed. Read the state again.`);
        const send = parsePercent(update.send);
        const recv = parsePercent(update.recv);
        if (send === undefined || recv === undefined) return refuse(`The quotas for ${name} must be whole percents from 0 to 100.`);
        if (send === "0" && recv === "0") return refuse(`At least one quota for ${name} must be above 0 %.`);
        if (send === current.maxPercentSend && recv === current.maxPercentRecv) return refuse(`The quotas for ${name} are what they are now: change one or untick it.`);
        if (!/^[1-9][0-9]*$/.test(current.durationHours)) return refuse(`The window of the rate limit for ${name} could not be read.`);
        // every other field of the limit stays as it is on chain
        const value: MsgUpdateRateLimit = {
            authority, denom: current.denom, channelOrClientId: current.channelId,
            maxPercentSend: send, maxPercentRecv: recv, durationHours: BigInt(current.durationHours),
        };
        msgs.push({typeUrl: UNDO_MSG.updateRateLimit, value});
    }

    if (s.rateLimits.length > 0) warnings.push(RATE_LIMIT_RESET);

    // a message type that stays disabled refuses its own message when the proposal runs
    const used = [...new Set(msgs.map((m) => m.typeUrl))];
    const blocked = used.filter((u) => state.disabledMessages.includes(u) && !s.enableMessages.includes(u));
    if (blocked.length > 0) {
        warnings.push(`${blocked.join(", ")} ${blocked.length === 1 ? "is" : "are"} disabled: tick ${blocked.length === 1 ? "it" : "them"} under message types too, or the proposal fails when it runs.`);
    }
    return {ok: true, msgs, warnings};
}

/** What x/gov asks of a deposit, in the native denom's micro-units. */
export interface DepositRules {
    denom: string;
    /** The deposit that starts the vote. */
    minDeposit: string;
    expeditedMinDeposit: string;
    /** The share of the min deposit needed to submit at all ("0.25"). */
    minInitialRatio: string;
    /** The share of the min deposit any single deposit must reach, the initial one included ("0.01"). */
    minDepositRatio: string;
    /** The gov params allow expedited proposals. */
    expeditedAllowed: boolean;
    /** Why the page cannot build the deposit (a min deposit in more than one coin); the builder refuses then. */
    unsupported?: string;
}

const amountIn = (coins: {denom: string; amount: string}[] | undefined, denom: string): string =>
    coins?.find((c) => c.denom === denom)?.amount ?? "0";

/** The deposit rules from the gov params, for the deposit denom (the first min_deposit coin, else the native denom). */
export function depositRules(params: GovParams, nativeDenom: string): DepositRules {
    const denom = params.min_deposit?.[0]?.denom ?? nativeDenom;
    const expedited = amountIn(params.expedited_min_deposit, denom);
    const multi = (params.min_deposit?.length ?? 0) > 1 || (params.expedited_min_deposit?.length ?? 0) > 1;
    return {
        denom,
        minDeposit: amountIn(params.min_deposit, denom),
        expeditedMinDeposit: expedited,
        minInitialRatio: params.min_initial_deposit_ratio || "0",
        minDepositRatio: params.min_deposit_ratio || "0",
        expeditedAllowed: !!params.expedited_voting_period && new BigNumber(expedited).gt(0),
        ...(multi ? {unsupported: "The gov params ask for a deposit in more than one coin; this page only builds a deposit in one. Submit the proposal another way."} : {}),
    };
}

/** The deposit that starts the vote at once. */
export const fullDeposit = (rules: DepositRules, expedited: boolean): string => (expedited ? rules.expeditedMinDeposit : rules.minDeposit);

/**
 * The least x/gov takes to submit: the larger of min deposit × min_initial_deposit_ratio, rounded half to
 * even (LegacyDec.RoundInt), and min deposit × min_deposit_ratio, truncated (AddDeposit's check of any deposit).
 */
export function requiredInitialDeposit(rules: DepositRules, expedited: boolean): string {
    const full = new BigNumber(fullDeposit(rules, expedited));
    const initial = full.times(rules.minInitialRatio).integerValue(BigNumber.ROUND_HALF_EVEN);
    const any = full.times(rules.minDepositRatio).integerValue(BigNumber.ROUND_DOWN);
    return BigNumber.max(initial, any).toFixed(0);
}

export interface ProposalInput {
    title: string;
    summary: string;
    metadata: string;
    /** In display units of the deposit denom. */
    deposit: string;
    expedited: boolean;
}

export interface DepositUnit {
    denom: string;
    decimals: number;
    ticker: string;
}

/** A display amount in micro-units, or undefined when it is not a plain non-negative number with at most `decimals` places. */
export function toMicro(amount: string, decimals: number): string | undefined {
    const trimmed = amount.trim();
    if (!/^[0-9]+(\.[0-9]+)?$/.test(trimmed)) return undefined;
    const places = trimmed.split(".")[1]?.length ?? 0;
    if (places > decimals) return undefined;
    return new BigNumber(trimmed).shiftedBy(decimals).toFixed(0);
}

/** Micro-units as a display amount. */
export const fromMicro = (amount: string, decimals: number): string => new BigNumber(amount).shiftedBy(-decimals).toFixed();

/** gov's check: metadata that is JSON with a title or summary must repeat the proposal's own. */
function metadataMismatch(metadata: string, title: string, summary: string): string | undefined {
    let parsed: unknown;
    try {
        parsed = JSON.parse(metadata);
    } catch {
        return undefined;
    }
    if (parsed === null || typeof parsed !== "object") return undefined;
    const m = parsed as {title?: unknown; summary?: unknown};
    if (typeof m.title === "string" && m.title !== title) return "The metadata's title must be the proposal's title.";
    if (typeof m.summary === "string" && m.summary !== summary) return "The metadata's summary must be the proposal's summary.";
    return undefined;
}

/**
 * The proposal: `msgs` packed as the gov module account's messages, the proposer's deposit and texts.
 * `rules` is undefined when the gov params could not be read; the chain then checks the deposit alone.
 */
export function buildGovProposal(proposer: string, msgs: EncodeObject[], input: ProposalInput, unit: DepositUnit, rules: DepositRules | undefined): Built {
    if (!proposer) return refuse("Connect your wallet first.");
    if (msgs.length === 0) return refuse("Tick at least one thing to undo.");
    const title = input.title.trim();
    const summary = input.summary.trim();
    const metadata = input.metadata.trim();
    if (!title) return refuse("Write a title.");
    if (byteLength(title) > MAX_TITLE_BYTES) return refuse(`The title is too long: at most ${MAX_TITLE_BYTES} bytes.`);
    if (!summary) return refuse("Write a summary.");
    if (byteLength(summary) > MAX_SUMMARY_BYTES) return refuse(`The summary is too long: at most ${MAX_SUMMARY_BYTES} bytes.`);
    if (byteLength(metadata) > MAX_METADATA_BYTES) return refuse(`The metadata is too long: at most ${MAX_METADATA_BYTES} bytes.`);
    const mismatch = metadataMismatch(metadata, title, summary);
    if (mismatch) return refuse(mismatch);

    const micro = toMicro(input.deposit === "" ? "0" : input.deposit, unit.decimals);
    if (micro === undefined) return refuse(`The deposit must be an amount of ${unit.ticker} with at most ${unit.decimals} decimals.`);
    const denom = rules?.denom ?? unit.denom;
    const warnings: string[] = [];
    if (rules) {
        if (rules.unsupported) return refuse(rules.unsupported);
        if (input.expedited && !rules.expeditedAllowed) return refuse("The gov params do not allow expedited proposals.");
        const required = requiredInitialDeposit(rules, input.expedited);
        if (new BigNumber(micro).lt(required)) {
            return refuse(`The chain needs a deposit of at least ${fromMicro(required, unit.decimals)} ${unit.ticker} to take the proposal.`);
        }
        const full = fullDeposit(rules, input.expedited);
        if (new BigNumber(micro).lt(full)) {
            warnings.push(`The vote starts only once the deposits reach ${fromMicro(full, unit.decimals)} ${unit.ticker}; until then the proposal waits in its deposit period.`);
        }
    } else {
        warnings.push("The gov params could not be read: the chain checks the deposit.");
    }

    const value: MsgSubmitProposal = {
        messages: packDaoMsgs(msgs),
        // no coin at all for no deposit: a zero coin is not a valid deposit
        initialDeposit: new BigNumber(micro).gt(0) ? [{denom, amount: micro}] : [],
        proposer,
        metadata,
        title,
        summary,
        expedited: input.expedited,
    };
    return {ok: true, msg: {typeUrl: GOV_SUBMIT_PROPOSAL, value}, warnings};
}

/** A summary that lists the selection, for the form to start from. */
export function defaultSummary(s: UndoSelection): string {
    const lines: string[] = [];
    if (s.enableMessages.length > 0) lines.push(`- Re-enable ${s.enableMessages.join(", ")}`);
    for (const d of s.unblockDenoms) lines.push(`- Unblock ${d} for IBC transfers`);
    for (const c of s.reopenChannels) lines.push(`- Reopen transfers on ${c}`);
    if (s.resumeAutomation) lines.push("- Resume fee conversion and burning");
    if (s.unhaltDenoms.length > 0) lines.push(`- Resume trading of ${s.unhaltDenoms.join(", ")} on the DEX`);
    for (const l of s.rateLimits) lines.push(`- Set the rate limit of ${l.denom} on ${l.channelId} to ${l.send.trim()}% out / ${l.recv.trim()}% in`);
    if (s.rateLimits.length > 0) lines.push("", RATE_LIMIT_RESET);
    return lines.length === 0 ? "" : `Undo the guardian's emergency actions:\n\n${lines.join("\n")}`;
}

interface EventAttribute {
    key?: unknown;
    value?: unknown;
}

const decodeBase64 = (text: string): string | null => {
    try {
        return typeof atob === "function" ? atob(text) : null;
    } catch {
        return null;
    }
};

/** An event attribute's key and value, plain or base64 (older nodes encode both). */
function attribute(a: EventAttribute): {key: string; value: string} | null {
    if (typeof a?.key !== "string" || typeof a.value !== "string") return null;
    if (a.key === "proposal_id" || a.key === "voting_period_start") return {key: a.key, value: a.value};
    const key = decodeBase64(a.key);
    return key === null ? null : {key, value: decodeBase64(a.value) ?? a.value};
}

/** The new proposal from a submit transaction's `submit_proposal` events; `voting` when the deposit started the vote. */
export function submittedProposal(response: object | null | undefined): {id: string; voting: boolean} | null {
    const events: unknown = (response as {events?: unknown} | null | undefined)?.events;
    if (!Array.isArray(events)) return null;
    let id: string | null = null;
    let votingId: string | null = null;
    for (const event of events as {type?: unknown; attributes?: unknown}[]) {
        if (event?.type !== "submit_proposal" || !Array.isArray(event.attributes)) continue;
        for (const raw of event.attributes as EventAttribute[]) {
            const a = attribute(raw);
            if (!a || !/^\d+$/.test(a.value)) continue;
            if (a.key === "proposal_id") id = a.value;
            if (a.key === "voting_period_start") votingId = a.value;
        }
    }
    const found = id ?? votingId;
    return found ? {id: found, voting: votingId === found} : null;
}
