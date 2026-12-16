import type {Dao} from '@bze/bze-ui-kit';
import {isNominationStale, type NominationChain, type NominationDaoRef} from './admin/nomination';
import type {MsgAction} from './proposal-describe';

/** What telling a stale accept needs from the chain: the nominating DAO, and the reads of `isNominationStale`. */
export interface StaleAcceptDeps {
    getDao(id: string): Promise<Dao | null>;
    nominations: NominationChain;
}

/** A nomination that went out of date: the DAO that runs the nominating DAO (`parent`, who has to nominate again) and the one whose admin changed. */
export interface StaleAccept {
    parent: NominationDaoRef;
    changed: NominationDaoRef;
}

/**
 * The accept actions of a failed proposal whose nomination went out of date (the chain's 1135), by the nominating
 * DAO's id. Worked out live: the nominating DAO must still name this nominee as its pending admin, and
 * `isNominationStale` must say stale. Anything that cannot be read is left out (treated as live), so Retry stays
 * on and the chain decides. Only a proposal whose execution failed is checked.
 */
export async function loadStaleAccepts(deps: StaleAcceptDeps, status: string, actions: readonly MsgAction[]): Promise<Map<string, StaleAccept>> {
    const found = new Map<string, StaleAccept>();
    if (status !== 'EXECUTION_FAILED') return found;
    const accepts = actions.flatMap((a) => (a.type === 'accept_admin' && a.daoId !== '' ? [a] : []));
    await Promise.all(accepts.map(async (accept) => {
        let nominating: Dao | null;
        try {
            nominating = await deps.getDao(accept.daoId);
        } catch {
            return;
        }
        if (!nominating || nominating.pending_admin === '' || nominating.pending_admin !== accept.nominee) return;
        const staleness = await isNominationStale(deps.nominations, nominating);
        if (staleness.stale) found.set(accept.daoId, {parent: staleness.parent, changed: staleness.changed});
    }));
    return found;
}

/** The failed card's text when an accept's nomination went out of date (F7): retrying cannot help. */
export function staleRetryText(nominating: string, stale: StaleAccept): string {
    // by id: two DAOs may share a name
    const who = stale.changed.id === stale.parent.id ? `${stale.parent.name}, which runs ${nominating},` : `${stale.changed.name}, which controls ${stale.parent.name},`;
    return `It passed, but the nomination went out of date: ${who} changed its admin. Retrying won't help; ${stale.parent.name} has to nominate again.`;
}

/** Why Retry is off for such a proposal (decision 6). */
export const RETRY_OFF = 'Retry is off: it would fail the same way.';
