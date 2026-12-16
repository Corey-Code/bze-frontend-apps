import {encodeMsgValue, type TxFailureDetails} from "@bze/bze-ui-kit";
import type {EncodeObject, StdFee} from "@bze/bzejs/types";
import {GUARDIAN_MSG} from "./messages";
import {GOV_SUBMIT_PROPOSAL} from "./undo";

// What a failed guardian transaction means, and the fee to sign without a
// simulation when no node could run one.

export type FailureKind =
    /** The wallet cannot pay the fee: signing, simulated or not, fails the same way. */
    | "no-funds"
    /** The simulation ran and the chain refused the message (an ABCI error): signing would only burn the fee. */
    | "refused"
    /** The simulation could not run (no node answered, a timeout, an odd answer): the message may be fine. */
    | "unreachable"
    /** Stopped before anything was built (no wallet, no signing client, a paused message). */
    | "blocked"
    /** Rejected in the wallet. */
    | "rejected"
    /** The wallet failed to sign, or the node refused the signed transaction before it got a hash. */
    | "not-sent"
    /** Broadcast with a hash, outcome unknown: a timeout or the node went away. It may have landed. */
    | "unknown"
    /** Included in a block and refused by the chain. Nothing changed. */
    | "chain-refused";

// interchainjs' AbciError: "ABCI query failed (code N): <log>"; the SDK's own wording as a fallback.
const ABCI_REFUSAL = /ABCI query failed \(code \d+\)|codespace|failed to execute message/i;
const WALLET_REJECTION = /reject|denied|declined|cancel/i;

// A message that fails for lack of funds (a proposal's deposit) is not about the fee.
const MESSAGE_FAILURE = /failed to execute message/i;
const COIN = String.raw`(\d+)([a-zA-Z](?:[\w/.-]*\w)?)`;
const SHORT_BALANCE = new RegExp(String.raw`spendable balance\s+(?:${COIN}\s+)?is smaller than\s+${COIN}`);

export interface FeeShortfall {
    /** What the wallet holds of the fee token, when the chain says it. */
    have?: {amount: string; denom: string};
    /** What the refused transaction asked for. In a simulation this is not the final fee. */
    need?: {amount: string; denom: string};
}

/** The chain's "the wallet cannot pay this fee", or null for any other error. */
export function feeShortfall(log: string): FeeShortfall | null {
    if (MESSAGE_FAILURE.test(log)) return null;
    const match = SHORT_BALANCE.exec(log);
    if (!match) return /insufficient funds/i.test(log) ? {} : null;
    const [, haveAmount, haveDenom, needAmount, needDenom] = match;
    return {
        ...(haveAmount ? {have: {amount: haveAmount, denom: haveDenom}} : {}),
        need: {amount: needAmount, denom: needDenom},
    };
}

/** Whether the failure is the fee not being paid, at a point where nothing is left on its way. */
function isUnpaidFee(details: TxFailureDetails): boolean {
    // a hash without a code is still on its way, whatever the error says
    if (details.stage === "timeout" || (details.stage === "chain" && details.txHash && details.code === undefined)) return false;
    return feeShortfall(details.rawLog ?? "") !== null;
}

export function classifyFailure(details: TxFailureDetails | undefined, reason: string): FailureKind {
    if (details && isUnpaidFee(details)) return "no-funds";
    switch (details?.stage) {
        case "prepare":
            if (!details.rawLog) return "blocked";
            return ABCI_REFUSAL.test(details.rawLog) ? "refused" : "unreachable";
        case "sign":
            return WALLET_REJECTION.test(details.rawLog ?? reason) ? "rejected" : "not-sent";
        case "timeout":
            return "unknown";
        case "chain":
            if (!details.txHash) return "not-sent";
            // no code: the confirmation never came (the node went away, as it does after a halt)
            return details.code === undefined ? "unknown" : "chain-refused";
        default:
            return "not-sent";
    }
}

/** A failure that leaves a transaction on its way: nothing more may be signed from that review. */
export const isOutcomeUnknown = (kind: FailureKind): boolean => kind === "unknown";

/** Whether the error looks like a wallet that cannot sign in direct mode (a Ledger account). */
export const looksLikeDirectSignProblem = (text: string): boolean => /direct|ledger|sign ?mode|not support/i.test(text);

// Generous gas for signing without a simulation: these messages measure far below it.
const BASE_GAS = 400_000;
const GAS_PER_ITEM = 30_000;
// x/gov charges 3 × WriteCostPerByte (30) = 90 gas for every byte of the stored proposal; the stored
// proposal adds its id, status, times and tally to the message's own bytes.
const PROPOSAL_GAS_PER_BYTE = 100;
const PROPOSAL_EXTRA_BYTES = 512;

/**
 * The fixed gas for a guardian message or an undo proposal: a base plus some per listed denom, type URL or
 * packed message, and for a proposal the storage x/gov charges per byte of it.
 */
export function fixedGas(msg: EncodeObject): number {
    const value = msg.value as {denoms?: unknown[]; msgTypeUrls?: unknown[]; messages?: unknown[]};
    const items = msg.typeUrl === GUARDIAN_MSG.haltTradingDenoms ? value.denoms?.length ?? 0
        : msg.typeUrl === GUARDIAN_MSG.disableMessages ? value.msgTypeUrls?.length ?? 0
            // a proposal stores its messages (they run only when it passes)
            : msg.typeUrl === GOV_SUBMIT_PROPOSAL ? value.messages?.length ?? 0
                : 0;
    const stored = msg.typeUrl === GOV_SUBMIT_PROPOSAL
        ? PROPOSAL_GAS_PER_BYTE * (encodeMsgValue(msg.typeUrl, msg.value).length + PROPOSAL_EXTRA_BYTES)
        : 0;
    return BASE_GAS + GAS_PER_ITEM * items + stored;
}

/** The fee for {@link fixedGas} at `gasPrice` (native micro-units per gas), rounded up. */
export function fixedFee(msg: EncodeObject, gasPrice: number, nativeDenom: string): StdFee {
    const gas = fixedGas(msg);
    return {amount: [{denom: nativeDenom, amount: String(Math.ceil(gas * gasPrice))}], gas: String(gas)};
}
