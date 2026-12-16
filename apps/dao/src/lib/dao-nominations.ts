import type {Dao} from '@bze/bze-ui-kit';
import type {NominationChain} from './admin/nomination';
import type {ProposerStatus} from './propose/eligibility';
import {loadNominations, splitStaleNominations, staleNominationText, type CheckedNomination, type NominationDeps} from './propose/relations';

/** What the DAO page's nomination notice reads: the nominations (Scan + chain) and the staleness check. Injected. */
export interface NominationNoticeDeps {
    nominations: NominationDeps;
    staleness: NominationChain;
}

/**
 * Who sees the notice of a nomination to run another DAO (decision 3):
 * - `console`: the DAO's own external admin (an account), who accepts in the Admin console;
 * - `propose`: a wallet that can submit proposals here (the composer's status `allowed` or `maybe`, and
 *   `unknown`, when its power could not be read: the chain decides at the simulation);
 * - null: everyone else, and no wallet.
 */
export type NoticeRole = 'console' | 'propose';

export function noticeRole(dao: Pick<Dao, 'address' | 'admin'>, wallet: string | null, status: Pick<ProposerStatus, 'kind'> | null): NoticeRole | null {
    if (!wallet) return null;
    if (dao.admin !== dao.address && dao.admin.toLowerCase() === wallet.toLowerCase()) return 'console';
    return status && (status.kind === 'allowed' || status.kind === 'maybe' || status.kind === 'unknown') ? 'propose' : null;
}

/** One notice: the nominating DAO, and the out-of-date line when it went stale (only a live one can be accepted). */
export interface NominationNotice {
    dao: {id: string; name: string};
    stale: string | null;
}

/**
 * The notices of the DAOs that nominated this one to run them, one per nomination. A read that fails is no
 * notice at all (never an error on the page); a staleness check that could not be done counts as live.
 */
export async function loadNominationNotices(deps: NominationNoticeDeps, dao: Pick<Dao, 'address'>): Promise<NominationNotice[]> {
    let incoming: CheckedNomination[] | null;
    try {
        incoming = await loadNominations(deps.nominations, dao, deps.staleness);
    } catch {
        return [];
    }
    if (!incoming) return [];
    const {stale} = splitStaleNominations({subDaos: null, sources: null, incoming});
    return incoming.map((n) => {
        const s = stale.find((x) => x.dao.id === n.id);
        return {dao: {id: n.id, name: n.name}, stale: s ? staleNominationText(s) : null};
    });
}

/** The notice's title (D2): "<X> nominated <Y> to run it". */
export const noticeTitle = (nominating: string, nominee: string): string => `${nominating} nominated ${nominee} to run it`;

/** The nominator's side when the nominee is a DAO (F7, G1): it accepts only once its voters pass a proposal. */
export const waitingForDaoText = (nominee: string): string => `Waiting for ${nominee} to accept: its voters need to pass a proposal.`;
