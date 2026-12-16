import {buildUpdateDaoMembersMsg, canonicalAddress, memberRows, parseMemberTokens, validateDaoMemberChanges, type MemberRow as ListedMember} from '@bze/bze-ui-kit';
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
    description: 'Change who is on the member list: add addresses in a box or from a CSV, remove members one per row.',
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

/** One Remove row of the members form: the address of a member to remove. The addresses to add are a text box. */
export interface MemberRow {
    address: string;
}

/** A fresh Remove row, no address. */
export const emptyMemberRow = (): MemberRow => ({address: ''});

/** The Remove rows of the draft's remove list, one per address; none when it is empty. */
export const memberRowsFrom = (fields: ActionFields): MemberRow[] =>
    parseMemberTokens(fields.remove ?? '').map((address) => ({address}));

/** The remove list of the rows, newline-joined, the draft's format; empty rows are dropped. */
export const memberRowsToFields = (rows: MemberRow[]): {remove: string} => ({
    remove: rows.filter((r) => r.address.trim() !== '').map((r) => r.address.trim()).join('\n'),
});

/** Whether the rows still say what the remove list says (so the rows typed so far, empty ones included, are kept). */
export const rowsMatchFields = (rows: MemberRow[], fields: ActionFields): boolean =>
    parseMemberTokens(memberRowsToFields(rows).remove).join('\n') === parseMemberTokens(fields.remove ?? '').join('\n');

/**
 * Each Remove row's own problem, for the row it belongs to: not an address, an address in an earlier row too,
 * someone who is not a member. Empty rows have none.
 */
export const memberRowErrors = (rows: MemberRow[], ctx: ActionContext): (string | undefined)[] => {
    const members = new Set(ctx.dao.members.map((m) => m.toLowerCase()));
    const seen = new Set<string>();
    return rows.map((row) => {
        const text = row.address.trim();
        if (text === '') return undefined;
        const key = canonicalAddress(text);
        if (!key) return 'Not a valid BZE address.';
        if (seen.has(key)) return 'This address is already in another row.';
        seen.add(key);
        if (!members.has(key)) return 'Not a member.';
        return undefined;
    });
};

/**
 * The problems of the addresses-to-add box, one per entry with its real line (as in DAO creation): not an address,
 * listed twice, already a member, or the DAO itself.
 */
export const addLineErrors = (text: string, ctx: ActionContext): ListedMember[] => {
    const members = new Set(ctx.dao.members.map((m) => m.toLowerCase()));
    const dao = ctx.dao.address.toLowerCase();
    return memberRows(text).flatMap((row) => {
        if (row.error) return [row];
        const key = row.address.toLowerCase();
        if (key === dao) return [{...row, error: 'The DAO cannot be a member of itself'}];
        if (members.has(key)) return [{...row, error: 'Already a member'}];
        return [];
    });
};
