import {plural as pluralWord, type Dao, type DaoCoin} from '@bze/bze-ui-kit';
import {subDaoSummary, type MsgAction} from '../proposal-describe';
import {shortAddress} from '../format';

const n = (value: number): string => value.toLocaleString('en-US');

/**
 * The counter under a text field: "34 / 140 characters", or "Too long: 152 / 140 characters". The count is the
 * UTF-8 byte length (the chain's limit), shown as characters: an accent or an emoji counts 2–4.
 */
export function bytesLine(used: number, max: number): {text: string; over: boolean} {
    return used > max
        ? {text: `Too long: ${n(used)} / ${n(max)} characters`, over: true}
        : {text: `${n(used)} / ${n(max)} characters`, over: false};
}

/**
 * The size line under the actions, only when it has something to say: nothing while the packed messages are
 * under 80 % of `max_proposal_bytes`, a warning from there, and the danger line once the bytes or the action
 * count (`max_msgs_per_proposal`) are over the limit.
 */
export function sizeLine(size: number, maxBytes: number, count: number, maxActions: number): {level: 'ok' | 'near' | 'over'; text: string | null} {
    if (size > maxBytes) return {level: 'over', text: `${n(size)} of ${n(maxBytes)} bytes: remove an action or make one smaller`};
    if (count > maxActions) return {level: 'over', text: `${n(count)} of ${n(maxActions)} actions: remove an action`};
    // 80 %, in integers so exactly 80 % warns
    if (maxBytes > 0 && size * 5 >= maxBytes * 4) return {level: 'near', text: `Actions are near the size limit (${n(size)} of ${n(maxBytes)} bytes).`};
    return {level: 'ok', text: null};
}

/** "2 of 10 proposal slots are in use.", "1 of 10 proposal slots is in use." */
export const slotsLine = (open: number, max: number): string => `${n(open)} of ${n(max)} proposal slots ${pluralWord(open, 'is', 'are')} in use.`;

/** The picker's subtitle: "<DAO> · Member list · governs itself". */
export function pickerSubtitle(dao: Pick<Dao, 'name' | 'type' | 'admin' | 'address'>): string {
    const type = dao.type === 'DAO_TYPE_STAKE' ? 'Stakers' : 'Member list';
    return `${dao.name} · ${type} · ${dao.admin === dao.address ? 'governs itself' : 'has an admin'}`;
}

/** What accepting another DAO's nomination means, in the one line of its cards (F7): "<Y>'s proposals will act for <X>, its treasury included." */
export const acceptLine = (nominee: string, nominating: string): string => `${nominee}'s proposals will act for ${nominating}, its treasury included.`;

export type TokenAction = Extract<MsgAction, {type: 'token_change_admin' | 'token_mint' | 'token_burn' | 'token_set_metadata'}>;

/**
 * A token message's title, the same on the proposal page and in the composer: "Make <account> the admin of HONEY",
 * "Mint 5,000 HONEY to <account>", "Burn 5,000 HONEY", "Change HONEY's name / logo / description". `who` names an account.
 */
export const isTokenAction = (action: MsgAction): action is TokenAction => action.type.startsWith('token_');

export function tokenTitle(action: TokenAction, formatCoin: (coin: DaoCoin) => string, who: (address: string) => string): string {
    switch (action.type) {
        case 'token_change_admin':
            return action.newAdmin ? `Make ${who(action.newAdmin)} the admin of ${action.token}` : `Give up the admin of ${action.token}`;
        case 'token_mint':
            return `Mint ${formatCoin(action.coin)} to ${who(action.to)}`;
        case 'token_burn':
            return `Burn ${formatCoin(action.coin)}`;
        case 'token_set_metadata':
            return `Change ${action.token}'s name / logo / description`;
    }
}

/** What giving up a token's admin does: the chain turns minting off, and only its governance can name a new admin (MsgSetDenomAdmin). */
export const TOKEN_RENOUNCE_NOTE = 'The DAO can no longer mint it or change it, and only chain governance can assign a new admin.';

/** A piece of an action card's detail line; `strong` pieces are bold. */
export interface Segment {
    text: string;
    strong?: boolean;
}

export interface CardTextContext {
    formatCoin: (coin: DaoCoin) => string;
    /** The connected wallet: its address reads "(you)". */
    wallet: string | null;
    /** A label for an address (the DAO's own name), if one is known. */
    nameOf: (address: string) => string | undefined;
    /** The name of a DAO a message names by number. */
    daoName: (id: string) => string;
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** An address in a card: its label, else the short address, with "(you)" for the wallet. */
function who(address: string, ctx: CardTextContext): Segment[] {
    const you = !!ctx.wallet && ctx.wallet.toLowerCase() === address.toLowerCase();
    return [{text: ctx.nameOf(address) ?? shortAddress(address), strong: true}, ...(you ? [{text: ' (you)'}] : [])];
}

function people(verb: string, list: string[], ctx: CardTextContext): Segment[] {
    if (list.length === 1) return [{text: `${verb} `}, ...who(list[0], ctx)];
    return [{text: `${verb} `}, {text: `${list.length} addresses`, strong: true}];
}

/**
 * The detail line of an action card, read from the built message (what is signed, not what was typed):
 * "<strong>50,000 HONEY</strong> to bze1mm…d3sk", "Add <strong>bze1…7xq4</strong> (you)".
 */
export function cardDetail(action: MsgAction, ctx: CardTextContext): Segment[] {
    switch (action.type) {
        case 'send':
            return [{text: action.amount.map(ctx.formatCoin).join(', ') || 'Nothing', strong: true}, {text: ' to '}, ...who(action.to, ctx)];
        case 'update_config':
            return action.changes.length === 0
                ? [{text: 'The same rules as today'}]
                : [{text: `${plural(action.changes.length, 'setting')} change: `}, {text: action.changes.map((c) => c.label).join(', '), strong: true}];
        case 'update_metadata':
            return [{text: 'Name: '}, {text: action.name, strong: true}, ...(action.description ? [] : [{text: ', no description'}])];
        case 'update_members': {
            const add = action.add.length > 0 ? people('Add', action.add, ctx) : [];
            const remove = action.remove.length > 0 ? people(add.length > 0 ? ', remove' : 'Remove', action.remove, ctx) : [];
            return [...add, ...remove];
        }
        case 'update_electorate': {
            const parts = [
                ...(action.srIds.length > 0 ? [plural(action.srIds.length, 'staking reward')] : []),
                ...(action.drDenom ? ['the Denom Reward'] : []),
            ];
            return parts.length === 0 ? [{text: 'No sources'}] : [{text: 'Votes with '}, {text: parts.join(' and '), strong: true}];
        }
        case 'nominate_admin':
            return action.toVoters ? [{text: 'Hand it to its own voters'}] : [{text: 'Nominate '}, ...who(action.nominee, ctx)];
        case 'withdraw_nomination':
            return [{text: 'Cancel the pending nomination'}];
        case 'accept_admin':
            return [{text: acceptLine(ctx.nameOf(action.nominee) ?? shortAddress(action.nominee), ctx.daoName(action.daoId))}];
        case 'admin_execute':
            return [{text: plural(action.actions.length, 'action'), strong: true}, {text: ` as ${ctx.daoName(action.daoId)}`}];
        case 'create_sub_dao':
            return [{text: action.name, strong: true}, {text: ` · ${subDaoSummary(action)}`}];
        case 'token_change_admin':
            return action.newAdmin
                ? [{text: 'Make '}, ...who(action.newAdmin, ctx), {text: ' the admin of '}, {text: action.token, strong: true}]
                : [{text: 'Give up the admin of '}, {text: action.token, strong: true}];
        case 'token_mint':
            return [{text: 'Mint '}, {text: ctx.formatCoin(action.coin), strong: true}, {text: ' to '}, ...who(action.to, ctx)];
        case 'token_burn':
            return [{text: 'Burn '}, {text: ctx.formatCoin(action.coin), strong: true}];
        case 'token_set_metadata':
            return [{text: 'Change '}, {text: action.token, strong: true}, {text: "'s name / logo / description"}];
        case 'other':
            return [{text: action.title, strong: true}];
    }
}
