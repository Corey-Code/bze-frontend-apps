import BigNumber from 'bignumber.js';
import type {EncodeObject} from '@bze/bzejs/types';
import type {DaoCoin, DaoParams, DaoProposalMessage} from '@bze/bze-ui-kit';
import {CREATE_DAO_TYPE_URL, treasurySpend} from './actions/create-sub-dao';
import {MSG_SEND_TYPE_URL} from './actions/pay';
import {depositRefunded} from './proposal-money';
import {snakeKeys, type ProposalModel} from './proposal-model';

// What a proposal's actions take from the DAO's treasury when they run, against what the treasury holds now.
// The amounts come from the composer's own rule (`treasurySpend`: the DAO's payments and the creation fee of
// every SubDAO it creates). Only warnings are built on it: the chain decides at settle time.

/** The x/dao messages a DAO runs on itself: they move no tokens out of its treasury. */
const SPENDS_NOTHING: readonly string[] = [
    '/bze.dao.MsgUpdateDaoConfig',
    '/bze.dao.MsgUpdateMetadata',
    '/bze.dao.MsgUpdateMembers',
    '/bze.dao.MsgUpdateElectorate',
    '/bze.dao.MsgNominateAdmin',
    '/bze.dao.MsgWithdrawAdminNomination',
    '/bze.dao.MsgAcceptAdminNomination',
];

/** One token the treasury holds too little of: what the actions take, what it holds now, and what is missing (base units; a kept deposit on its way in is not missing). */
export interface TreasuryShortfall {
    denom: string;
    needed: string;
    held: string;
    short: string;
}

export type TreasuryCheck =
    /** A message, the DAO's account, the params or the balance could not be read: nothing can be said. */
    | {state: 'unknown'}
    /** The treasury holds what the actions take (`spend` may be empty: they take nothing). */
    | {state: 'covered'; spend: DaoCoin[]}
    /** At least one token is short; `payments` / `creations` count the messages that take from the treasury. */
    | {state: 'short'; spend: DaoCoin[]; shortfalls: TreasuryShortfall[]; payments: number; creations: number};

export interface TreasuryCheckInput {
    msgs: readonly DaoProposalMessage[];
    /** The DAO's own account; null when unknown. */
    daoAddress: string | null;
    /** The DAO's balances now; null when they could not be read (or are still loading). */
    treasury: readonly DaoCoin[] | null;
    /** The module's params (the SubDAO creation fee); null when unreadable. */
    params: Pick<DaoParams, 'dao_creation_fee'> | null;
    /**
     * The proposal being settled, for its deposit. A first settle (still `VOTING`) that passes releases the deposit
     * before the actions run, outside their cached context: a kept deposit (pinned policy NEVER) with the TREASURY
     * destination is already in the treasury when they run. A retry adds nothing: the deposit left at the first
     * settle, and the balance read now already holds it.
     */
    proposal?: Pick<ProposalModel, 'status' | 'config' | 'deposit'> | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const DIGITS = /^\d+$/;

/** The coins of a send's `amount`; null when one of them is not a plain coin. */
function coinsOf(value: unknown): DaoCoin[] | null {
    if (!Array.isArray(value)) return null;
    const coins: DaoCoin[] = [];
    for (const c of value) {
        if (!isObject(c) || typeof c.denom !== 'string' || c.denom === '' || typeof c.amount !== 'string' || !DIGITS.test(c.amount)) return null;
        coins.push({denom: c.denom, amount: c.amount});
    }
    return coins;
}

/**
 * The kept deposit a first settle would send to the treasury before the actions run, assuming it passes: any `VOTING`
 * proposal whose pinned rules keep the deposit (NEVER) for the TREASURY. The caller only warns before a settle that
 * passes (a passing or early settle, or a vote-and-settle), so the assumption holds where it is used. Null otherwise.
 */
function depositIntoTreasury(p: TreasuryCheckInput['proposal']): DaoCoin | null {
    if (!p || p.status !== 'VOTING' || !p.deposit) return null;
    const policy = p.config?.deposit_refund_policy ?? null;
    // an unknown policy or destination counts nothing: the warning may then say short when it is not, never the other way
    if (!policy || depositRefunded(policy, 'passed') || p.config?.kept_deposit_destination !== 'TREASURY') return null;
    const {denom, amount} = p.deposit;
    return denom && DIGITS.test(amount) ? {denom, amount} : null;
}

type Read = {kind: 'spend'; msg: EncodeObject; what: 'payment' | 'creation'} | {kind: 'none'} | {kind: 'unknown'};

/** One proposal message as the composer builds it (`EncodeObject`), when it takes from the treasury. */
function readMessage(msg: DaoProposalMessage, dao: string, params: TreasuryCheckInput['params']): Read {
    const typeUrl = typeof msg['@type'] === 'string' ? msg['@type'] : '';
    const body = snakeKeys(msg as Record<string, unknown>);
    if (SPENDS_NOTHING.includes(typeUrl)) return {kind: 'none'};
    if (typeUrl === MSG_SEND_TYPE_URL) {
        const from = typeof body.from_address === 'string' ? body.from_address : '';
        const amount = coinsOf(body.amount);
        if (!from || !amount) return {kind: 'unknown'};
        // a send from any other account takes nothing from this treasury (the chain refuses its signer)
        if (from.toLowerCase() !== dao.toLowerCase()) return {kind: 'none'};
        return {kind: 'spend', what: 'payment', msg: {typeUrl, value: {fromAddress: from, amount}}};
    }
    if (typeUrl === CREATE_DAO_TYPE_URL) {
        const creator = typeof body.creator === 'string' ? body.creator : '';
        // the fee is the module's at settle time: without the params, or for a creator that is not this DAO, nothing is known
        if (!params || !DIGITS.test(params.dao_creation_fee?.amount ?? '') || creator.toLowerCase() !== dao.toLowerCase()) return {kind: 'unknown'};
        return {kind: 'spend', what: 'creation', msg: {typeUrl, value: {creator}}};
    }
    // anything else (an admin execute, a custom message) may move funds in ways not read here
    return {kind: 'unknown'};
}

/**
 * What the proposal's messages take from the DAO's treasury, per token, compared with what it holds now. A message
 * this cannot read, an unknown account, unreadable params where a fee is needed, or an unread balance make the
 * whole answer unknown: never "covered", never "short".
 */
export function checkTreasury({msgs, daoAddress, treasury, params, proposal}: TreasuryCheckInput): TreasuryCheck {
    if (!daoAddress || treasury === null) return {state: 'unknown'};
    const spending: EncodeObject[] = [];
    let payments = 0;
    let creations = 0;
    for (const msg of msgs) {
        const read = readMessage(msg, daoAddress, params);
        if (read.kind === 'unknown') return {state: 'unknown'};
        if (read.kind === 'spend') {
            spending.push(read.msg);
            if (read.what === 'payment') payments++;
            else creations++;
        }
    }
    if (treasury.some((c) => !DIGITS.test(c.amount))) return {state: 'unknown'};

    const spend = treasurySpend(spending, {
        dao: {address: daoAddress},
        params: {dao_creation_fee: params?.dao_creation_fee ?? {denom: '', amount: '0'}},
    });
    const deposit = depositIntoTreasury(proposal);
    const shortfalls: TreasuryShortfall[] = [];
    for (const {denom, amount} of spend) {
        const needed = new BigNumber(amount);
        // a token the treasury does not list is a balance of 0
        const held = treasury.filter((c) => c.denom === denom).reduce((total, c) => total.plus(c.amount), new BigNumber(0));
        // a kept deposit on its way in counts in its own token for the comparison only: `held` stays what the treasury holds now
        const available = deposit && deposit.denom === denom ? held.plus(deposit.amount) : held;
        if (needed.gt(available)) shortfalls.push({denom, needed: needed.toFixed(0), held: held.toFixed(0), short: needed.minus(available).toFixed(0)});
    }
    return shortfalls.length > 0 ? {state: 'short', spend, shortfalls, payments, creations} : {state: 'covered', spend};
}

/** "47.5 BZE and 2 USDC" */
const listOf = (items: string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** The warnings the settle and the retry show; each empty when there is nothing to warn about (or nothing is known). */
export interface TreasuryWarnings {
    /** Before a settle that passes: "The treasury holds 47.5 BZE and this proposal pays 80 BZE. …" */
    settle: string;
    /** Before a retry of a failed execution: "The treasury still holds only 47.5 BZE of the 80 BZE this pays, …" */
    retry: string;
}

/**
 * The words of a short treasury, with each amount through `format` (the token's ticker and display decimals).
 * `retryUntil` is the deadline a failed execution could be retried until, in words; empty when unknown.
 * `retryClosed`: that deadline has already passed, so a failed execution could not be retried at all.
 */
export function treasuryWarnings(check: TreasuryCheck, format: (coin: DaoCoin) => string, retryUntil: string, retryClosed = false): TreasuryWarnings {
    if (check.state !== 'short') return {settle: '', retry: ''};
    const held = listOf(check.shortfalls.map((s) => format({denom: s.denom, amount: s.held})));
    const needed = listOf(check.shortfalls.map((s) => format({denom: s.denom, amount: s.needed})));
    const fails = check.creations === 0
        ? check.payments === 1 ? 'the payment fails' : 'the payments fail'
        : check.payments === 0 && check.creations === 1 ? 'creating the SubDAO fails' : 'its actions fail';
    const retry = retryClosed && retryUntil
        ? `It can't be retried: the retry window closed on ${retryUntil}.`
        : `It can be retried ${retryUntil ? `until ${retryUntil}` : 'until the retry deadline'} once the treasury has the funds.`;
    const ofEach = listOf(check.shortfalls.map((s) => `${format({denom: s.denom, amount: s.held})} of the ${format({denom: s.denom, amount: s.needed})}`));
    return {
        settle: `The treasury holds ${held}${check.shortfalls.length > 1 ? ',' : ''} and this proposal pays ${needed}. Settling now records the result, but ${fails}. ${retry}`,
        retry: `The treasury still holds only ${ofEach} this pays, so a retry now fails again and you pay the fee for nothing.`,
    };
}
