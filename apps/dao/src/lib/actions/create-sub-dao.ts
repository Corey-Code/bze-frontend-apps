import BigNumber from 'bignumber.js';
import type {EncodeObject} from '@bze/bzejs/types';
import {
    buildCreateDaoMsg, validateDaoConfig, validateDaoDescription, validateDaoElectorate, validateDaoElectorateKind,
    validateDaoMembers, validateDaoName,
    type CreateDaoArgs, type CreateDaoDraft, type DaoCoin, type DaoConfig, type DaoType,
} from '@bze/bze-ui-kit';
import {MSG_SEND_TYPE_URL} from './pay';
import type {ActionContext, ActionEntry, ActionFields} from './types';

export const CREATE_SUB_DAO_ID = 'create-sub-dao';
export const CREATE_DAO_TYPE_URL = '/bze.dao.MsgCreateDao';

/**
 * What the action stores (both plain text, so the composer's draft keeps it): `args`, the MsgCreateDao fields the
 * creation wizard built (JSON), and `draft`, the wizard's own state, so Edit reopens it filled in.
 */
export interface CreateSubDaoFields extends ActionFields {
    args: string;
    draft: string;
}

const UNREADABLE = 'The saved SubDAO could not be read. Remove this action and add it again.';
const TYPES: readonly DaoType[] = ['DAO_TYPE_STATIC_LIST', 'DAO_TYPE_STAKE'];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string');

/** The stored MsgCreateDao fields, every one checked for its shape (a stored draft is untrusted); a sentence when they are not. */
function argsFromField(text: string | undefined): CreateDaoArgs | string {
    if (!text) return 'Set the SubDAO up first.';
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        return UNREADABLE;
    }
    if (!isObject(data)) return UNREADABLE;
    const {creator, admin, type, name, description, config, members, electorate} = data;
    if (typeof creator !== 'string' || typeof admin !== 'string' || typeof name !== 'string' || typeof description !== 'string') return UNREADABLE;
    if (!TYPES.includes(type as DaoType) || !isObject(config) || !isStrings(members)) return UNREADABLE;
    if (electorate !== null && !(isObject(electorate) && isStrings(electorate.sr_ids) && typeof electorate.dr_denom === 'string')) return UNREADABLE;
    return {
        creator, admin, type: type as DaoType, name, description, config: config as unknown as DaoConfig, members,
        electorate: electorate === null ? null : {sr_ids: [...(electorate.sr_ids as string[])], dr_denom: electorate.dr_denom as string},
    };
}

/** The wizard's state of a stored action, to reopen it on Review; undefined when there is none or it cannot be read. */
export function draftFromField(text: string | undefined): CreateDaoDraft | undefined {
    if (!text) return undefined;
    try {
        const data: unknown = JSON.parse(text);
        return isObject(data) && typeof data.name === 'string' && TYPES.includes(data.type as DaoType) && isObject(data.rules) && isObject(data.electorate)
            ? data as unknown as CreateDaoDraft
            : undefined;
    } catch {
        return undefined;
    }
}

/** The action's fields from what the wizard handed back. */
export const subDaoFields = (added: {args: CreateDaoArgs; draft: CreateDaoDraft}): CreateSubDaoFields => ({
    args: JSON.stringify(added.args),
    draft: JSON.stringify(added.draft),
});

const hasFee = (ctx: ActionContext): boolean => /[1-9]/.test(ctx.params.dao_creation_fee.amount);

const heldOf = (ctx: ActionContext, denom: string): BigNumber | null => {
    if (ctx.treasury === null) return null;
    return ctx.treasury.filter((c) => c.denom === denom).reduce((total, c) => total.plus(c.amount), new BigNumber(0));
};

/** The creation fee, in words ("50,000 BZE"). */
export const creationFeeText = (ctx: Pick<ActionContext, 'params' | 'decimalsOf' | 'ticker'>): string => {
    const {denom, amount} = ctx.params.dao_creation_fee;
    const decimals = ctx.decimalsOf(denom);
    return `${new BigNumber(amount).shiftedBy(-(decimals ?? 0)).toFormat()} ${ctx.ticker(denom)}`;
};

function check(args: CreateDaoArgs, ctx: ActionContext): string | undefined {
    try {
        return checkArgs(args, ctx);
    } catch {
        // a config whose values cannot even be read (a stored draft is untrusted)
        return UNREADABLE;
    }
}

function checkArgs(args: CreateDaoArgs, ctx: ActionContext): string | undefined {
    if (args.creator !== ctx.dao.address || args.admin !== ctx.dao.address) return `This SubDAO was set up for another DAO, not ${ctx.dao.name}. Remove it and add it again.`;
    const members = args.members ?? [];
    return validateDaoName(args.name)
        ?? validateDaoDescription(args.description ?? '')
        ?? validateDaoConfig(args.config, ctx.params)
        ?? validateDaoElectorateKind(args.type, members, args.electorate)
        // the chain refuses an empty member list even when another DAO is the admin; only stakers may start with none
        ?? (args.type === 'DAO_TYPE_STATIC_LIST' ? validateDaoMembers(members, ctx.params) : validateDaoElectorate(args.electorate, ctx.params));
}

/**
 * Create a SubDAO: a new DAO whose creator and admin are this DAO. The fee (`dao_creation_fee`) leaves this DAO's
 * treasury in its own token when the action runs (the DAO is never the transaction's fee payer, so no fee-token
 * swap). A short treasury is a warning in a proposal and an error when the actions run at once.
 * The fields are built by the creation wizard (ui-kit `CreateDaoFlow` in its SubDAO mode), opened in a dialog.
 */
export const createSubDaoEntry: ActionEntry = {
    id: CREATE_SUB_DAO_ID,
    label: 'Create a SubDAO',
    description: 'A new DAO that this DAO runs.',
    // only where the page read what the wizard needs; never on a bare list
    available: (_dao, ctx) => !!ctx,
    initialFields: () => ({args: '', draft: ''}),
    validate(fields, ctx) {
        const args = argsFromField(fields.args);
        if (typeof args === 'string') return args;
        const problem = check(args, ctx);
        if (problem) return problem;
        if (ctx.runsNow && hasFee(ctx)) {
            const held = heldOf(ctx, ctx.params.dao_creation_fee.denom);
            if (held === null) return 'The treasury could not be read, so the creation fee cannot be checked. Try again in a moment.';
            if (held.lt(ctx.params.dao_creation_fee.amount)) return `The treasury holds less than the ${creationFeeText(ctx)} creation fee. Add funds first: this runs now, all or nothing.`;
        }
        return undefined;
    },
    warnings(fields, ctx) {
        if (ctx.runsNow || !hasFee(ctx)) return [];
        const held = heldOf(ctx, ctx.params.dao_creation_fee.denom);
        if (held === null || held.gte(ctx.params.dao_creation_fee.amount)) return [];
        return [`The treasury holds less than the ${creationFeeText(ctx)} creation fee today. The proposal can still be submitted; if the treasury is short when it runs, creating the SubDAO fails and can be retried until the retry deadline.`];
    },
    build(fields, ctx) {
        const args = argsFromField(fields.args);
        if (typeof args === 'string') throw new Error(args);
        const problem = check(args, ctx);
        if (problem) throw new Error(problem);
        // a SubDAO saved before names were trimmed
        return buildCreateDaoMsg({...args, name: args.name.trim()});
    },
};

const isSend = (msg: EncodeObject): msg is EncodeObject & {value: {fromAddress?: string; amount?: DaoCoin[]}} => msg.typeUrl === MSG_SEND_TYPE_URL;

/**
 * What a list of built messages takes from the DAO's treasury: its own payments, plus the creation fee of every
 * SubDAO it creates. The SubDAO wizard adds its own fee to this to warn about a short treasury.
 */
export function treasurySpend(
    msgs: readonly EncodeObject[],
    ctx: {dao: Pick<ActionContext['dao'], 'address'>; params: Pick<ActionContext['params'], 'dao_creation_fee'>},
): DaoCoin[] {
    const totals = new Map<string, BigNumber>();
    const add = (denom: string, amount: BigNumber.Value) => totals.set(denom, (totals.get(denom) ?? new BigNumber(0)).plus(amount));
    for (const msg of msgs) {
        if (isSend(msg) && msg.value.fromAddress?.toLowerCase() === ctx.dao.address.toLowerCase()) {
            for (const coin of msg.value.amount ?? []) add(coin.denom, coin.amount);
        }
        if (msg.typeUrl === CREATE_DAO_TYPE_URL && /[1-9]/.test(ctx.params.dao_creation_fee.amount)) {
            add(ctx.params.dao_creation_fee.denom, ctx.params.dao_creation_fee.amount);
        }
    }
    return [...totals].map(([denom, amount]) => ({denom, amount: amount.toFixed(0)}));
}
