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

const votersOf = (stake: boolean): string => stake ? 'all voting power' : 'all members';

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
    const voters = votersOf(stake);
    const quorum = new BigNumber(config.expedite_quorum);
    const threshold = new BigNumber(config.expedite_threshold);
    const yesOnly = !stake && quorum.isFinite() && threshold.isFinite() && quorum.lte(threshold);
    const delay = delayKnown
        ? ' It cannot settle before the earliest time named in the rule.'
        : '';
    if (yesOnly) {
        return `An expedited proposal uses this shorter vote. It can settle as soon as enough of all members have voted yes.${delay}`;
    }
    return `An expedited proposal uses this shorter vote. It can settle before that time ends only when both bars are met. The yes bar is of ${voters}, not of the votes cast, so it is stricter than the normal Yes rule.${delay}`;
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
    const kept = config.kept_deposit_destination === 'BURN' ? 'burned' : 'sent to the treasury';
    const separate = hasCost ? ' It is separate from the proposal cost.' : '';
    switch (config.deposit_refund_policy) {
        case 'ALWAYS':
            return `Held until the proposal ends, then returned to the proposer whatever the result, including a cancel.${separate}`;
        case 'ONLY_PASSED':
            return `Held until the proposal ends. Returned if it passes, including when its actions fail. If it is rejected or cancelled, it is ${kept}.${separate}`;
        case 'NEVER':
            return `Held and never returned. When the proposal ends, it is ${kept}.${separate}`;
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
            meaning: `This is the turnout rule. Yes, No, and Abstain all count. If fewer than this share of ${stake ? 'voting power' : 'members'} votes, the proposal fails even when most of the votes cast were yes.`,
        },
        {
            id: 'threshold',
            group: 'pass',
            label: 'Yes needed to pass',
            value: `More than ${formatRatio(config.threshold)} of yes + no`,
            meaning: 'Only yes and no votes count here. Abstain raises turnout, but it is not a yes. Exactly this share is not enough, and at least one yes or no vote is required.',
        },
        {
            id: 'voting-period',
            group: 'pass',
            label: DAO_RULE_NAMES.votingTime,
            value: durationText(config.voting_period),
            meaning: config.allow_expedite
                ? 'A normal proposal stays open this long. After that, anyone can settle it. It passes only if both bars above are met. An expedited proposal uses the shorter time below.'
                : 'A proposal stays open this long. After that, anyone can settle it. It passes only if both bars above are met.',
        },
    ];

    if (!config.allow_expedite) {
        rows.push({
            id: 'expedited',
            group: 'early',
            label: 'Expedited vote',
            value: 'Not allowed',
            meaning: 'Every proposal uses the full voting time. None can settle early.',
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
            meaning: 'Anyone can submit a proposal. They do not need to be a voter in this DAO.',
        });
    } else {
        rows.push({
            id: 'who-proposes',
            group: 'submit',
            label: 'Who can propose',
            value: stake ? 'Stakers in the sources below' : 'Members only',
            meaning: stake
                ? 'Only a wallet staking in the sources listed under Who votes can submit.'
                : 'Only a wallet on this DAO\'s member list can submit.',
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
            meaning: 'Submitting a proposal has no fee.',
        });
    } else {
        const destination = costDestination(config);
        rows.push({
            id: 'cost',
            group: 'submit',
            label: 'Proposal cost',
            value: `${formatCoin(cost)}, paid on submit ${destination === 'BURN' ? 'and burned' : 'to the treasury'}, never refunded`,
            meaning: destination === 'BURN'
                ? 'This is a fee, paid when the proposal is submitted. It is burned and never returned, even if the proposal fails.'
                : 'This is a fee, paid when the proposal is submitted. It goes to the treasury and is never returned, even if the proposal fails.',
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
            : 'No deposit is held when a proposal is submitted.',
    });

    return {rows};
}
