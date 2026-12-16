import type {EncodeObject} from "@bze/bzejs/types";
import type {
    MsgBlockDenom, MsgCloseChannel, MsgDisableMessages, MsgHaltChain, MsgHaltTradingDenoms, MsgPauseAutomation, MsgTightenRateLimit,
} from "@bze/bzejs/bze/guardian/v1/tx";

// The x/guardian messages the guardian signs, one builder per message. Each
// mirrors the chain's stateless checks (ValidateBasic), so a form refuses what
// the chain would always refuse before the wallet opens. What depends on the
// chain's state (already closed, blocked, paused or disabled) is only a warning:
// the page's state may be up to a minute old or fail open, and it must never
// stop the guardian from acting again right after governance undid something.
// The simulation is what decides; it also catches what only the chain knows (a
// channel or denom that does not exist, a message type the router does not know).

export const GUARDIAN_MSG = {
    closeChannel: "/bze.guardian.v1.MsgCloseChannel",
    blockDenom: "/bze.guardian.v1.MsgBlockDenom",
    tightenRateLimit: "/bze.guardian.v1.MsgTightenRateLimit",
    haltTradingDenoms: "/bze.guardian.v1.MsgHaltTradingDenoms",
    pauseAutomation: "/bze.guardian.v1.MsgPauseAutomation",
    disableMessages: "/bze.guardian.v1.MsgDisableMessages",
    haltChain: "/bze.guardian.v1.MsgHaltChain",
} as const;

/** `warnings`: what the page's (possibly stale) state says the chain may refuse; shown on the review, never blocking. */
export type Built = {ok: true; msg: EncodeObject; warnings: string[]} | {ok: false; error: string};

const refuse = (error: string): Built => ({ok: false, error});
const built = (typeUrl: string, value: object, warnings: string[] = []): Built => ({ok: true, msg: {typeUrl, value}, warnings});

const STALE = "The chain refuses it if that is still true; the simulation will tell.";

const NO_SIGNER = "Connect the guardian wallet first.";

/** sdk.ValidateDenom: a letter, then 2 to 127 of letters, digits and / : . _ - */
const DENOM = /^[a-zA-Z][a-zA-Z0-9/:._-]{2,127}$/;
export const isValidDenom = (denom: string): boolean => DENOM.test(denom);

const UINT64_MAX = BigInt("18446744073709551615");

/**
 * x/guardian's ValidateChannelID (CloseChannel): `channel-<n>` exactly as ibc-go
 * writes it, so no leading zeros and n fits in a uint64.
 */
export function isCanonicalChannelId(channelId: string): boolean {
    const match = /^channel-(0|[1-9][0-9]*)$/.exec(channelId);
    return !!match && BigInt(match[1]) <= UINT64_MAX;
}

/** ibc-go's ChannelIdentifierValidator (TightenRateLimit): 8 to 64 of letters, digits and . _ + - # [ ] < > */
export const isChannelIdentifier = (channelId: string): boolean => /^[a-zA-Z0-9._+\-#[\]<>]{8,64}$/.test(channelId);

/** Rate-limit quotas are whole percents from 0 to 100. */
export const MAX_PERCENT = 100;

/** A whole percent from 0 to 100, written the way the chain reads it ("05" → "5"); undefined otherwise. */
export function parsePercent(input: string): string | undefined {
    const trimmed = input.trim();
    if (!/^[0-9]{1,3}$/.test(trimmed)) return undefined;
    const value = Number(trimmed);
    return value <= MAX_PERCENT ? String(value) : undefined;
}

/** Splits a typed list on commas, spaces and new lines. */
export const splitList = (input: string): string[] => input.split(/[\s,]+/).filter((s) => s !== "");

// --- 1. Close a channel ---------------------------------------------------

export interface CloseChannelInput {
    channelId: string;
}

export function buildCloseChannel(signer: string, input: CloseChannelInput, state: {closedChannels: string[]}): Built {
    if (!signer) return refuse(NO_SIGNER);
    const channelId = input.channelId.trim();
    if (!channelId) return refuse("Pick or type a channel.");
    if (!isCanonicalChannelId(channelId)) return refuse(`${channelId} is not a channel id. Write it like channel-3 (no leading zeros).`);
    const warnings = state.closedChannels.includes(channelId) ? [`${channelId} looks closed already. ${STALE}`] : [];
    const value: MsgCloseChannel = {signer, channelId};
    return built(GUARDIAN_MSG.closeChannel, value, warnings);
}

// --- 2. Block a denom -----------------------------------------------------

export interface BlockDenomInput {
    denom: string;
}

export function buildBlockDenom(signer: string, input: BlockDenomInput, state: {blockedDenoms: string[]}): Built {
    if (!signer) return refuse(NO_SIGNER);
    const denom = input.denom.trim();
    if (!denom) return refuse("Pick or type a denom.");
    if (!isValidDenom(denom)) return refuse(`${denom} is not a valid denom.`);
    const warnings = state.blockedDenoms.includes(denom) ? [`${denom} looks blocked already. ${STALE}`] : [];
    const value: MsgBlockDenom = {signer, denom};
    return built(GUARDIAN_MSG.blockDenom, value, warnings);
}

// --- 3. Tighten a rate limit ----------------------------------------------

export interface TightenRateLimitInput {
    denom: string;
    channelId: string;
    maxPercentSend: string;
    maxPercentRecv: string;
}

/** The limit's current quotas, when they could be read. Each new quota must be at most the current one. */
export interface CurrentQuota {
    maxPercentSend: string;
    maxPercentRecv: string;
}

export function buildTightenRateLimit(signer: string, input: TightenRateLimitInput, current?: CurrentQuota): Built {
    if (!signer) return refuse(NO_SIGNER);
    const denom = input.denom.trim();
    const channelId = input.channelId.trim();
    if (!denom) return refuse("Pick or type the limit's denom.");
    if (!isChannelIdentifier(channelId)) return refuse("Pick or type the limit's channel, like channel-3.");
    const send = parsePercent(input.maxPercentSend);
    const recv = parsePercent(input.maxPercentRecv);
    if (send === undefined) return refuse("Outgoing: enter a whole percent from 0 to 100.");
    if (recv === undefined) return refuse("Incoming: enter a whole percent from 0 to 100.");
    if (current) {
        if (Number(send) > Number(current.maxPercentSend)) return refuse(`Outgoing can only go down: it is ${current.maxPercentSend}% now.`);
        if (Number(recv) > Number(current.maxPercentRecv)) return refuse(`Incoming can only go down: it is ${current.maxPercentRecv}% now.`);
    }
    // Both quotas are always sent, 0 included: the chain refuses an unset one.
    const value: MsgTightenRateLimit = {signer, denom, channelId, maxPercentSend: send, maxPercentRecv: recv};
    return built(GUARDIAN_MSG.tightenRateLimit, value);
}

// --- 4. Halt trading denoms -----------------------------------------------

/** tradebin's MaxDenomsPerHaltMsg. */
export const MAX_HALT_DENOMS = 1000;

export interface HaltTradingDenomsInput {
    denoms: string[];
}

export function buildHaltTradingDenoms(signer: string, input: HaltTradingDenomsInput, state: {nativeDenom: string}): Built {
    if (!signer) return refuse(NO_SIGNER);
    const denoms = input.denoms.map((d) => d.trim()).filter((d) => d !== "");
    if (denoms.length === 0) return refuse("Pick or type at least one denom.");
    if (denoms.length > MAX_HALT_DENOMS) return refuse(`At most ${MAX_HALT_DENOMS} denoms in one transaction.`);
    const seen = new Set<string>();
    for (const denom of denoms) {
        if (!isValidDenom(denom)) return refuse(`${denom} is not a valid denom.`);
        if (denom === state.nativeDenom) return refuse(`The native denom ${denom} cannot be halted.`);
        if (seen.has(denom)) return refuse(`${denom} is listed twice.`);
        seen.add(denom);
    }
    const value: MsgHaltTradingDenoms = {signer, denoms};
    return built(GUARDIAN_MSG.haltTradingDenoms, value);
}

// --- 5. Pause automation --------------------------------------------------

export function buildPauseAutomation(signer: string, state: {automationPaused: boolean}): Built {
    if (!signer) return refuse(NO_SIGNER);
    const warnings = state.automationPaused ? [`The automation looks paused already. ${STALE}`] : [];
    const value: MsgPauseAutomation = {signer};
    return built(GUARDIAN_MSG.pauseAutomation, value, warnings);
}

// --- 6. Disable message types ---------------------------------------------

/** x/guardian's MaxDisableMessages. */
export const MAX_DISABLE_MESSAGES = 100;

// x/guardian's IsProtectedMsgTypeURL: what can never be disabled, so governance
// and the guardian can never be locked out.
const PROTECTED_PREFIXES = ["/cosmos.gov.", "/cosmos.circuit.", "/cosmos.upgrade.", "/bze.guardian."];
const PROTECTED_URLS = new Set(["/bze.dao.MsgSubmitProposal", "/bze.dao.MsgVote", "/bze.dao.MsgSettleProposal"]);

export const isProtectedMsgTypeUrl = (typeUrl: string): boolean =>
    PROTECTED_URLS.has(typeUrl) || PROTECTED_PREFIXES.some((prefix) => typeUrl.startsWith(prefix));

// Governance-only messages the apps know only to pack them in an undo proposal: no wallet sends
// them, and disabling one would only make that proposal fail. Still allowed when typed.
const GOVERNANCE_ONLY = new Set(["/bze.tradebin.MsgUnhaltDenoms", "/ratelimit.v1.MsgUpdateRateLimit"]);

/** The type URLs the picker offers: known to the apps, not protected and not governance-only. */
export function disableableTypeUrls(known: string[]): string[] {
    return [...new Set(known)].filter((url) => !isProtectedMsgTypeUrl(url) && !GOVERNANCE_ONLY.has(url)).sort();
}

export interface DisableMessagesInput {
    typeUrls: string[];
}

export function buildDisableMessages(signer: string, input: DisableMessagesInput, state: {disabledMessages: string[]}): Built {
    if (!signer) return refuse(NO_SIGNER);
    const urls = input.typeUrls.map((u) => u.trim()).filter((u) => u !== "");
    if (urls.length === 0) return refuse("Pick or type at least one message type.");
    if (urls.length > MAX_DISABLE_MESSAGES) return refuse(`At most ${MAX_DISABLE_MESSAGES} message types in one transaction.`);
    const seen = new Set<string>();
    for (const url of urls) {
        if (!url.startsWith("/") || url.length === 1) return refuse(`${url} is not a type URL. Write it like /bze.tradebin.MsgMultiSwap.`);
        if (seen.has(url)) return refuse(`${url} is listed twice.`);
        seen.add(url);
        if (isProtectedMsgTypeUrl(url)) return refuse(`${url} can never be disabled: governance and the guardian need it.`);
    }
    // One type that is still disabled refuses the whole message on chain.
    const off = urls.filter((url) => state.disabledMessages.includes(url));
    const warnings = off.length > 0 ? [`${off.join(", ")} ${off.length === 1 ? "looks" : "look"} disabled already. ${STALE}`] : [];
    const value: MsgDisableMessages = {signer, msgTypeUrls: urls};
    return built(GUARDIAN_MSG.disableMessages, value, warnings);
}

// --- 7. Halt the chain ----------------------------------------------------

/** x/guardian's MaxHaltReasonLength, in bytes. */
export const MAX_HALT_REASON_BYTES = 256;

export const byteLength = (text: string): number => new TextEncoder().encode(text).length;

export interface HaltChainInput {
    reason: string;
    /** The chain id, typed by hand. */
    confirmation: string;
}

export function buildHaltChain(signer: string, input: HaltChainInput, state: {chainId: string}): Built {
    if (!signer) return refuse(NO_SIGNER);
    const reason = input.reason.trim();
    if (!reason) return refuse("Give a reason: it is published in the chain's event.");
    const bytes = byteLength(reason);
    if (bytes > MAX_HALT_REASON_BYTES) return refuse(`The reason is ${bytes} bytes; at most ${MAX_HALT_REASON_BYTES}.`);
    if (input.confirmation !== state.chainId) return refuse(`Type the chain id ${state.chainId} exactly to confirm.`);
    const value: MsgHaltChain = {signer, reason};
    return built(GUARDIAN_MSG.haltChain, value);
}
