import BigNumber from "bignumber.js";
import {EncodeObject} from "@bze/bzejs/types";
import {
    DaoConfig,
    DaoCoin,
    DaoDepositRefundPolicy,
    DaoFundsDestination,
    DaoParams,
    DaoStakeElectorate,
    DaoType,
} from "../../types/dao";
import {prettyAmount, uAmountToBigNumberAmount} from "../amount";
import {durationText, parseDurationSeconds} from "../duration";
import {plural} from "../plural";
import type {Asset} from "../../types/asset";
import {
    buildCreateDaoMsg,
    durationSeconds,
    durationString,
    percentFromRatio,
    ratioFromPercent,
    secondsFromDaysHours,
} from "./msgs";
import {
    DaoStakeSource,
    electorateStakingDenom,
    summarizeDaoElectorate,
    validateDaoSources,
} from "./create-sources";
import {
    canonicalAddress,
    validateDaoConfig,
    validateDaoDescription,
    validateDaoElectorate,
    validateDaoMembers,
    validateDaoName,
} from "./validate";

// The model of the Create-DAO flow: the draft a user fills in, the rules presets, the
// per-step validation and the MsgCreateDao built from it. Everything here is pure; the
// component only draws it and the hook only signs it.

export type CreateDaoStep = 'type' | 'name' | 'voters' | 'admin' | 'rules' | 'review';
export const CREATE_DAO_STEPS: CreateDaoStep[] = ['type', 'name', 'voters', 'admin', 'rules', 'review'];

export type DaoAdminChoice = 'voters' | 'me' | 'other';
/**
 * The rules preset a draft starts from. `custom` is no longer offered: it is what an old draft (or a config that
 * matches no preset) carries, and it means "no preset", so nothing is marked as edited.
 */
export type DaoRulePresetId = 'small-council' | 'simple-majority' | 'token-community' | 'custom';

/** The unit a duration field of the rules form is typed in. */
export type DaoDurationUnit = 'hours' | 'days';

/**
 * The rules form: every field as the user types it (percentages, durations, display-unit amounts). The two
 * durations (`votingDays`, `expeditedDays`) are numbers in their own unit (`votingUnit`, `expeditedUnit`), days
 * when the unit is not set.
 */
export interface DaoRulesDraft {
    quorumPct: string;
    thresholdPct: string;
    votingDays: string;
    votingUnit?: DaoDurationUnit;
    allowExpedite: boolean;
    expeditedDays: string;
    expeditedUnit?: DaoDurationUnit;
    expediteQuorumPct: string;
    expediteThresholdPct: string;
    openSubmission: boolean;
    costAmount: string;
    costDenom: string;
    depositAmount: string;
    depositDenom: string;
    refundPolicy: DaoDepositRefundPolicy;
    costDestination: DaoFundsDestination;
    keptDepositDestination: DaoFundsDestination;
}

export interface CreateDaoDraft {
    type: DaoType;
    name: string;
    description: string;
    /** Static list: one address per line (commas and spaces also separate). */
    membersText: string;
    /** Stake: the picked sources. */
    electorate: DaoStakeElectorate;
    adminChoice: DaoAdminChoice;
    adminAddress: string;
    presetId: DaoRulePresetId;
    rules: DaoRulesDraft;
    /** A Stakers SubDAO only: it starts with no voters, its parent DAO runs it (no electorate is sent). */
    votersLater?: boolean;
    /** The type was picked (by the user, or fixed by the host). Nothing is preselected: false until then. Missing on drafts saved before it existed. */
    typeChosen?: boolean;
    /**
     * The token the app last filled the Token community deposit with (null: it filled none). The deposit counts as
     * the user's own once it differs from that fill. Missing on drafts saved before it existed.
     */
    presetDepositDenom?: string | null;
}

/** What a host (the Factory) can fill in beforehand. */
export interface CreateDaoPreset {
    type?: DaoType;
    name?: string;
    description?: string;
    members?: string[];
    electorate?: DaoStakeElectorate;
    /** The token the stakers stake; fixes the picker when `locked.stakingDenom` is set. */
    stakingDenom?: string;
    /** `''` (or unset): the voters decide. Otherwise the admin address. */
    admin?: string;
    config?: DaoConfig;
}

/** What a host fixes: the type step and/or the staking token. */
export interface CreateDaoLocked {
    /** The type of the preset cannot be changed: the Type step is skipped. */
    type?: boolean;
    /** The staking token the voters must stake; only its rewards can be picked. */
    stakingDenom?: string;
}

export interface CreateDaoContext {
    creator: string;
    params: DaoParams;
    /** Loaded stake sources (only needed for stake DAOs). */
    sources: DaoStakeSource[];
    /** The staking token a host fixed. */
    lockedStakingDenom?: string;
    nativeDenom: string;
    decimalsOf: (denom: string) => number;
    tickerOf: (denom: string) => string;
    /** A token's total supply (`DaoSupplyOf`): the Token community preset's deposit follows it. */
    supplyOf?: DaoSupplyOf;
}

// ---------------------------------------------------------------------------
// Presets (design canvas, board H6)

const BASE_RULES: DaoRulesDraft = {
    quorumPct: '40',
    thresholdPct: '50',
    votingDays: '7',
    allowExpedite: false,
    expeditedDays: '1',
    expediteQuorumPct: '40',
    expediteThresholdPct: '50',
    openSubmission: false,
    costAmount: '',
    costDenom: '',
    depositAmount: '',
    depositDenom: '',
    refundPolicy: 'ALWAYS',
    costDestination: 'BURN',
    keptDepositDestination: 'TREASURY',
};

/** The presets the rules form offers (there is no Custom choice: a preset fills every field, which stays editable). */
export const DAO_RULE_PRESETS: {id: Exclude<DaoRulePresetId, 'custom'>; name: string; forWhom: string; summary: string}[] = [
    {
        id: 'small-council',
        name: 'Small council',
        forWhom: '3–15 people who act fast',
        summary: '3-day vote · 50 % turnout · more than half yes · expedited: more than half of all members settles it at once',
    },
    {
        id: 'simple-majority',
        name: 'Simple majority',
        forWhom: 'Any DAO, calm and predictable',
        summary: '7-day vote · 40 % turnout · more than half yes · no expedited votes',
    },
    {
        id: 'token-community',
        name: 'Token community',
        forWhom: 'Stakers DAOs with many voters',
        summary: '7-day vote · 33.4 % turnout · more than half yes · expedited after 1 day with 66.7 % of all stake · a deposit, kept if rejected',
    },
];

/** The names of the voting rules, the same everywhere: the rules form, the DAO page and the tally. */
export const DAO_RULE_NAMES = {
    turnout: 'Turnout',
    yes: 'Yes',
    votingTime: 'Voting time',
    expeditedVotingTime: 'Expedited voting time',
} as const;

/** A token's total supply in display units ("20000000"), undefined while it is unknown. */
export type DaoSupplyOf = (denom: string) => string | undefined;

/** The `DaoSupplyOf` of the app's assets: an asset's supply (base units) shifted by its exponent. */
export const daoSupplyOf = (getAsset: (denom: string) => Pick<Asset, 'supply' | 'decimals'> | undefined): DaoSupplyOf => (denom) => {
    const asset = getAsset(denom);
    if (!asset || !(asset.supply > BigInt(0))) return undefined;
    return uAmountToBigNumberAmount(asset.supply.toString(), asset.decimals).toFixed();
};

/** The share of the total supply the Token community preset suggests as a deposit: 0.005 %. */
const TOKEN_COMMUNITY_DEPOSIT_SHARE = '0.00005';

/**
 * The Token community preset's deposit: 0.005 % of the token's total supply, rounded to one significant digit
 * (20,000,000 → "1000", 64,000,000 → "3000"), at least one whole token. '' while the supply is unknown.
 */
const tokenCommunityDeposit = (supply?: string): string => {
    const share = new BigNumber(supply ?? '').times(TOKEN_COMMUNITY_DEPOSIT_SHARE);
    if (!share.isFinite() || !share.isGreaterThan(0)) return '';
    if (share.isLessThan(1)) return '1';
    return share.precision(1, BigNumber.ROUND_HALF_UP).toFixed();
};

/** The Token community deposit coin: none without a token, or while its supply is unknown. */
const tokenCommunityDepositOf = (depositDenom?: string, supplyOf?: DaoSupplyOf): Pick<DaoRulesDraft, 'depositAmount' | 'depositDenom'> => {
    if (!depositDenom) return {depositAmount: '', depositDenom: ''};
    const amount = tokenCommunityDeposit(supplyOf?.(depositDenom));
    return {depositAmount: amount, depositDenom: amount ? depositDenom : ''};
};

/**
 * The rules of a preset. `depositDenom` is the token a Token community deposit is paid in, and its supply
 * (`supplyOf`) sets the deposit; with the supply unknown the preset asks no deposit yet.
 */
export const presetRules = (id: DaoRulePresetId, depositDenom?: string, supplyOf?: DaoSupplyOf): DaoRulesDraft => {
    switch (id) {
        case 'small-council':
            return {...BASE_RULES, quorumPct: '50', thresholdPct: '50', votingDays: '3', allowExpedite: true, expeditedDays: '1', expediteQuorumPct: '50', expediteThresholdPct: '50'};
        case 'token-community':
            return {
                ...BASE_RULES,
                quorumPct: '33.4',
                thresholdPct: '50',
                votingDays: '7',
                allowExpedite: true,
                expeditedDays: '1',
                expediteQuorumPct: '66.7',
                expediteThresholdPct: '66.7',
                ...tokenCommunityDepositOf(depositDenom, supplyOf),
                refundPolicy: 'ONLY_PASSED',
                keptDepositDestination: 'TREASURY',
            };
        case 'simple-majority':
        case 'custom':
        default:
            return {...BASE_RULES};
    }
}

// ---------------------------------------------------------------------------
// Addresses and members

export const validateDaoAdminAddress = (address: string): string | undefined =>
    canonicalAddress(address.trim()) ? undefined : 'Enter a valid BZE address.';

/** The addresses of a pasted list or CSV: separated by lines, commas, semicolons or spaces. */
export const parseMemberTokens = (text: string): string[] => text.split(/[\s,;]+/).filter(t => t !== '');

export interface MemberRow {
    line: number;
    address: string;
    error?: string;
}

/**
 * One row per entry with its own error: not an address, or already listed above. `line` is the entry's real line
 * in the text (a line may hold several addresses, separated by commas, semicolons or spaces).
 */
export const memberRows = (text: string): MemberRow[] => {
    const seen = new Map<string, number>();
    return text.split(/\r?\n/).flatMap((content, i) => parseMemberTokens(content).map((address) => {
        const line = i + 1;
        const key = canonicalAddress(address);
        if (!key) return {line, address, error: 'Not a BZE address'};
        const first = seen.get(key);
        if (first !== undefined) return {line, address, error: `Already in the list (line ${first})`};
        seen.set(key, line);
        return {line, address};
    }));
}

/** What an imported member file gave: the addresses to add and what was left out. */
export interface MemberCsvRead {
    /** The valid addresses of the first column, in order, without the ones already listed or repeated. */
    addresses: string[];
    /** The file's lines whose first column is not a BZE address (a first-line header is not counted). */
    leftOut: number[];
    /** Addresses left out because they were already listed (or earlier in the file). */
    duplicates: number;
    /** Addresses found after the first column of a line: only the first column is read. */
    further: number;
}

const csvCell = (cell: string): string => cell.trim().replace(/^["']+|["']+$/g, '').trim();

/**
 * Reads an imported member file: only the first column of each line (columns split by commas, semicolons or
 * tabs). A line whose first column is not an address is left out, except a first line, which may be a header.
 * Blank lines are skipped; line numbers are the file's own.
 */
export const readMemberCsv = (text: string, listed: string[] = []): MemberCsvRead => {
    const seen = new Set(listed.map(a => canonicalAddress(a.trim())).filter((a): a is string => !!a));
    const out: MemberCsvRead = {addresses: [], leftOut: [], duplicates: 0, further: 0};
    let first = true;
    text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((content, i) => {
        if (content.trim() === '') return;
        const [head, ...rest] = content.split(/[,;\t]/).map(csvCell);
        const header = first;
        first = false;
        out.further += rest.flatMap(cell => cell.split(/\s+/)).filter(cell => canonicalAddress(cell)).length;
        const key = canonicalAddress(head);
        if (!key) {
            if (!header) out.leftOut.push(i + 1);
            return;
        }
        if (seen.has(key)) {
            out.duplicates++;
            return;
        }
        seen.add(key);
        out.addresses.push(key);
    });
    return out;
}

/** The warning after an import, or undefined when nothing was left out. */
export const memberCsvWarning = (read: Pick<MemberCsvRead, 'leftOut' | 'duplicates' | 'further'>): string | undefined => {
    const parts: string[] = [];
    if (read.leftOut.length > 0) {
        const lines = read.leftOut.length > 10 ? `${read.leftOut.slice(0, 10).join(', ')} and ${read.leftOut.length - 10} more` : read.leftOut.join(', ');
        parts.push(`Some entries were invalid and left out: ${plural(read.leftOut.length, 'line', 'lines')} ${lines}.`);
    }
    if (read.duplicates > 0) {
        parts.push(`${read.duplicates} ${plural(read.duplicates, 'address', 'addresses')} already in the list ${plural(read.duplicates, 'was', 'were')} skipped.`);
    }
    if (read.further > 0) {
        parts.push(`${read.further} further ${plural(read.further, 'address', 'addresses')} on the same line ${plural(read.further, 'was', 'were')} not read: only the first column is imported.`);
    }
    return parts.length > 0 ? parts.join(' ') : undefined;
}

/** The example file offered next to Import CSV: placeholders only, never real addresses. */
export const MEMBER_CSV_EXAMPLE = 'address,name\naddress_1,name_1\naddress_2,name_2\naddress_3,name_3\n';

/** The valid, distinct members of the text, lowercase, in order. */
export const validMembers = (text: string): string[] =>
    memberRows(text).filter(r => !r.error).map(r => r.address.toLowerCase());

// ---------------------------------------------------------------------------
// Rules <-> config

const NUMBER = /^\d+(\.\d+)?$/;

const toMicro = (label: string, amount: string, decimals: number): string | undefined | Error => {
    const trimmed = amount.trim();
    if (trimmed === '') return undefined;
    if (!NUMBER.test(trimmed)) return new Error(`${label} must be a number.`);
    const value = new BigNumber(trimmed);
    if ((value.decimalPlaces() ?? 0) > decimals) return new Error(`${label} can have at most ${decimals} decimals.`);
    const micro = value.shiftedBy(decimals);
    return micro.isZero() ? undefined : micro.toFixed(0);
}

const percent = (label: string, value: string): string | Error => {
    if (!NUMBER.test(value.trim())) return new Error(`${label} must be a percentage.`);
    return ratioFromPercent(value.trim());
}

/**
 * What the rules need to know: the params, the native coin and each coin's exponent. `decimalsOf` may answer null
 * for a coin whose details have not loaded: an amount in it is then refused, never sent in base units.
 */
export interface DaoRulesContext {
    params: DaoParams;
    nativeDenom: string;
    decimalsOf: (denom: string) => number | null;
    /**
     * A stakers DAO: it settles an expedited vote early at the earliest `params.min_expedite_delay` after
     * submission, so with expedite on the expedited period must be at least that long. A member list has no delay.
     */
    stake?: boolean;
    /**
     * The rules the DAO has today (changing an existing DAO's rules). The stakers delay is then only checked when the
     * expedite switch or the expedited period (as a length of time) differs from them, so a DAO that already has a
     * shorter expedited period can still change its other rules. Without them (a new DAO) it is always checked.
     */
    currentRules?: DaoRulesDraft;
}

/** The seconds a duration field says, in its unit (days when none); undefined when it is not a number. */
export const durationFieldSeconds = (value: string, unit?: DaoDurationUnit): number | undefined => {
    if (!NUMBER.test(value.trim())) return undefined;
    const n = Number(value.trim());
    return unit === 'hours' ? secondsFromDaysHours({hours: n}) : secondsFromDaysHours({days: n});
};

/** The unit a duration is shown in: days for whole days, hours otherwise (1 hour → hours, 7 days → days). */
const durationFieldUnit = (seconds: number): DaoDurationUnit => (seconds % 86_400 === 0 ? 'days' : 'hours');

/** A duration as a field shows it: its number in the unit that fits it. */
const durationField = (seconds: number): {value: string; unit: DaoDurationUnit} => {
    const unit = durationFieldUnit(seconds);
    return {value: trimNumber(seconds / (unit === 'days' ? 86_400 : 3600)), unit};
};

/**
 * The stakers rule of an expedited period (see `DaoRulesContext.stake`): the minimum expedite delay as text when
 * `seconds` is shorter than it, else undefined (also for a member list, or a delay that is unreadable or zero).
 */
const expediteDelayShortfall = (seconds: number, rules: DaoRulesDraft, ctx: Pick<DaoRulesContext, 'params' | 'stake' | 'currentRules'>): string | undefined => {
    if (!ctx.stake || !rules.allowExpedite) return undefined;
    const current = ctx.currentRules;
    if (current && current.allowExpedite && sameDuration(rules.expeditedDays, rules.expeditedUnit, current.expeditedDays, current.expeditedUnit)) return undefined;
    const delay = parseDurationSeconds(ctx.params.min_expedite_delay);
    if (delay === null || delay <= 0 || seconds >= delay) return undefined;
    return durationText(delay);
};

/** Why a stakers DAO needs an expedited period of at least `delay`. */
const expediteDelayReason = (delay: string): string =>
    `a stakers DAO settles an expedited vote early at the earliest ${delay} after it is submitted, so a shorter one could never settle early.`;

/** The message of an amount in a coin whose exponent is not known yet. */
export const COIN_NOT_LOADED = "This coin's details haven't loaded yet.";

/** The config a rules form describes, or the first reason it cannot be one. */
export const rulesToConfig = (
    rules: DaoRulesDraft,
    ctx: DaoRulesContext,
): {config: DaoConfig} | {error: string} => {
    // with expedite off its three fields are hidden: one that isn't a number follows the visible one
    const hidden = !rules.allowExpedite;
    const follow = (value: string, visible: string) => (hidden && !NUMBER.test(value.trim()) ? visible : value);
    const expediteQuorumPct = follow(rules.expediteQuorumPct, rules.quorumPct);
    const expediteThresholdPct = follow(rules.expediteThresholdPct, rules.thresholdPct);
    const followVoting = hidden && !NUMBER.test(rules.expeditedDays.trim());
    const expeditedDays = followVoting ? rules.votingDays : rules.expeditedDays;
    const expeditedUnit = followVoting ? rules.votingUnit : rules.expeditedUnit;
    const fields = [
        percent('The quorum', rules.quorumPct),
        percent('The threshold', rules.thresholdPct),
        percent('The expedite quorum', expediteQuorumPct),
        percent('The expedite threshold', expediteThresholdPct),
    ];
    for (const f of fields) if (f instanceof Error) return {error: f.message};
    const [min_quorum, threshold, expedite_quorum, expedite_threshold] = fields as string[];

    const votingSeconds = durationFieldSeconds(rules.votingDays, rules.votingUnit);
    if (votingSeconds === undefined) return {error: `The voting period must be a number of ${rules.votingUnit ?? 'days'}.`};
    const expeditedSeconds = durationFieldSeconds(expeditedDays, expeditedUnit);
    if (expeditedSeconds === undefined) return {error: `The expedited period must be a number of ${expeditedUnit ?? 'days'}.`};
    const delay = expediteDelayShortfall(expeditedSeconds, rules, ctx);
    if (delay) return {error: `The expedited period must be at least ${delay}: ${expediteDelayReason(delay)}`};

    const coin = (label: string, amount: string, denom: string): DaoCoin | null | Error => {
        const d = denom || ctx.nativeDenom;
        const decimals = ctx.decimalsOf(d);
        if (decimals === null || decimals === undefined) return amount.trim() === '' ? null : new Error(COIN_NOT_LOADED);
        const micro = toMicro(label, amount, decimals);
        if (micro instanceof Error) return micro;
        return micro === undefined ? null : {denom: d, amount: micro};
    }
    const cost = coin('The proposal cost', rules.costAmount, rules.costDenom);
    if (cost instanceof Error) return {error: cost.message};
    const deposit = coin('The proposal deposit', rules.depositAmount, rules.depositDenom);
    if (deposit instanceof Error) return {error: deposit.message};

    const config: DaoConfig = alignHiddenRules({
        min_quorum,
        threshold,
        voting_period: durationString(votingSeconds),
        allow_expedite: rules.allowExpedite,
        expedited_period: durationString(expeditedSeconds),
        expedite_quorum,
        expedite_threshold,
        open_submission: rules.openSubmission,
        proposal_cost: cost,
        proposal_deposit: deposit,
        deposit_refund_policy: rules.refundPolicy,
        cost_destination: rules.costDestination,
        kept_deposit_destination: rules.keptDepositDestination,
    }, ctx.params);
    const error = validateDaoConfig(config, ctx.params);
    return error ? {error} : {config};
}

const validRatio = (value: string, isThreshold: boolean): boolean => {
    const v = new BigNumber(value);
    return v.isFinite() && v.isGreaterThan(0) && (isThreshold ? v.isLessThan(1) : v.isLessThanOrEqualTo(1));
};

/**
 * The chain checks the expedite settings even when expedite is off, but the form hides them then. So with expedite
 * off they follow the visible ones: the expedite quorum and threshold are never below (or outside the range of) the
 * quorum and threshold, and the expedited period lies between the shortest period allowed and the voting period.
 * Nothing changes with expedite on, or where the hidden values already pass.
 */
export const alignHiddenRules = (config: DaoConfig, params: Pick<DaoParams, 'min_voting_period'>): DaoConfig => {
    if (config.allow_expedite) return config;
    const atLeast = (hidden: string, visible: string, isThreshold: boolean) =>
        validRatio(hidden, isThreshold) && !new BigNumber(hidden).isLessThan(visible) ? hidden : visible;
    let expedited = config.expedited_period;
    try {
        const voting = durationSeconds(config.voting_period);
        let min = 0;
        try { min = durationSeconds(params.min_voting_period); } catch { /* unknown bound: only the voting period caps it */ }
        let current: number;
        try { current = durationSeconds(config.expedited_period); } catch { current = voting; }
        const aligned = Math.min(voting, Math.max(current, min));
        if (aligned !== current) expedited = durationString(aligned);
    } catch {
        // the voting period itself cannot be read: its own error says so
    }
    return {
        ...config,
        expedite_quorum: atLeast(config.expedite_quorum, config.min_quorum, false),
        expedite_threshold: atLeast(config.expedite_threshold, config.threshold, true),
        expedited_period: expedited,
    };
}

const trimNumber = (n: number): string => new BigNumber(n).decimalPlaces(8).toFixed();

/** The rules form of an existing config (a preset a host brings). */
export const rulesFromConfig = (config: DaoConfig, decimalsOf: (denom: string) => number): DaoRulesDraft => {
    const amount = (c?: DaoCoin | null) => (c ? uAmountToBigNumberAmount(c.amount, decimalsOf(c.denom)).toFixed() : '');
    const voting = durationField(durationSeconds(config.voting_period));
    const expedited = durationField(durationSeconds(config.expedited_period));
    return {
        quorumPct: trimNumber(percentFromRatio(config.min_quorum)),
        thresholdPct: trimNumber(percentFromRatio(config.threshold)),
        votingDays: voting.value,
        votingUnit: voting.unit,
        allowExpedite: config.allow_expedite,
        expeditedDays: expedited.value,
        expeditedUnit: expedited.unit,
        expediteQuorumPct: trimNumber(percentFromRatio(config.expedite_quorum)),
        expediteThresholdPct: trimNumber(percentFromRatio(config.expedite_threshold)),
        openSubmission: config.open_submission,
        costAmount: amount(config.proposal_cost),
        costDenom: config.proposal_cost?.denom ?? '',
        depositAmount: amount(config.proposal_deposit),
        depositDenom: config.proposal_deposit?.denom ?? '',
        refundPolicy: config.deposit_refund_policy,
        costDestination: config.cost_destination,
        keptDepositDestination: config.kept_deposit_destination,
    };
}

const isSet = (c?: DaoCoin | null): boolean => !!c && /[1-9]/.test(c.amount);

/**
 * The chain doc's warning: with no cost and no deposit (or a deposit that is always refunded)
 * a proposal is free, so anyone who may submit can keep every open-proposal slot busy.
 */
export const freeProposalsWarning = (config: DaoConfig, maxOpen?: string): string | null => {
    const free = !isSet(config.proposal_cost) && (!isSet(config.proposal_deposit) || config.deposit_refund_policy === 'ALWAYS');
    if (!free) return null;
    const slots = maxOpen ? `all ${maxOpen} open-proposal slots` : 'every open-proposal slot';
    return `Proposals are free here, so anyone allowed to submit can keep ${slots} busy. Fine for a council you trust; for open DAOs add a cost or a deposit that isn't always refunded. A self-owned DAO can only fix this by a proposal.`;
}

// ---------------------------------------------------------------------------
// The draft

export const initialDraft = (input: {creator: string; preset?: CreateDaoPreset; locked?: CreateDaoLocked; ctx?: Pick<CreateDaoContext, 'decimalsOf' | 'nativeDenom' | 'supplyOf'>}): CreateDaoDraft => {
    const {creator, preset} = input;
    const depositDenom = input.locked?.stakingDenom ?? preset?.stakingDenom;
    const decimalsOf = input.ctx?.decimalsOf ?? (() => 6);
    const type = preset?.type ?? 'DAO_TYPE_STATIC_LIST';
    const admin = preset?.admin ?? '';
    const adminChoice: DaoAdminChoice = admin === '' ? 'voters' : admin.toLowerCase() === creator.toLowerCase() ? 'me' : 'other';
    const hasConfig = !!preset?.config;
    const supplyOf = input.ctx?.supplyOf;
    const stakeRules = presetRules('token-community', depositDenom, supplyOf);
    return {
        type,
        name: preset?.name ?? '',
        description: preset?.description ?? '',
        membersText: (preset?.members ?? (creator ? [creator] : [])).join('\n'),
        electorate: preset?.electorate ? {sr_ids: [...preset.electorate.sr_ids], dr_denom: preset.electorate.dr_denom} : {sr_ids: [], dr_denom: ''},
        adminChoice,
        adminAddress: adminChoice === 'other' ? admin : '',
        ...(hasConfig
            ? hostRules(rulesFromConfig(preset!.config!, decimalsOf), type === 'DAO_TYPE_STAKE', depositDenom, input.ctx?.nativeDenom ?? '', supplyOf)
            : {
                presetId: type === 'DAO_TYPE_STAKE' ? 'token-community' : 'simple-majority',
                rules: type === 'DAO_TYPE_STAKE' ? stakeRules : presetRules('simple-majority'),
                // only a deposit actually filled is remembered: one the supply could not give yet is filled later
                presetDepositDenom: type === 'DAO_TYPE_STAKE' ? stakeRules.depositDenom || null : null,
            }),
    };
}

/** Rules a host brings: they show as the preset they match exactly, else with no preset picked. */
const hostRules = (rules: DaoRulesDraft, stake: boolean, stakingDenom: string | undefined, nativeDenom: string, supplyOf?: DaoSupplyOf): Pick<CreateDaoDraft, 'presetId' | 'rules' | 'presetDepositDenom'> => {
    const presetId = matchingRulesPreset(rules, {depositDenom: stake ? stakingDenom : undefined, nativeDenom, supplyOf, stake}) ?? 'custom';
    return {presetId, rules, presetDepositDenom: presetId === 'token-community' ? rules.depositDenom || null : null};
};

/**
 * A draft restored from storage with what the host gave laid over it: every field the preset
 * fills in, and a locked type or staking token, beats whatever was saved. The rest of the saved
 * draft is kept.
 */
export const restoreDraft = (
    saved: CreateDaoDraft | undefined,
    base: CreateDaoDraft,
    locked?: CreateDaoLocked,
    preset?: CreateDaoPreset,
): CreateDaoDraft => {
    if (!saved) return base;
    const win: Partial<CreateDaoDraft> = {};
    if (preset?.type !== undefined || locked?.type) win.type = base.type;
    if (preset?.name !== undefined) win.name = base.name;
    if (preset?.description !== undefined) win.description = base.description;
    if (preset?.members !== undefined) win.membersText = base.membersText;
    if (preset?.electorate !== undefined || locked?.stakingDenom) win.electorate = base.electorate;
    if (preset?.admin !== undefined) { win.adminChoice = base.adminChoice; win.adminAddress = base.adminAddress; }
    if (preset?.config !== undefined) { win.presetId = base.presetId; win.rules = base.rules; }
    return {...base, ...saved, ...win};
}

/**
 * Whether the Token community rules of a draft are still the preset's own: every field as the preset has it, with
 * no deposit or the preset's deposit in whatever token it was filled in with. Only then may the app fill or drop
 * that deposit; rules the user edited are left alone.
 */
const uneditedTokenCommunity = (draft: CreateDaoDraft, supplyOf?: DaoSupplyOf): boolean => {
    if (draft.presetId !== 'token-community') return false;
    // the token the app filled the deposit with; when it remembers none (an older draft, or one that never had a
    // fill) the draft's own deposit coin stands in, so the preset's own deposit still counts as unedited
    const filled = draft.presetDepositDenom || draft.rules.depositDenom || undefined;
    return rulesEdits(draft.rules, presetRules('token-community', filled, supplyOf), '').length === 0;
};

/** The draft with the rules a preset card (or the app) just filled: it remembers which token the deposit is in. */
export const withFilledRules = (draft: CreateDaoDraft, presetId: DaoRulePresetId, rules: DaoRulesDraft, depositDenom: string | undefined, supplyOf?: DaoSupplyOf): CreateDaoDraft => {
    if (presetId === 'custom') return {...draft, presetId, rules};
    const preset = presetRules(presetId, depositDenom, supplyOf);
    const filled = rulesEdits(rules, preset, '').length === 0;
    return {...draft, presetId, rules, ...(filled ? {presetDepositDenom: presetId === 'token-community' ? preset.depositDenom || null : null} : {})};
};

/**
 * The Token community preset pays its deposit in the staking token, which a DAO app only knows
 * once the voters are picked. Once it is known (and again if the voters change token), an
 * unedited Token community preset gets its deposit; edited rules are left alone.
 */
export const withPresetDeposit = (draft: CreateDaoDraft, stakingDenom: string | undefined, supplyOf?: DaoSupplyOf): CreateDaoDraft => {
    if (draft.type !== 'DAO_TYPE_STAKE' || draft.presetId !== 'token-community' || !stakingDenom) return draft;
    if (draft.rules.depositDenom === stakingDenom && draft.rules.depositAmount !== '') return draft;
    if (!uneditedTokenCommunity(draft, supplyOf)) return draft;
    const {depositAmount, depositDenom} = presetRules('token-community', stakingDenom, supplyOf);
    return {...draft, rules: {...draft.rules, depositAmount, depositDenom}, presetDepositDenom: depositDenom || null};
}

// ---------------------------------------------------------------------------
// Validation

/** The staking token the rules' deposit and cost options revolve around (stake DAOs). */
export const stakingDenomOf = (draft: CreateDaoDraft, ctx: Pick<CreateDaoContext, 'sources' | 'lockedStakingDenom'>): string | undefined =>
    draft.type === 'DAO_TYPE_STAKE' ? electorateStakingDenom(draft.electorate, ctx.sources, ctx.lockedStakingDenom) : undefined;

/**
 * Self-owned (no admin) DAOs must be able to vote at creation (chain: "a self-owned dao needs
 * a live electorate"). Returns the reason it cannot, or undefined.
 */
export const liveElectorateError = (draft: CreateDaoDraft, ctx: Pick<CreateDaoContext, 'sources' | 'lockedStakingDenom'>): string | undefined => {
    if (draft.adminChoice !== 'voters') return undefined;
    if (draft.type === 'DAO_TYPE_STATIC_LIST') {
        return validMembers(draft.membersText).length > 0 ? undefined : 'With nobody as admin the DAO needs at least one member who can vote.';
    }
    return summarizeDaoElectorate(draft.electorate, ctx.sources, ctx.lockedStakingDenom).live
        ? undefined
        : 'With nobody as admin the voters must be able to vote from day one: pick a reward that has something staked, or choose an admin who sets it up later.';
}

/** "Another address or DAO" holding the creator's own address. */
const OWN_ADMIN_ERROR = "That's you: pick Me instead.";

export const validateCreateDaoStep = (step: CreateDaoStep, draft: CreateDaoDraft, ctx: CreateDaoContext): string | undefined => {
    switch (step) {
        case 'type':
            return undefined;
        case 'name':
            return validateDaoName(draft.name) ?? validateDaoDescription(draft.description);
        case 'voters': {
            if (draft.type === 'DAO_TYPE_STATIC_LIST') {
                const rows = memberRows(draft.membersText);
                const bad = rows.find(r => r.error);
                if (bad) return `Line ${bad.line}: ${bad.error}.`;
                return validateDaoMembers(rows.map(r => r.address), ctx.params);
            }
            return validateDaoElectorate(draft.electorate, ctx.params)
                ?? validateDaoSources({sources: ctx.sources, electorate: draft.electorate, params: ctx.params, lockedDenom: ctx.lockedStakingDenom, tickerOf: ctx.tickerOf});
        }
        case 'admin':
            if (draft.adminChoice === 'other') {
                const bad = validateDaoAdminAddress(draft.adminAddress);
                if (bad) return bad;
                // the creator here only repeats "Me, for now"
                if (ctx.creator && canonicalAddress(draft.adminAddress.trim()) === canonicalAddress(ctx.creator)) return OWN_ADMIN_ERROR;
            }
            return liveElectorateError(draft, ctx);
        case 'rules': {
            const r = rulesToConfig(draft.rules, {...ctx, stake: draft.type === 'DAO_TYPE_STAKE'});
            return 'error' in r ? r.error : undefined;
        }
        case 'review':
            return CREATE_DAO_STEPS.slice(0, -1).map(s => validateCreateDaoStep(s, draft, ctx)).find(Boolean);
    }
}

/** The first step whose input is not valid, or undefined. */
export const firstInvalidStep = (draft: CreateDaoDraft, ctx: CreateDaoContext): CreateDaoStep | undefined =>
    CREATE_DAO_STEPS.slice(0, -1).find(s => validateCreateDaoStep(s, draft, ctx) !== undefined);

/** The signed address of the admin field: empty when the DAO governs itself. */
export const adminOf = (draft: CreateDaoDraft, creator: string): string =>
    draft.adminChoice === 'voters' ? '' : draft.adminChoice === 'me' ? creator : draft.adminAddress.trim();

/** The MsgCreateDao of a valid draft, or the first problem. */
export const buildCreateDaoFromDraft = (draft: CreateDaoDraft, ctx: CreateDaoContext): {msg: EncodeObject} | {error: string} => {
    const error = validateCreateDaoStep('review', draft, ctx);
    if (error) return {error};
    const stake = draft.type === 'DAO_TYPE_STAKE';
    const rules = rulesToConfig(draft.rules, {...ctx, stake});
    if ('error' in rules) return {error: rules.error};
    return {
        msg: buildCreateDaoMsg({
            creator: ctx.creator,
            admin: adminOf(draft, ctx.creator),
            type: draft.type,
            name: draft.name.trim(),
            description: draft.description,
            config: rules.config,
            members: stake ? [] : validMembers(draft.membersText),
            electorate: stake ? {sr_ids: [...draft.electorate.sr_ids], dr_denom: draft.electorate.dr_denom} : null,
        }),
    };
}

// ---------------------------------------------------------------------------
// Plain words for the review

export const daoFeeDestinationText = (destination: string): string =>
    destination === 'community_pool' ? 'goes to the community pool' : 'is burned';

/** Where the fee goes as the tail of "<amount>, <tail>": a clause that reads after a comma. */
export const daoFeeDestinationTail = (destination: string): string =>
    destination === 'community_pool' ? 'sent to the community pool' : 'burned';

/**
 * The creation fee in words: the amount, where it goes, and what it is paid in. The chain takes it
 * in the transaction fee token when that can be swapped to the fee denom (BZE), otherwise in BZE;
 * a factory token charging a transfer fee adds that on top.
 */
export const daoCreationFeeText = (input: {
    fee: DaoCoin;
    destination: string;
    txFeeDenom: string;
    decimalsOf: (denom: string) => number;
    tickerOf: (denom: string) => string;
}): {amount: string; destination: string; paidIn: string; transferFeeNote?: string} => {
    const {fee, txFeeDenom, decimalsOf, tickerOf} = input;
    const ticker = tickerOf(fee.denom);
    const amount = `${prettyAmount(uAmountToBigNumberAmount(fee.amount, decimalsOf(fee.denom)))} ${ticker}`;
    const same = txFeeDenom === fee.denom;
    return {
        amount,
        destination: daoFeeDestinationText(input.destination),
        paidIn: same
            ? ticker
            : `Your fee token (${tickerOf(txFeeDenom)}) if it can be swapped to ${ticker}, otherwise ${ticker}.`,
        transferFeeNote: !same && txFeeDenom.startsWith('factory/')
            ? `If ${tickerOf(txFeeDenom)} charges a transfer fee, it is added on top.`
            : undefined,
    };
}

/**
 * The sentence under the rules form, rebuilt from the numbers. A stakers DAO (`stake.minExpediteDelay`, the params'
 * `min_expedite_delay`) settles an expedited vote early at the earliest that long after submission; a member list
 * settles it right away.
 */
export const rulesSentence = (config: DaoConfig, voters: string, stake?: {minExpediteDelay: string}): string => {
    const period = durationText(durationSeconds(config.voting_period));
    const q = trimNumber(percentFromRatio(config.min_quorum));
    const t = trimNumber(percentFromRatio(config.threshold));
    const base = `A proposal passes when at least ${q} % of all ${voters} vote and more than ${t} % of the yes and no votes are yes, after ${period}.`;
    if (!config.allow_expedite) return `${base} No expedited voting.`;
    const yes = `With expedite, more than ${trimNumber(percentFromRatio(config.expedite_threshold))} % of ALL ${voters} voting yes`;
    if (!stake) return `${base} ${yes} settles it right away.`;
    const delay = parseDurationSeconds(stake.minExpediteDelay);
    if (delay === 0) return `${base} ${yes} settles it right away.`;
    return `${base} ${yes} settles it early, at the earliest ${delay === null ? 'the minimum expedite delay' : durationText(delay)} after submission.`;
}

/** What a proposal costs and what must be put down with it, in words, from the config that is signed. */
export const describeProposalMoney = (
    config: DaoConfig,
    fmt: {decimalsOf: (denom: string) => number; tickerOf: (denom: string) => string},
): {cost: string; deposit: string} => {
    const coin = (c: DaoCoin) => `${prettyAmount(uAmountToBigNumberAmount(c.amount, fmt.decimalsOf(c.denom)))} ${fmt.tickerOf(c.denom)}`;
    const dest = (d: DaoFundsDestination) => (d === 'BURN' ? 'burned' : "sent to the DAO's treasury");
    const refund: Record<DaoDepositRefundPolicy, string> = {
        ALWAYS: 'returned whatever the result',
        ONLY_PASSED: 'returned only when the proposal passes',
        NEVER: 'never returned',
    };
    return {
        cost: isSet(config.proposal_cost) ? `${coin(config.proposal_cost!)}, paid on submit and ${dest(config.cost_destination)}` : 'None',
        deposit: isSet(config.proposal_deposit)
            ? `${coin(config.proposal_deposit!)}, ${refund[config.deposit_refund_policy]}${config.deposit_refund_policy === 'ALWAYS' ? '' : `; a kept deposit is ${dest(config.kept_deposit_destination)}`}`
            : 'None',
    };
}

// ---------------------------------------------------------------------------
// A SubDAO: a DAO created by another DAO, by proposal or from the admin console

/** A SubDAO's admin is the parent DAO, fixed, so its flow has no Admin step. */
export const CREATE_SUBDAO_STEPS: CreateDaoStep[] = ['type', 'name', 'voters', 'rules', 'review'];

/** The fields of a MsgCreateDao, plain JSON (what `buildCreateDaoMsg` takes), so a host can store them. */
export type CreateDaoArgs = Parameters<typeof buildCreateDaoMsg>[0];

/**
 * The first draft of a SubDAO of `parent` (the parent DAO's address): the parent is creator and admin, the
 * member list starts empty (the parent is not a member of its SubDAO) and a Stakers SubDAO starts with no voters.
 */
export const initialSubDaoDraft = (input: {parent: string; ctx?: Pick<CreateDaoContext, 'decimalsOf' | 'nativeDenom'>}): CreateDaoDraft => ({
    ...initialDraft({creator: input.parent, preset: {admin: input.parent, members: []}, ctx: input.ctx}),
    votersLater: true,
});

/** A Stakers SubDAO that waits for its voters: the chain accepts an empty electorate when another DAO is the admin. */
export const subDaoHasNoVoters = (draft: CreateDaoDraft): boolean => draft.type === 'DAO_TYPE_STAKE' && draft.votersLater === true;

/**
 * Decision of the SubDAO design: with no voters yet the rules preset asks no deposit (there is no staking token
 * to take it in). An unedited Token community preset loses the deposit it got from rewards picked before.
 */
export const withoutVotersDeposit = (draft: CreateDaoDraft, supplyOf?: DaoSupplyOf): CreateDaoDraft => {
    if (!subDaoHasNoVoters(draft) || draft.presetId !== 'token-community' || draft.rules.depositAmount === '') return draft;
    if (!uneditedTokenCommunity(draft, supplyOf)) return draft;
    return {...draft, rules: {...draft.rules, depositAmount: '', depositDenom: ''}, presetDepositDenom: null};
}

const NO_ELECTORATE: DaoStakeElectorate = {sr_ids: [], dr_denom: ''};

/** The draft as it is sent: a SubDAO with no voters yet carries no electorate, whatever was picked before. */
const subDaoSent = (draft: CreateDaoDraft): CreateDaoDraft => (subDaoHasNoVoters(draft) ? {...draft, electorate: NO_ELECTORATE} : draft);

/** The checks of one step of a SubDAO's flow (`ctx.creator` is the parent DAO). */
export const validateSubDaoStep = (step: CreateDaoStep, draft: CreateDaoDraft, ctx: CreateDaoContext): string | undefined => {
    switch (step) {
        case 'admin':
            return undefined;
        case 'voters':
            if (subDaoHasNoVoters(draft)) return undefined;
            if (draft.type === 'DAO_TYPE_STAKE' && draft.electorate.sr_ids.length === 0 && draft.electorate.dr_denom === '') {
                return 'Pick at least one staking reward, or choose "None yet".';
            }
            return validateCreateDaoStep('voters', draft, ctx);
        case 'review':
            return CREATE_SUBDAO_STEPS.slice(0, -1).map(s => validateSubDaoStep(s, draft, ctx)).find(Boolean);
        default:
            return validateCreateDaoStep(step, draft, ctx);
    }
}

/** The MsgCreateDao fields of a valid SubDAO draft (creator = admin = the parent DAO), or the first problem. */
export const subDaoArgsFromDraft = (draft: CreateDaoDraft, ctx: CreateDaoContext): {args: CreateDaoArgs} | {error: string} => {
    const error = validateSubDaoStep('review', draft, ctx);
    if (error) return {error};
    const sent = subDaoSent(draft);
    const stake = sent.type === 'DAO_TYPE_STAKE';
    const rules = rulesToConfig(sent.rules, {...ctx, stake});
    if ('error' in rules) return {error: rules.error};
    return {
        args: {
            creator: ctx.creator,
            admin: ctx.creator,
            type: sent.type,
            name: sent.name.trim(),
            description: sent.description,
            config: rules.config,
            members: stake ? [] : validMembers(sent.membersText),
            electorate: stake ? {sr_ids: [...sent.electorate.sr_ids], dr_denom: sent.electorate.dr_denom} : null,
        },
    };
}

/** The name of the rules preset a config matches (the deposit and cost aside), else "Custom rules". */
export const rulesPresetName = (config: Pick<DaoConfig, 'min_quorum' | 'threshold' | 'voting_period' | 'allow_expedite' | 'expedite_quorum' | 'expedite_threshold'>): string => {
    const same = (a: string, b: string) => new BigNumber(a).isEqualTo(b);
    let days: number;
    try {
        days = durationSeconds(config.voting_period) / 86_400;
    } catch {
        return 'Custom rules';
    }
    for (const id of ['small-council', 'simple-majority', 'token-community'] as const) {
        const r = presetRules(id);
        const match = same(percentFromRatio(config.min_quorum).toString(), r.quorumPct)
            && same(percentFromRatio(config.threshold).toString(), r.thresholdPct)
            && same(String(days), r.votingDays)
            && config.allow_expedite === r.allowExpedite
            && (!r.allowExpedite || (same(percentFromRatio(config.expedite_quorum).toString(), r.expediteQuorumPct)
                && same(percentFromRatio(config.expedite_threshold).toString(), r.expediteThresholdPct)));
        if (match) return DAO_RULE_PRESETS.find(p => p.id === id)!.name;
    }
    return 'Custom rules';
}

// ---------------------------------------------------------------------------
// The rules form: presets, what was edited, which fields show, and the error of each field

/** A preset of the rules form: a card that fills every field. */
export interface DaoRulesPreset {
    id: string;
    name: string;
    /** The short line under the name. */
    line: string;
    /** The ⓘ text of the card. */
    tip?: string;
    rules: DaoRulesDraft;
    /** The edited bar's words when the fields differ from this preset (default "Edited from <name>"). */
    editedFrom?: string;
    /** The bar's button (default "Reset to <name>"). */
    resetLabel?: string;
}

/**
 * The presets of the rules form: Small council and Simple majority, plus Token community for a Stakers DAO only
 * (a member list has no token). Its deposit is in `depositDenom` and follows that token's supply (none without them).
 */
export const daoRulesPresets = (input: {stake: boolean; depositDenom?: string; supplyOf?: DaoSupplyOf}): DaoRulesPreset[] =>
    DAO_RULE_PRESETS
        .filter((p) => input.stake || p.id !== 'token-community')
        .map((p) => ({id: p.id, name: p.name, line: p.forWhom, tip: p.summary, rules: presetRules(p.id, input.depositDenom, input.supplyOf)}));

/** A field of the rules form as the user sees it (an amount and its coin are one field). */
export type DaoRulesField =
    | 'quorumPct' | 'thresholdPct' | 'votingDays'
    | 'allowExpedite' | 'expeditedDays' | 'expediteQuorumPct' | 'expediteThresholdPct'
    | 'openSubmission'
    | 'cost' | 'costDestination'
    | 'deposit' | 'refundPolicy' | 'keptDepositDestination';

/** The form's fields in their order (Voting, Expedited, Who can propose, Proposal cost, Deposit). */
export const DAO_RULES_FIELDS: DaoRulesField[] = [
    'quorumPct', 'thresholdPct', 'votingDays',
    'allowExpedite', 'expeditedDays', 'expediteQuorumPct', 'expediteThresholdPct',
    'openSubmission',
    'cost', 'costDestination',
    'deposit', 'refundPolicy', 'keptDepositDestination',
];

/** Whether an amount asks for something: a number above zero ("0" and "" mean none). */
export const rulesAmountSet = (amount: string): boolean => NUMBER.test(amount.trim()) && new BigNumber(amount.trim()).isGreaterThan(0);

/**
 * The fields the form shows for these rules. Expedite off hides its three fields; no cost hides where it goes; no
 * deposit hides when it comes back and where a kept one goes, and a deposit that is always returned is never kept.
 */
export const visibleRulesFields = (rules: DaoRulesDraft): DaoRulesField[] => {
    const cost = rulesAmountSet(rules.costAmount);
    const deposit = rulesAmountSet(rules.depositAmount);
    return DAO_RULES_FIELDS.filter((f) => {
        switch (f) {
            case 'expeditedDays':
            case 'expediteQuorumPct':
            case 'expediteThresholdPct':
                return rules.allowExpedite;
            case 'costDestination':
                return cost;
            case 'refundPolicy':
                return deposit;
            case 'keptDepositDestination':
                return deposit && rules.refundPolicy !== 'ALWAYS';
            default:
                return true;
        }
    });
};

const sameNumber = (a: string, b: string): boolean => {
    const x = a.trim();
    const y = b.trim();
    if (NUMBER.test(x) && NUMBER.test(y)) return new BigNumber(x).isEqualTo(y);
    return x === y;
};

const sameCoin = (amountA: string, denomA: string, amountB: string, denomB: string, nativeDenom: string): boolean => {
    const setA = rulesAmountSet(amountA);
    const setB = rulesAmountSet(amountB);
    if (!setA && !setB) return true;
    if (setA !== setB) return false;
    return sameNumber(amountA, amountB) && (denomA || nativeDenom) === (denomB || nativeDenom);
};

/** Two durations as the same length of time (168 hours = 7 days); text that is not a number compared as text. */
const sameDuration = (a: string, unitA: DaoDurationUnit | undefined, b: string, unitB: DaoDurationUnit | undefined): boolean => {
    const x = durationFieldSeconds(a, unitA);
    const y = durationFieldSeconds(b, unitB);
    return x !== undefined && y !== undefined ? x === y : a.trim() === b.trim() && (unitA ?? 'days') === (unitB ?? 'days');
};

/** Whether one field says the same in both rules (numbers compared as numbers, no coin = no coin, '' = the native coin). */
export const sameRulesField = (field: DaoRulesField, a: DaoRulesDraft, b: DaoRulesDraft, nativeDenom: string): boolean => {
    switch (field) {
        case 'cost':
            return sameCoin(a.costAmount, a.costDenom, b.costAmount, b.costDenom, nativeDenom);
        case 'deposit':
            return sameCoin(a.depositAmount, a.depositDenom, b.depositAmount, b.depositDenom, nativeDenom);
        case 'votingDays':
            return sameDuration(a.votingDays, a.votingUnit, b.votingDays, b.votingUnit);
        case 'expeditedDays':
            return sameDuration(a.expeditedDays, a.expeditedUnit, b.expeditedDays, b.expeditedUnit);
        case 'allowExpedite':
        case 'openSubmission':
        case 'refundPolicy':
        case 'costDestination':
        case 'keptDepositDestination':
            return a[field] === b[field];
        default:
            return sameNumber(a[field], b[field]);
    }
};

/** The fields shown for `rules` that differ from `base`, in form order. Hidden fields never count. */
export const rulesEdits = (rules: DaoRulesDraft, base: DaoRulesDraft, nativeDenom: string): DaoRulesField[] =>
    visibleRulesFields(rules).filter((f) => !sameRulesField(f, rules, base, nativeDenom));

/** What the presets are compared in: the Token community deposit's token and that token's supply. */
export interface DaoPresetMatchContext {
    depositDenom?: string;
    nativeDenom: string;
    supplyOf?: DaoSupplyOf;
    /** false: a member list, which is never matched to the Token community preset (it has no token). */
    stake?: boolean;
}

/** The preset whose fields the rules match exactly, if one does. */
export const matchingRulesPreset = (
    rules: DaoRulesDraft,
    ctx: DaoPresetMatchContext,
): Exclude<DaoRulePresetId, 'custom'> | undefined =>
    DAO_RULE_PRESETS
        .filter((p) => ctx.stake !== false || p.id !== 'token-community')
        .find((p) => rulesEdits(rules, presetRules(p.id, ctx.depositDenom, ctx.supplyOf), ctx.nativeDenom).length === 0)?.id;

/** Whether the rules differ from the preset they started from (rules with no preset count as the user's own). */
export const isRulesEdited = (presetId: DaoRulePresetId, rules: DaoRulesDraft, ctx: DaoPresetMatchContext): boolean =>
    presetId === 'custom' || rulesEdits(rules, presetRules(presetId, ctx.depositDenom, ctx.supplyOf), ctx.nativeDenom).length > 0;

/** The rules' short name for summaries: "<preset>", "<preset>, edited", or "Custom rules" when no preset fits. */
export const rulesPresetLabel = (presetId: DaoRulePresetId, rules: DaoRulesDraft, ctx: DaoPresetMatchContext): string => {
    const id = presetId === 'custom' ? matchingRulesPreset(rules, ctx) : presetId;
    const name = DAO_RULE_PRESETS.find((p) => p.id === id)?.name;
    if (!id || !name) return 'Custom rules';
    return isRulesEdited(id, rules, ctx) ? `${name}, edited` : name;
};

/**
 * The problem of each field the form shows, in field words, so the message can sit under its field. A hidden field
 * never has one: it follows the visible ones (see `alignHiddenRules`).
 */
export const rulesFieldErrors = (
    rules: DaoRulesDraft,
    ctx: DaoRulesContext & {tickerOf?: (denom: string) => string},
): Partial<Record<DaoRulesField, string>> => {
    const errors: Partial<Record<DaoRulesField, string>> = {};
    const pct = (value: string): BigNumber | undefined => (NUMBER.test(value.trim()) ? new BigNumber(value.trim()) : undefined);
    let min: number | undefined;
    let max: number | undefined;
    try {
        min = durationSeconds(ctx.params.min_voting_period);
        max = durationSeconds(ctx.params.max_voting_period);
    } catch {
        min = max = undefined;
    }

    const quorum = pct(rules.quorumPct);
    if (!quorum) errors.quorumPct = 'Enter a percentage.';
    else if (!quorum.isGreaterThan(0) || quorum.isGreaterThan(100)) errors.quorumPct = 'Above 0 % and at most 100 %.';
    const threshold = pct(rules.thresholdPct);
    if (!threshold) errors.thresholdPct = 'Enter a percentage.';
    else if (!threshold.isGreaterThan(0) || !threshold.isLessThan(100)) errors.thresholdPct = 'Above 0 % and below 100 %.';
    const voting = durationFieldSeconds(rules.votingDays, rules.votingUnit);
    if (voting === undefined) errors.votingDays = `Enter a number of ${rules.votingUnit ?? 'days'}.`;
    else if (min !== undefined && max !== undefined && (voting < min || voting > max)) errors.votingDays = `Between ${durationText(min)} and ${durationText(max)}.`;

    if (rules.allowExpedite) {
        const expedited = durationFieldSeconds(rules.expeditedDays, rules.expeditedUnit);
        if (expedited === undefined) errors.expeditedDays = `Enter a number of ${rules.expeditedUnit ?? 'days'}.`;
        else {
            // a voting time shorter than the stakers delay leaves no expedited voting time that fits: say why
            const noFit = voting !== undefined ? expediteDelayShortfall(voting, rules, ctx) : undefined;
            const delay = expediteDelayShortfall(expedited, rules, ctx);
            if (noFit && (delay || expedited > voting!)) {
                errors.expeditedDays = `No expedited voting time fits: it must be at most the voting time (${durationText(voting!)}) and at least ${noFit}, because ${expediteDelayReason(noFit)} Make the voting time at least ${noFit}, or turn expedited proposals off.`;
            }
            else if (voting !== undefined && expedited > voting) errors.expeditedDays = `At most the voting duration (${durationText(voting)}).`;
            else if (min !== undefined && expedited < min) errors.expeditedDays = `At least ${durationText(min)}.`;
            else if (delay) errors.expeditedDays = `At least ${delay}: ${expediteDelayReason(delay)}`;
        }
        const eq = pct(rules.expediteQuorumPct);
        if (!eq) errors.expediteQuorumPct = 'Enter a percentage.';
        else if (!eq.isGreaterThan(0) || eq.isGreaterThan(100)) errors.expediteQuorumPct = 'Above 0 % and at most 100 %.';
        else if (quorum && eq.isLessThan(quorum)) errors.expediteQuorumPct = `At least the turnout for a normal vote (${rules.quorumPct.trim()} %).`;
        const et = pct(rules.expediteThresholdPct);
        if (!et) errors.expediteThresholdPct = 'Enter a percentage.';
        else if (!et.isGreaterThan(0) || !et.isLessThan(100)) errors.expediteThresholdPct = 'Above 0 % and below 100 %.';
        else if (threshold && et.isLessThan(threshold)) errors.expediteThresholdPct = `At least the yes share for a normal vote (${rules.thresholdPct.trim()} %).`;
    }

    const coin = (amount: string, denom: string): string | undefined => {
        const trimmed = amount.trim();
        if (trimmed === '') return undefined;
        if (!NUMBER.test(trimmed)) return 'Enter an amount (0 = none).';
        const d = denom || ctx.nativeDenom;
        const decimals = ctx.decimalsOf(d);
        if (decimals === null || decimals === undefined) return COIN_NOT_LOADED;
        if ((new BigNumber(trimmed).decimalPlaces() ?? 0) > decimals) {
            const ticker = ctx.tickerOf?.(d) ?? 'This coin';
            return decimals === 0 ? `${ticker} has no decimals.` : `${ticker} has at most ${decimals} decimals.`;
        }
        return undefined;
    };
    const cost = coin(rules.costAmount, rules.costDenom);
    if (cost) errors.cost = cost;
    const deposit = coin(rules.depositAmount, rules.depositDenom);
    if (deposit) errors.deposit = deposit;
    return errors;
};

/** How many shown fields of these rules have a problem (the Continue line: "Fix n fields to continue."). */
export const rulesFieldErrorCount = (
    rules: DaoRulesDraft,
    ctx: DaoRulesContext,
): number => {
    const errors = rulesFieldErrors(rules, ctx);
    return visibleRulesFields(rules).filter((f) => errors[f]).length;
};
