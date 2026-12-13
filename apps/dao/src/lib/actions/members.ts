import {buildUpdateDaoMembersMsg, canonicalAddress, parseMemberTokens, validateDaoMemberChanges} from '@bze/bze-ui-kit';
import type {ActionContext, ActionEntry, ActionFields} from './types';

export const MEMBERS_ID = 'update-members';

/** The two address lists of the form, one address per entry (lines, commas, spaces), in their canonical lowercase form. */
export const memberLists = (fields: ActionFields): {add: string[]; remove: string[]} => {
    const canonical = (text: string) => parseMemberTokens(text).map((t) => canonicalAddress(t) ?? t);
    return {add: canonical(fields.add ?? ''), remove: canonical(fields.remove ?? '')};
};

const check = (fields: ActionFields, ctx: ActionContext): string | undefined =>
    validateDaoMemberChanges(memberLists(fields), {members: ctx.dao.members, daoAddress: ctx.dao.address}, ctx.params);

const validate = (fields: ActionFields, ctx: ActionContext): string | undefined =>
    ctx.dao.type === 'DAO_TYPE_STATIC_LIST' ? check(fields, ctx) : 'Only a member-list DAO has members: this DAO votes with stake.';

/** Add and remove members of a member-list DAO. A stake DAO has no member list (the chain refuses it, error 1101). */
export const membersEntry: ActionEntry = {
    id: MEMBERS_ID,
    label: 'Change the members',
    description: 'Change who is on the member list: one address per row.',
    available: (dao) => dao.type === 'DAO_TYPE_STATIC_LIST',
    initialFields: () => ({add: '', remove: ''}),
    validate,
    warnings(fields) {
        const {add, remove} = memberLists(fields);
        const warnings: string[] = [];
        if (remove.length > 0) warnings.push('Removed members stop counting at once: their votes on proposals still in voting drop to 0 and they cannot vote on those again.');
        if (add.length > 0) warnings.push('Added members vote only on proposals submitted after the block they are added in.');
        return warnings;
    },
    build(fields, ctx) {
        const problem = validate(fields, ctx);
        if (problem) throw new Error(problem);
        const {add, remove} = memberLists(fields);
        return buildUpdateDaoMembersMsg({daoAddress: ctx.dao.address, daoId: ctx.dao.id, add, remove});
    },
};

/** One row of the members form: Add or Remove, and one address. */
export type MemberRowKind = 'add' | 'remove';
export interface MemberRow {
    kind: MemberRowKind;
    address: string;
}

/** A fresh row: Add, no address. */
export const emptyMemberRow = (): MemberRow => ({kind: 'add', address: ''});

/** The rows of the two lists (adds first, one per address); one empty Add row when both are empty. */
export const memberRowsFrom = (fields: ActionFields): MemberRow[] => {
    const rows: MemberRow[] = [
        ...parseMemberTokens(fields.add ?? '').map((address) => ({kind: 'add' as const, address})),
        ...parseMemberTokens(fields.remove ?? '').map((address) => ({kind: 'remove' as const, address})),
    ];
    return rows.length > 0 ? rows : [emptyMemberRow()];
};

/** The two lists of the rows, newline-joined, the draft's format; empty rows are dropped. */
export const memberRowsToFields = (rows: MemberRow[]): {add: string; remove: string} => {
    const of = (kind: MemberRowKind) => rows.filter((r) => r.kind === kind && r.address.trim() !== '').map((r) => r.address.trim()).join('\n');
    return {add: of('add'), remove: of('remove')};
};

/** Whether the rows still say what the fields say (so the rows typed so far, empty ones included, are kept). */
export const rowsMatchFields = (rows: MemberRow[], fields: ActionFields): boolean => {
    const mine = memberRowsToFields(rows);
    const same = (a: string, b: string) => parseMemberTokens(a).join('\n') === parseMemberTokens(b).join('\n');
    return same(mine.add, fields.add ?? '') && same(mine.remove, fields.remove ?? '');
};

/**
 * Each row's own problem, for the row it belongs to: not an address, an address in an earlier row too, Add of
 * someone who is already a member (or the DAO itself), Remove of someone who is not. Empty rows have none.
 */
export const memberRowErrors = (rows: MemberRow[], ctx: ActionContext): (string | undefined)[] => {
    const members = new Set(ctx.dao.members.map((m) => m.toLowerCase()));
    const dao = ctx.dao.address.toLowerCase();
    const seen = new Set<string>();
    return rows.map((row) => {
        const text = row.address.trim();
        if (text === '') return undefined;
        const key = canonicalAddress(text);
        if (!key) return 'Not a valid BZE address.';
        if (seen.has(key)) return 'This address is already in another row.';
        seen.add(key);
        if (row.kind === 'add' && key === dao) return 'The DAO cannot be a member of itself.';
        if (row.kind === 'add' && members.has(key)) return 'Already a member.';
        if (row.kind === 'remove' && !members.has(key)) return 'Not a member.';
        return undefined;
    });
};
