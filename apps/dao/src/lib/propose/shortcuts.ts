import type {Dao} from '@bze/bze-ui-kit';
import {ACCEPT_ID} from '../actions/admin';
import {MEMBERS_ID} from '../actions/members';
import type {ActionDraft, IncomingNomination} from '../actions/types';
import type {ProposerStatus} from './eligibility';
import {truncateAddress} from '@bze/bze-ui-kit';

/** The two shortcuts of the composer: "Request to join" and "Leave" fill the proposal with the one members action. */
export type Shortcut = 'join' | 'leave';

export const SHORTCUT_PARAM = 'shortcut';

/** What a shortcut or an accept link fills the composer with: a suggestion the proposer can change or clear. */
export interface Prefill {
    title: string;
    summary: string;
    expedited: boolean;
    actions: ActionDraft[];
}

/** The shortcut a page's query string names; anything else (or no value) is none. */
export function shortcutOf(search: string): Shortcut | null {
    const value = new URLSearchParams(search).get(SHORTCUT_PARAM);
    return value === 'join' || value === 'leave' ? value : null;
}

export const shortcutHref = (daoId: string, shortcut: Shortcut): string => `/dao/${daoId}/propose?${SHORTCUT_PARAM}=${shortcut}`;

type ShortcutDao = Pick<Dao, 'type' | 'members' | 'address' | 'config'>;

/**
 * Whether a shortcut is offered to this wallet, only ever when the proposal it prepares could be submitted:
 * - "Request to join": a member list that anyone may submit to (`open_submission`), and a wallet that is
 *   not a member (nor the DAO's own account);
 * - "Leave": a member of a member list (its members may always submit), and not the last member, since a
 *   DAO must keep at least one.
 * A stake DAO and a wallet that is not connected get neither, and neither does a DAO that cannot take a
 * proposal right now (`status` blocked: no voters, 1119, or as many proposals in voting as it allows, 1120).
 */
export function shortcutApplies(shortcut: Shortcut, dao: ShortcutDao, wallet: string | null, status?: Pick<ProposerStatus, 'kind'> | null): boolean {
    if (!wallet || dao.type !== 'DAO_TYPE_STATIC_LIST' || status?.kind === 'blocked') return false;
    const me = wallet.toLowerCase();
    const member = dao.members.some((m) => m.toLowerCase() === me);
    if (shortcut === 'join') return !member && me !== dao.address.toLowerCase() && dao.config.open_submission;
    return member && dao.members.length > 1;
}

/**
 * The draft a shortcut opens. The address is the connected wallet's, never read from the link, so a link
 * cannot put anyone else's address in the proposal. Null when the shortcut does not apply (`shortcutApplies`).
 */
export function shortcutDraft(
    shortcut: Shortcut,
    dao: ShortcutDao,
    wallet: string | null,
    newKey: () => string,
    status?: Pick<ProposerStatus, 'kind'> | null,
): Prefill | null {
    if (!wallet || !shortcutApplies(shortcut, dao, wallet, status)) return null;
    const me = wallet.toLowerCase();
    const short = truncateAddress(wallet);
    return {
        title: shortcut === 'join' ? `Add ${short} as a member` : `Remove ${short} as a member`,
        summary: '',
        expedited: false,
        actions: [{key: newKey(), type: MEMBERS_ID, fields: shortcut === 'join' ? {add: me, remove: ''} : {add: '', remove: me}}],
    };
}

const holds = (list: string | undefined, me: string): boolean => (list ?? '').toLowerCase().split(/[\s,]+/).includes(me);

/**
 * The shortcut a draft already holds: a members action that removes the wallet (leave) or adds it (join).
 * Null when there is none, so removing that action offers the shortcut again.
 */
export function shortcutInDraft(actions: ActionDraft[], wallet: string | null): Shortcut | null {
    if (!wallet) return null;
    const me = wallet.toLowerCase();
    for (const a of actions) {
        if (a.type !== MEMBERS_ID) continue;
        if (holds(a.fields.remove, me)) return 'leave';
        if (holds(a.fields.add, me)) return 'join';
    }
    return null;
}

/**
 * The wallet is the only member of a member list that could otherwise take its Leave (not blocked): Leave is hidden,
 * since a DAO needs at least one member, and the composer says why.
 */
export function isLastMember(dao: ShortcutDao, wallet: string | null, status?: Pick<ProposerStatus, 'kind'> | null): boolean {
    if (!wallet || dao.type !== 'DAO_TYPE_STATIC_LIST' || status?.kind === 'blocked') return false;
    return dao.members.length === 1 && dao.members[0].toLowerCase() === wallet.toLowerCase();
}

export const LAST_MEMBER_TEXT = "You're the last member. A DAO needs at least one, so Leave is offered again once someone else is added.";

/** The button text of a shortcut, with the DAO's name. */
export const shortcutLabel = (shortcut: Shortcut, daoName: string): string => (shortcut === 'join' ? `Request to join ${daoName}` : `Leave ${daoName}`);

/** The info toast once a shortcut has filled the form (a button or a shortcut link). */
export const prefilledToast = (shortcut: Shortcut, daoName: string): string => (shortcut === 'join'
    ? `Form prefilled to request joining ${daoName}. Review it and submit.`
    : `Form prefilled to leave ${daoName}. Review it and submit.`);

// ---- "Propose accepting" (the DAO page's nomination notice) ----

/** The value of `?shortcut=` that opens the composer with an accept action; the nominating DAO is `?dao=<id>`. */
export const ACCEPT_SHORTCUT = 'accept';

/** The nominating DAO's id an accept link names (`?shortcut=accept&dao=<id>`); null for any other link. */
export function acceptShortcutOf(search: string): string | null {
    const query = new URLSearchParams(search);
    const dao = query.get('dao') ?? '';
    return query.get(SHORTCUT_PARAM) === ACCEPT_SHORTCUT && /^\d+$/.test(dao) ? dao : null;
}

export const acceptShortcutHref = (daoId: string, nominatingId: string): string => `/dao/${daoId}/propose?${SHORTCUT_PARAM}=${ACCEPT_SHORTCUT}&dao=${nominatingId}`;

/**
 * The draft an accept link opens: the accept action for that nomination and the title prefilled. The id only
 * picks from `incoming`, the nominations the chain confirmed and that are not stale, so a link cannot add an
 * accept the chain would refuse. Null when it names none of them (or they are unknown), or when the DAO cannot
 * take a proposal now (`status` blocked).
 */
export function acceptShortcutDraft(nominatingId: string, incoming: readonly IncomingNomination[] | null, newKey: () => string, status?: Pick<ProposerStatus, 'kind'> | null): Prefill | null {
    if (status?.kind === 'blocked') return null;
    const nominating = incoming?.find((n) => n.id === nominatingId);
    if (!nominating) return null;
    return {
        title: acceptTitle(nominating.name),
        summary: '',
        expedited: false,
        actions: [{key: newKey(), type: ACCEPT_ID, fields: {daoId: nominating.id}}],
    };
}

/** The title an accept link fills in (F7): a suggestion the proposer can change. */
export const acceptTitle = (nominating: string): string => `Accept the admin role of ${nominating}`;

/** The info toast once an accept link filled the form (once per load). */
export const acceptPrefilledToast = (nominating: string): string => `Form prefilled to accept ${nominating}'s nomination. Review it and submit.`;

// ---- the link the composer was opened with ----

/** What a composer link asks for: a join / leave shortcut, or accepting the nomination of a DAO. */
export type ComposerLink = {kind: 'shortcut'; shortcut: Shortcut} | {kind: 'accept'; daoId: string};

/** The link a page's query string carries (`?shortcut=join|leave`, `?shortcut=accept&dao=<id>`); null for none. */
export function composerLinkOf(search: string): ComposerLink | null {
    const shortcut = shortcutOf(search);
    if (shortcut !== null) return {kind: 'shortcut', shortcut};
    const daoId = acceptShortcutOf(search);
    return daoId !== null ? {kind: 'accept', daoId} : null;
}

/**
 * The query string without the composer link (`shortcut`, and the `dao` of an accept link), other parameters kept:
 * "" or "?…". Once the link has filled the form it is dropped, so a reload or a return never fills it in again.
 */
export function withoutComposerLink(search: string): string {
    const query = new URLSearchParams(search);
    if (query.get(SHORTCUT_PARAM) === ACCEPT_SHORTCUT) query.delete('dao');
    query.delete(SHORTCUT_PARAM);
    const rest = query.toString();
    return rest ? `?${rest}` : '';
}
