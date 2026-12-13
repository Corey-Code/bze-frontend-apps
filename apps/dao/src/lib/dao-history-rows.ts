import type {DaoCoin, DaoProposalMessage} from '@bze/bze-ui-kit';
import {actionPhrase, type ReviewContext} from './admin/review';
import {describeDaoEvent, eventKind, fieldName, type DescribedEvent, type EventIcon, type HistoryContext} from './dao-history';
import type {ScanDaoEvent} from './dao-types';
import {configValueText, describeMessage, type MsgAction} from './proposal-describe';
import {snakeKeys} from './proposal-model';

// The rows of a DAO's History tab as Scan's `include=proposals` answers them: the DAO's changes with the new
// values read from the message that made them (for a proposal's change, from the proposal's messages), and the
// settles of its proposals. An older answer (no `message`,
// no settles) still reads as the plain changes. Everything read here is untrusted chain text: it only ever becomes
// strings, never markup.

/** The `type` Scan gives the settle rows of the DAO's proposals. */
export const PROPOSAL_SETTLED = 'ProposalSettled';

export type HistoryIcon = EventIcon | 'proposal';

export interface DescribedRow extends Omit<DescribedEvent, 'icon'> {
    icon: HistoryIcon;
    /** The proposal the row links to: the one settled, or the one whose settle made this change; null for none. */
    proposalId: string | null;
}

export interface HistoryRowContext extends HistoryContext {
    /** The DAO the history is of: a message that names another DAO says nothing about this one. */
    daoId: string;
    formatCoin: (coin: DaoCoin) => string;
}

type Body = Record<string, unknown>;

const isObject = (v: unknown): v is Body => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A proposal id as Scan or the chain writes it (a number, or a decimal string); null for anything else. */
function proposalIdOf(value: unknown): string | null {
    const raw = typeof value === 'number' ? String(value) : typeof value === 'string' ? value : '';
    return /^[0-9]{1,18}$/.test(raw) && /[1-9]/.test(raw) ? raw.replace(/^0+/, '') : null;
}

const fieldsOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((f): f is string => typeof f === 'string' && f !== '') : []);

/**
 * The one message of `typeUrl` for this DAO in a stored body: the body itself (stored without its `@type`, so
 * `untyped` tells it by its fields) or a message nested in it (an admin execute's or an authz exec's `msgs`, which
 * carry their `@type`). Null when there is none, or more than one: then the row keeps its plain words.
 */
function messageOf(message: unknown, typeUrl: string, untyped: (body: Body) => boolean, daoId: string): Body | null {
    const found: Body[] = [];
    const visit = (value: unknown, top: boolean, depth: number) => {
        if (!isObject(value) || depth > 4) return;
        const body = snakeKeys(value);
        const type = value['@type'];
        if (typeof type === 'string' ? type === typeUrl : top && untyped(body)) found.push(body);
        if (Array.isArray(body.msgs)) body.msgs.forEach((inner) => visit(inner, false, depth + 1));
    };
    visit(message, true, 0);
    const mine = found.filter((body) => body.dao_id === undefined || String(body.dao_id) === daoId);
    return mine.length === 1 ? mine[0] : null;
}

const has = (body: Body, ...keys: string[]) => keys.every((k) => k in body);

/** What one action an admin ran does, in the admin console's words. */
function ranPhrase(action: MsgAction, ctx: HistoryRowContext): string {
    if (action.type === 'update_config') return 'change the voting rules';
    if (action.type === 'update_metadata') return `set its name to "${action.name}"`;
    const review: ReviewContext = {
        dao: {id: ctx.daoId, name: '', description: ''},
        formatCoin: ctx.formatCoin,
        nameOf: (address) => (address === ctx.daoAddress ? 'the DAO' : ctx.nameOf?.(address)),
        daoName: () => undefined,
    };
    return actionPhrase(action, review);
}

/** The new values a change row's message holds, as the row's detail lines; null to keep the plain ones. */
function newValues(row: Pick<ScanDaoEvent, 'type' | 'attrs' | 'message'>, ctx: HistoryRowContext): string[] | null {
    const attrs = isObject(row.attrs) ? row.attrs : {};
    switch (eventKind(row.type)) {
        case 'EventDaoConfigUpdated': {
            const body = messageOf(row.message, '/bze.dao.MsgUpdateDaoConfig', (b) => has(b, 'config') && !has(b, 'creator'), ctx.daoId);
            const config = body && isObject(body.config) ? snakeKeys(body.config) : null;
            const fields = fieldsOf(attrs.fields);
            if (!config || fields.length === 0) return null;
            const changes = fields.map((f) => (f in config ? `${fieldName(f)} → ${configValueText(f, config[f], ctx.formatCoin)}` : fieldName(f)));
            return [`Changed: ${changes.join(', ')}`];
        }
        case 'EventDaoMetadataUpdated': {
            const body = messageOf(row.message, '/bze.dao.MsgUpdateMetadata', (b) => has(b, 'name', 'description') && !has(b, 'creator'), ctx.daoId);
            const name = body && typeof body.name === 'string' ? body.name : '';
            return name ? [`Name → ${name}`] : null;
        }
        case 'EventAdminExecuted': {
            const body = messageOf(row.message, '/bze.dao.MsgAdminExecute', (b) => has(b, 'admin', 'msgs'), ctx.daoId);
            const msgs = body && Array.isArray(body.msgs)
                ? body.msgs.filter((m): m is DaoProposalMessage => isObject(m) && typeof m['@type'] === 'string')
                : [];
            if (msgs.length === 0) return null;
            // the messages ran as this DAO
            const actions = msgs.map((m) => describeMessage(m, {daoAddress: ctx.daoAddress, before: null, formatCoin: ctx.formatCoin}, 1));
            return [`Ran: ${actions.map((a) => ranPhrase(a, ctx)).join(', ')}`];
        }
        default:
            return null;
    }
}

const SETTLE_TITLES: Record<string, (id: string) => string> = {
    executed: (id) => `Proposal #${id} passed and its actions ran`,
    rejected: (id) => `Proposal #${id} was rejected`,
    execution_failed: (id) => `Proposal #${id} passed, but its actions failed`,
    expired: (id) => `Proposal #${id} expired`,
};

function describeSettle(row: Pick<ScanDaoEvent, 'attrs' | 'proposal_id'>): DescribedRow {
    const attrs = isObject(row.attrs) ? row.attrs : {};
    const id = proposalIdOf(attrs.proposal_id) ?? proposalIdOf(row.proposal_id);
    const status = typeof attrs.status === 'string' ? attrs.status : '';
    const title = id ? (SETTLE_TITLES[status] ?? ((n: string) => `Proposal #${n} was settled`))(id) : 'A proposal was settled';
    const details: string[] = [];
    if (status === 'execution_failed' && typeof attrs.execution_error === 'string' && attrs.execution_error.trim()) details.push(`Error: ${attrs.execution_error.trim()}`);
    if (status === 'expired') details.push('It passed but its actions never ran before the retry deadline.');
    return {title, details, icon: 'proposal', meta: '', proposalId: id};
}

/** The change kinds whose new values a proposal's messages hold (the rules, the name). */
const PROPOSAL_VALUE_KINDS = ['EventDaoConfigUpdated', 'EventDaoMetadataUpdated'];

/**
 * The proposals whose messages the rows need for their new values: a rules or name change a proposal made (its own
 * message is the settle). Each id once, in order.
 */
export function proposalsToRead(rows: readonly Pick<ScanDaoEvent, 'type' | 'proposal_id'>[]): string[] {
    const ids: string[] = [];
    for (const row of rows) {
        const id = PROPOSAL_VALUE_KINDS.includes(eventKind(row.type)) ? proposalIdOf(row.proposal_id) : null;
        if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
}

/**
 * One row of the History tab in plain words. A settle names the proposal and how it ended. A change says what
 * changed with the new values its message holds (a direct update, an admin execute). A change a proposal made links
 * that proposal; its message is the settle, so its new values come from the proposal's messages (`proposalMsgs`,
 * see `proposalsToRead`) once they are read, and until then (or when they cannot be read) it keeps the plain words.
 */
export function describeHistoryRow(
    row: Pick<ScanDaoEvent, 'type' | 'attrs' | 'message' | 'proposal_id'>,
    ctx: HistoryRowContext,
    proposalMsgs?: readonly unknown[] | null,
): DescribedRow {
    if (eventKind(row.type) === PROPOSAL_SETTLED) return describeSettle(row);
    const described = describeDaoEvent(row, ctx);
    const proposalId = proposalIdOf(row.proposal_id);
    const values = !proposalId ? newValues(row, ctx)
        : proposalMsgs && PROPOSAL_VALUE_KINDS.includes(eventKind(row.type)) ? newValues({...row, message: {msgs: proposalMsgs}}, ctx)
            : null;
    return {...described, details: values ?? described.details, proposalId};
}

/** A React key for a row: a settle and the changes it ran, or two settles of one message, share the event's position. */
export const historyRowKey = (row: Pick<ScanDaoEvent, 'height' | 'tx_index' | 'msg_index' | 'seq' | 'type' | 'attrs'>): string => {
    const settled = eventKind(row.type) === PROPOSAL_SETTLED;
    const id = settled && isObject(row.attrs) ? String(row.attrs.proposal_id ?? '') : '';
    return `${row.height}-${row.tx_index}-${row.msg_index}-${settled ? `s${id}` : 'c'}-${row.seq}`;
};
