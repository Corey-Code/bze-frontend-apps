import type {DaoParams} from '@bze/bze-ui-kit';
import type {ProposalModel, SettleAttempt} from './proposal-model';
import {secondsOf} from './dao-rules';

export type TimelineKind = 'submitted' | 'early' | 'settle-next' | 'voting-end' | 'retry-until' | 'settled' | 'executed' | 'failed' | 'retried' | 'expired' | 'retry' | 'cancelled' | 'cleaned';

export interface TimelineItem {
    kind: TimelineKind;
    label: string;
    /** ISO time; null when only a block height is known. */
    time: string | null;
    height: number | null;
    /** The transaction of the step, when one sent it. */
    txHash?: string | null;
    /** Extra words under the label. */
    detail: string;
    /** In the future, or an open possibility: drawn dimmed. */
    upcoming: boolean;
}

/** The chain's fixed reasons a proposal's actions can fail (x/dao execution), in words. */
const EXECUTION_ERRORS: Record<string, string> = {
    'unauthorized signer': 'a message was signed by an account other than the DAO',
    'message not allowed': 'a message of a type a DAO may not run',
    'execution nested too deep': 'DAO executions are nested too deep',
    'message panicked': 'a message crashed while running',
    'invalid message': 'a message was invalid',
    'message failed': 'a message failed (for example a spend from an empty treasury)',
};

/** The reason an execution failed in words; the raw text when it is not one of the chain's fixed reasons. */
export function describeExecutionError(error: string | null | undefined): string {
    if (!error) return '';
    const text = error.trim();
    const known = Object.keys(EXECUTION_ERRORS).find((k) => text.toLowerCase().includes(k));
    return known ? EXECUTION_ERRORS[known] : text;
}

/**
 * While a proposal with actions is voting, the time a failed execution could be retried until:
 * `voting_end` + the module's `execution_window` (the chain's `retry_deadline` stays 0 until the
 * execution fails). Null without actions, without the params, or once voting is over.
 */
export function retryUntil(
    p: Pick<ProposalModel, 'status' | 'votingEnd'> & {msgs?: readonly unknown[]},
    params: Partial<Pick<DaoParams, 'execution_window'>> | null,
): string | null {
    if (p.status !== 'VOTING' || !p.votingEnd || !p.msgs?.length || !params?.execution_window) return null;
    const window = secondsOf(params.execution_window);
    const end = new Date(p.votingEnd).getTime();
    if (window === null || window <= 0 || Number.isNaN(end)) return null;
    return new Date(end + window * 1000).toISOString();
}

const reasonOf = (error: string | null | undefined): string => {
    const why = describeExecutionError(error);
    return why ? `Reason: ${why}.` : '';
};

/**
 * The steps of one settle. The first one counted the votes: "Settled" with what it did. A later one is a
 * retry of the failed actions: it ran them, failed again, or (after the retry deadline) expired the proposal.
 */
function settleSteps(s: SettleAttempt, first: boolean): TimelineItem[] {
    const at = {time: s.time, height: s.height, txHash: s.txHash, upcoming: false};
    if (first) {
        const detail = s.status === 'REJECTED' ? 'Rejected: nothing ran.' : s.status === 'EXPIRED' ? 'Expired: nothing ran.' : '';
        const steps: TimelineItem[] = [{kind: 'settled', label: s.expeditedEarly ? 'Settled early' : 'Settled', detail, ...at}];
        if (s.status === 'EXECUTED') steps.push({kind: 'executed', label: 'Actions executed', detail: '', ...at});
        if (s.status === 'EXECUTION_FAILED') steps.push({kind: 'failed', label: 'Execution failed', detail: reasonOf(s.executionError), ...at});
        return steps;
    }
    switch (s.status) {
        case 'EXECUTED':
            return [{kind: 'retried', label: 'Retried: actions executed', detail: '', ...at}];
        case 'EXECUTION_FAILED':
            return [{kind: 'retried', label: 'Retried: failed again', detail: reasonOf(s.executionError), ...at}];
        case 'EXPIRED':
            return [{kind: 'expired', label: 'Expired', detail: 'Settled after the retry deadline: nothing ran.', ...at}];
        default:
            return [{kind: 'retried', label: 'Settled', detail: '', ...at}];
    }
}

/**
 * The life of a proposal in order. Times come from the chain's proposal; the settles, the execution results
 * and the cleanup come from Scan, so a proposal read without Scan shows the first kinds only. A Scan that
 * lists every settle gives each its own step with its block and time; an older one gives only the latest
 * settle's block, so the settle and its result share it. While it votes, a proposal with actions also says until when
 * a failed execution could be retried; once it has failed, the chain's `retry_deadline` says it. `closed` is when a
 * finished proposal really closed (its first settle, or its cancel; `day` written by the caller): it decides whether
 * the planned end was reached and dates the step; without it the planned end is compared with now.
 */
export function buildTimeline(
    p: Pick<ProposalModel, 'status' | 'expedited' | 'daoType' | 'submitTime' | 'submitHeight' | 'votingEnd' | 'retryDeadline' | 'outcome'> & {msgs?: readonly unknown[]},
    params: (Pick<DaoParams, 'min_expedite_delay'> & Partial<Pick<DaoParams, 'execution_window'>>) | null,
    nowMs: number,
    closed: {time: string; day: string} | null = null,
): TimelineItem[] {
    const items: TimelineItem[] = [];
    const heightOf = (h: string | null) => (h && /^\d+$/.test(h) ? Number(h) : null);

    items.push({kind: 'submitted', label: 'Submitted', time: p.submitTime, height: heightOf(p.submitHeight), detail: '', upcoming: false});

    // Early settle: a static list's members are fixed, so it can settle any time once it meets the bars.
    if (p.expedited && p.status === 'VOTING' && p.daoType === 'DAO_TYPE_STATIC_LIST') {
        items.push({
            kind: 'early', label: 'Can settle early: member lists have no waiting time', time: null, height: null,
            detail: 'Any time, once the expedite bars are met', upcoming: true,
        });
    }
    // A stake DAO's expedited proposal waits the module's delay first.
    if (p.expedited && p.daoType === 'DAO_TYPE_STAKE' && p.submitTime && params) {
        const delay = secondsOf(params.min_expedite_delay);
        if (delay !== null && delay > 0) {
            const at = new Date(new Date(p.submitTime).getTime() + delay * 1000).toISOString();
            items.push({
                kind: 'early', label: 'Earliest early settle', time: at, height: null,
                detail: 'An expedited proposal can be settled from here on once it meets the expedite bars.',
                upcoming: p.status === 'VOTING' && new Date(at).getTime() > nowMs,
            });
        }
    }

    const ended = p.votingEnd !== null && new Date(p.votingEnd).getTime() <= nowMs;
    const closedAt = p.status !== 'VOTING' && closed ? new Date(closed.time).getTime() : NaN;
    const known = !Number.isNaN(closedAt);
    // settled or cancelled before the planned end: that date was never reached (by the real close time when known)
    const closedEarly = p.status !== 'VOTING' && p.votingEnd !== null && (known ? closedAt < new Date(p.votingEnd).getTime() : !ended);
    const cancelled = p.status === 'CANCELLED';
    let earlyDetail = cancelled ? 'It was cancelled before then.' : 'It was settled early, once it met the expedite bars.';
    if (known && closed?.day) earlyDetail = cancelled ? `Cancelled on ${closed.day}.` : `Settled early on ${closed.day}, once it met the expedite bars.`;
    items.push({
        kind: 'voting-end',
        label: closedEarly ? 'Planned voting end (not reached)' : ended || p.status !== 'VOTING' ? 'Voting ended' : 'Voting ends',
        time: p.votingEnd, height: null,
        detail: closedEarly ? earlyDetail : '',
        upcoming: p.status === 'VOTING' && !ended,
    });

    // still to come while it votes (an expedited one says when it can settle early instead): the settle, by anyone
    if (p.status === 'VOTING' && !p.expedited) {
        items.push({kind: 'settle-next', label: 'Settled: counted, and if it passed its actions run', time: p.votingEnd, height: null, detail: '', upcoming: true});
    }

    const until = retryUntil(p, params);
    if (until) {
        items.push({
            kind: 'retry-until', label: 'If the actions fail, anyone can retry', time: until, height: null,
            detail: '', upcoming: true,
        });
    }

    const scan = p.outcome;
    // a cancelled proposal always shows it, with the block when Scan has it
    if (scan?.cancelledHeight || p.status === 'CANCELLED') {
        items.push({kind: 'cancelled', label: 'Cancelled', time: cancelled && known ? closed?.time ?? null : null, height: scan?.cancelledHeight ?? null, detail: '', upcoming: false});
    }
    const settles = scan?.settles ?? [];
    if (settles.length > 0) {
        settles.forEach((s, i) => items.push(...settleSteps(s, i === 0)));
        // the chain already has the outcome of a settle Scan has not indexed yet: say it, without a block
        const last = settles[settles.length - 1];
        if (p.status === 'EXECUTED' && last.status !== 'EXECUTED') {
            items.push({kind: 'retried', label: 'Retried: actions executed', time: null, height: null, detail: '', upcoming: false});
        }
        if (p.status === 'EXPIRED' && last.status !== 'EXPIRED') {
            items.push({kind: 'expired', label: 'Expired', time: null, height: null, detail: 'Settled after the retry deadline: nothing ran.', upcoming: false});
        }
    } else {
        if (scan?.settledHeight) {
            items.push({
                kind: 'settled', label: scan.expeditedEarly ? 'Settled early' : 'Settled', time: known ? closed?.time ?? null : null, height: scan.settledHeight,
                detail: '', upcoming: false,
            });
        }
        if (scan && p.status === 'EXECUTED') {
            items.push({kind: 'executed', label: 'Actions executed', time: null, height: scan.settledHeight, detail: '', upcoming: false});
        }
        if (p.status === 'EXECUTION_FAILED' || (p.status === 'EXPIRED' && scan?.executionError)) {
            items.push({kind: 'failed', label: 'Execution failed', time: null, height: scan?.settledHeight ?? null, detail: reasonOf(scan?.executionError), upcoming: false});
        }
    }
    if (p.retryDeadline) {
        items.push({
            kind: 'retry', label: 'Retry deadline', time: p.retryDeadline, height: null,
            detail: 'Until then anyone can retry; a settle after it expires the proposal.',
            upcoming: new Date(p.retryDeadline).getTime() > nowMs,
        });
    }
    if (scan?.cleanedHeight) {
        items.push({kind: 'cleaned', label: 'Cleaned up', time: null, height: scan.cleanedHeight, detail: 'The chain no longer stores this proposal or its votes.', upcoming: false});
    }
    return items;
}
