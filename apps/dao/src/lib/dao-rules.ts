import {DAO_RULE_NAMES, type DaoConfig, type DaoCoin, type DaoParams, type DaoType} from '@bze/bze-ui-kit';
import BigNumber from 'bignumber.js';
import {formatDuration, formatRatio} from './format';

export type RuleGroup = 'pass' | 'early' | 'submit';

export interface RuleRow {
    id: 'quorum' | 'threshold' | 'voting-period' | 'expedited' | 'who-proposes' | 'cost' | 'deposit';
    group: RuleGroup;
    label: string;
    value: string;
    /** One short sentence: what this rule means for a proposal. */
    meaning: string;
}

export interface RulesView {
    rows: RuleRow[];
}

/** Headings of the rules list, in the order a voter reads them. */
export const RULE_GROUPS: {id: RuleGroup; title: string}[] = [
    {id: 'pass', title: 'To pass'},
    {id: 'early', title: 'Settling early'},
    {id: 'submit', title: 'Submitting a proposal'},
];

const isZero = (coin: DaoCoin | null | undefined): boolean => !coin || !/[1-9]/.test(coin.amount);

/** Seconds of a chain duration ("259200s"); null when it cannot be read. */
export function secondsOf(duration: string): number | null {
    const match = /^(\d+)(?:\.\d+)?s$/.exec(duration);
    return match ? Number(match[1]) : null;
}

const durationText = (duration: string): string => {
    const seconds = secondsOf(duration);
    return seconds === null ? duration : formatDuration(seconds);
};

/** "2-day" from "2 days" for "a 2-day vote"; a compound duration stays as it is ("1 day 6 hours"). */
const asAdjective = (duration: string): string => {
    const simple = /^(\d+) (day|hour|minute|second)s?$/.exec(duration);
    return simple ? `${simple[1]}-${simple[2]}` : duration;
};

/**
 * A member list's expedited rule. When the yes bar alone already meets the quorum (quorum ≤ threshold, both
 * over all members), D2's sentence: "settles as soon as more than half of all members vote yes".
 */
function memberExpedite(length: string, config: DaoConfig): string {
    const quorum = new BigNumber(config.expedite_quorum);
    const threshold = new BigNumber(config.expedite_threshold);
    if (quorum.isFinite() && threshold.isFinite() && quorum.lte(threshold)) {
        const bar = threshold.eq(0.5) ? 'half' : formatRatio(config.expedite_threshold);
        return `Allowed: ${length} vote that settles as soon as more than ${bar} of all members vote yes`;
    }
    return `Allowed: ${length} vote that settles early when ${formatRatio(config.expedite_quorum)} of members vote and more than ${formatRatio(config.expedite_threshold)} of all members vote yes`;
}

function expediteMeaning(stake: boolean, config: DaoConfig, delayKnown: boolean): string {
    const quorum = new BigNumber(config.expedite_quorum);
    const threshold = new BigNumber(config.expedite_threshold);
    const yesOnly = !stake && quorum.isFinite() && threshold.isFinite() && quorum.lte(threshold);
    const delay = delayKnown
        ? ' It cannot finish before the wait named in the rule.'
        : '';
    if (yesOnly) {
        return `A fast proposal uses this shorter vote. It can finish as soon as enough members have voted yes.${delay}`;
    }
    const whose = stake
        ? 'everyone\'s voting power, which means the size of every stake added together'
        : 'all members';
    return `A fast proposal uses this shorter vote. It can finish before that time is up only if enough votes come in and enough people vote yes. The yes rule is harder here: yes must be more than this share of ${whose}, not just of the yes and no votes.${delay}`;
}

/** The deposit sentence of D3: what happens to it, by refund policy and where a kept one goes. */
function depositText(amount: string, config: DaoConfig): string {
    const kept = config.kept_deposit_destination === 'BURN' ? 'it is burned' : 'it goes to the treasury';
    switch (config.deposit_refund_policy) {
        case 'ALWAYS':
            return `${amount}, always given back`;
        case 'ONLY_PASSED':
            return `${amount}, back only if the proposal passes; otherwise ${kept}`;
        case 'NEVER':
            return config.kept_deposit_destination === 'BURN'
                ? `${amount}, never given back: burned when the proposal ends`
                : `${amount}, never given back: it goes to the treasury when the proposal ends`;
        default: {
            const unknown: never = config.deposit_refund_policy;
            return unknown;
        }
    }
}

function depositMeaning(config: DaoConfig, hasCost: boolean): string {
    const kept = config.kept_deposit_destination === 'BURN'
        ? 'burned, which means it is destroyed'
        : 'sent to the treasury, the DAO\'s money pot';
    const separate = hasCost ? ' This is not the same money as the proposal cost.' : '';
    switch (config.deposit_refund_policy) {
        case 'ALWAYS':
            return `This money is held until the vote is over. Then it goes back to the person who sent the proposal, even if the proposal fails or is cancelled.${separate}`;
        case 'ONLY_PASSED':
            return `This money is held until the vote is over. It goes back if the proposal passes, even if the things it asked for do not run. If the proposal is rejected or cancelled, it is ${kept}.${separate}`;
        case 'NEVER':
            return `This money is held and never given back. When the vote is over, it is ${kept}.${separate}`;
        default: {
            const unknown: never = config.deposit_refund_policy;
            return unknown;
        }
    }
}

function costDestination(config: DaoConfig): 'BURN' | 'TREASURY' {
    switch (config.cost_destination) {
        case 'BURN':
        case 'TREASURY':
            return config.cost_destination;
        default: {
            const unknown: never = config.cost_destination;
            return unknown;
        }
    }
}

/**
 * The voting rules of a DAO in plain words. `params` (the module's) is optional: without
 * it the expedite delay of a stake DAO is left out.
 */
export function describeRules(
    type: DaoType,
    config: DaoConfig,
    params: Pick<DaoParams, 'min_expedite_delay' | 'max_open_proposals'> | null,
    formatCoin: (coin: DaoCoin) => string,
): RulesView {
    const stake = type === 'DAO_TYPE_STAKE';
    const rows: RuleRow[] = [
        {
            id: 'quorum',
            group: 'pass',
            label: 'How many must vote',
            value: stake ? `${formatRatio(config.min_quorum)} of all voting power must vote` : `${formatRatio(config.min_quorum)} of members must vote`,
            meaning: stake
                ? 'Enough votes have to come in, or the proposal does not count. Yes, no, and Abstain votes all count. Abstain means they voted but did not pick yes or no. Voting power means the size of each person\'s stake. If too few votes come in, the proposal fails even if most votes were yes.'
                : 'Enough members have to vote, or the proposal does not count. Yes, no, and Abstain votes all count. Abstain means they voted but did not pick yes or no. If too few members vote, the proposal fails even if most votes were yes.',
        },
        {
            id: 'threshold',
            group: 'pass',
            label: 'Yes needed to pass',
            value: `More than ${formatRatio(config.threshold)} of yes + no`,
            meaning: 'Look only at the yes votes and the no votes. More than this share of those must be yes. The same number is not enough. An Abstain vote does not count as yes or no. At least one yes or no vote is needed.',
        },
        {
            id: 'voting-period',
            group: 'pass',
            label: DAO_RULE_NAMES.votingTime,
            value: durationText(config.voting_period),
            meaning: config.allow_expedite
                ? 'People can vote for this long. When the time is up, anyone can ask for the vote to be finished. It passes only if enough votes came in, and enough of the yes and no votes were yes. A fast proposal uses the shorter time below.'
                : 'People can vote for this long. When the time is up, anyone can ask for the vote to be finished. It passes only if enough votes came in, and enough of the yes and no votes were yes.',
        },
    ];

    if (!config.allow_expedite) {
        rows.push({
            id: 'expedited',
            group: 'early',
            label: 'Expedited vote',
            value: 'Not allowed',
            meaning: 'Every proposal uses the full voting time. None can finish early.',
        });
    } else {
        const length = asAdjective(durationText(config.expedited_period));
        const delay = params ? secondsOf(params.min_expedite_delay) : null;
        const delayShown = stake && delay !== null && delay > 0;
        const value = stake
            ? `Allowed: ${length} vote that settles early when ${formatRatio(config.expedite_quorum)} vote and more than ${formatRatio(config.expedite_threshold)} of all voting power says yes`
                + (delayShown ? `, at the earliest ${formatDuration(delay)} after submission` : '')
            : memberExpedite(length, config);
        rows.push({
            id: 'expedited',
            group: 'early',
            label: 'Expedited vote',
            value,
            meaning: expediteMeaning(stake, config, delayShown),
        });
    }

    if (config.open_submission) {
        rows.push({
            id: 'who-proposes',
            group: 'submit',
            label: 'Who can propose',
            value: 'Anyone',
            meaning: 'Anyone can send in a proposal. They do not have to be a voter here.',
        });
    } else {
        rows.push({
            id: 'who-proposes',
            group: 'submit',
            label: 'Who can propose',
            value: stake ? 'Stakers in the sources below' : 'Members only',
            meaning: stake
                ? 'Only someone staking in the rewards listed under Who votes can send in a proposal.'
                : 'Only a member of this DAO can send in a proposal.',
        });
    }

    const cost = isZero(config.proposal_cost) ? null : config.proposal_cost!;
    const hasCost = !!cost;
    if (!cost) {
        rows.push({
            id: 'cost',
            group: 'submit',
            label: 'Proposal cost',
            value: 'None',
            meaning: 'Sending in a proposal has no fee.',
        });
    } else {
        const destination = costDestination(config);
        rows.push({
            id: 'cost',
            group: 'submit',
            label: 'Proposal cost',
            value: `${formatCoin(cost)}, paid on submit ${destination === 'BURN' ? 'and burned' : 'to the treasury'}, never refunded`,
            meaning: destination === 'BURN'
                ? 'This is a fee. You pay it when you send the proposal. It is burned, which means it is destroyed, and you never get it back, even if the proposal fails.'
                : 'This is a fee. You pay it when you send the proposal. It goes to the treasury, the DAO\'s money pot, and you never get it back, even if the proposal fails.',
        });
    }

    const deposit = isZero(config.proposal_deposit) ? null : config.proposal_deposit!;
    rows.push({
        id: 'deposit',
        group: 'submit',
        label: 'Deposit',
        value: deposit ? depositText(formatCoin(deposit), config) : 'None',
        meaning: deposit
            ? depositMeaning(config, hasCost)
            : 'You do not put down a deposit to send a proposal.',
    });

    return {rows};
}
