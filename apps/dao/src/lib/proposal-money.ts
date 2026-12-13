import {truncateAddress, type DaoCoin, type DaoDepositRefundPolicy, type DaoFundsDestination, type DaoProposalStatus} from '@bze/bze-ui-kit';
import type {ProposalModel} from './proposal-model';

// The money of a proposal: the cost paid at submission and the deposit escrowed until it is settled.
// The pinned `deposit_refund_policy` (chain: x/dao docs, MsgSettleProposal) decides what happens to the deposit:
//   ALWAYS      refunded whatever the result (a cancel included)
//   ONLY_PASSED refunded only when the proposal passes; a rejected or cancelled one keeps it
//   NEVER       always kept
// A kept deposit goes to the pinned `kept_deposit_destination`. A proposal that passed but whose actions
// failed (EXECUTION_FAILED, and EXPIRED after it) still counts as passed: the deposit was released at the settle.

export type ProposalOutcome = 'pending' | 'passed' | 'rejected' | 'cancelled';

export function outcomeOfStatus(status: DaoProposalStatus): ProposalOutcome {
    switch (status) {
        case 'VOTING': return 'pending';
        case 'REJECTED': return 'rejected';
        case 'CANCELLED': return 'cancelled';
        default: return 'passed';
    }
}

/** Whether the deposit goes back to the proposer for a policy and a result (pending: not decided yet). */
export function depositRefunded(policy: DaoDepositRefundPolicy, outcome: Exclude<ProposalOutcome, 'pending'>): boolean {
    if (policy === 'ALWAYS') return true;
    if (policy === 'NEVER') return false;
    return outcome === 'passed';
}

const DESTINATION: Record<DaoFundsDestination, string> = {
    BURN: 'burned',
    TREASURY: "sent to the DAO's treasury",
};

const hasAmount = (coin: DaoCoin | null | undefined): coin is DaoCoin => !!coin && /[1-9]/.test(coin.amount);

export interface MoneyRow {
    label: string;
    value: string;
    testId: string;
}

export interface MoneyRows {
    rows: MoneyRow[];
    /** A sentence instead of (or above) the rows: nothing to pay, or rules that are not known. */
    note: {text: string; testId: string} | null;
}

const WHERE: Record<DaoFundsDestination, string> = {BURN: 'Burned', TREASURY: "Goes to the DAO's treasury"};
const WENT: Record<DaoFundsDestination, string> = {BURN: 'Burned', TREASURY: "Went to the DAO's treasury"};

/**
 * The "Deposit and cost" card as label / value rows. While it votes: the deposit, what happens to it if it passes
 * and if it doesn't, and the cost; once decided: the deposit and where it went (Scan's record first, else the
 * pinned policy). Nothing is guessed: an unknown policy or destination says so. A kept deposit that Scan saw go to
 * the DAO's own address (`daoAddress`, null when unknown) says "the DAO's treasury", one under a burn rule "burned";
 * any other address is shown short.
 */
export function moneyRows(p: Pick<ProposalModel, 'status' | 'config' | 'deposit' | 'outcome'>, formatCoin: (coin: DaoCoin) => string, daoAddress: string | null = null): MoneyRows {
    const config = p.config;
    const policy = config?.deposit_refund_policy ?? null;
    const kept = config?.kept_deposit_destination ?? null;
    const outcome = outcomeOfStatus(p.status);
    const rows: MoneyRow[] = [];
    let unknown = false;

    const fate = (result: Exclude<ProposalOutcome, 'pending'>, words: Record<DaoFundsDestination, string>, back: string): string | null => {
        if (!policy) return null;
        if (depositRefunded(policy, result)) return back;
        return kept ? words[kept] : null;
    };

    // where Scan saw a kept deposit go, in the words the rest of the card uses
    const keptTo = (destination: string | null): string => {
        if (destination && daoAddress && destination.toLowerCase() === daoAddress.toLowerCase()) return "Kept, sent to the DAO's treasury";
        if (kept === 'BURN') return 'Kept and burned';
        if (destination) return `Kept, sent to ${truncateAddress(destination)}`;
        if (kept === 'TREASURY') return "Kept, sent to the DAO's treasury";
        return 'Kept';
    };

    const deposit = hasAmount(p.deposit) ? p.deposit : null;
    if (deposit) {
        const amount = formatCoin(deposit);
        if (outcome === 'pending') {
            rows.push({label: 'Deposit', value: `${amount}, held by the module`, testId: 'money-deposit'});
            const passes = fate('passed', WHERE, 'Back to the proposer');
            const fails = fate('rejected', WHERE, 'Back to the proposer');
            if (passes && fails) {
                rows.push({label: 'If it passes', value: passes, testId: 'deposit-if-passes'});
                rows.push({label: "If it doesn't", value: fails, testId: 'deposit-rule'});
            } else unknown = true;
        } else {
            rows.push({label: 'Deposit', value: amount, testId: 'money-deposit'});
            const scan = p.outcome;
            let went: string | null = null;
            if (scan && scan.depositRefunded !== null) {
                went = scan.depositRefunded ? 'Back to the proposer' : keptTo(scan.depositDestination);
                rows.push({label: 'Where it went', value: went, testId: 'deposit-released'});
            } else {
                went = fate(outcome, WENT, 'Back to the proposer');
                if (went) rows.push({label: 'Where it went', value: went, testId: 'deposit-rule'});
                else unknown = true;
            }
        }
    }

    const costCoin = hasAmount(config?.proposal_cost) ? config!.proposal_cost! : null;
    if (costCoin) {
        const where = config!.cost_destination ? `, ${DESTINATION[config!.cost_destination]}` : '';
        if (!config!.cost_destination) unknown = true;
        rows.push({label: 'Proposal cost', value: `${formatCoin(costCoin)}${where}. Never refunded.`, testId: 'money-cost'});
    } else if (config && deposit) {
        rows.push({label: 'Proposal cost', value: 'None', testId: 'money-cost'});
    }

    if (!deposit && !costCoin) {
        return {rows, note: config ? {text: 'None: proposals in this DAO are free.', testId: 'money-none'} : {text: 'The cost and deposit of this proposal are not known.', testId: 'money-none'}};
    }
    if (unknown || (deposit && !config)) {
        return {rows, note: {text: 'The refund and destination rules of this proposal are not known, so what happens to its cost and deposit cannot be told.', testId: 'money-rules-unknown'}};
    }
    return {rows, note: null};
}

const KEPT_SENTENCE: Record<DaoFundsDestination, string> = {TREASURY: 'went to the treasury', BURN: 'was burned'};

/**
 * Where the deposit of a decided proposal went, as one sentence for its summary ("The 1,000 HONEY deposit went
 * to the treasury (only refunded if it passes)."): Scan's record first, else the pinned policy. A cancelled
 * proposal adds that the cost is never refunded. Empty while it votes, without a deposit, or when it is not known.
 */
export function depositSentence(p: Pick<ProposalModel, 'status' | 'config' | 'deposit' | 'outcome'>, formatCoin: (coin: DaoCoin) => string): string {
    const outcome = outcomeOfStatus(p.status);
    if (outcome === 'pending') return '';
    const config = p.config;
    const cost = p.status === 'CANCELLED' && hasAmount(config?.proposal_cost) ? ' The cost is never refunded.' : '';
    if (!hasAmount(p.deposit)) return cost.trim();
    const the = `The ${formatCoin(p.deposit)} deposit`;
    const policy = config?.deposit_refund_policy ?? null;
    const kept = config?.kept_deposit_destination ?? null;
    const why = policy === 'ONLY_PASSED' ? ' (only refunded if it passes)' : policy === 'NEVER' ? ' (this DAO never refunds deposits)' : '';

    const refunded = p.outcome && p.outcome.depositRefunded !== null ? p.outcome.depositRefunded : policy ? depositRefunded(policy, outcome) : null;
    if (refunded === null) return cost.trim();
    if (refunded) return `${the} went back to the proposer.${cost}`;
    return `${the} ${kept ? KEPT_SENTENCE[kept] : 'was kept'}${why}.${cost}`;
}
