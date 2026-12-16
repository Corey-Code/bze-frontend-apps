import {canonicalAddress, type Dao} from '@bze/bze-ui-kit';
import type {DaoScanClient} from './dao-scan';

/** A DAO a nominee field can pick: its name, how it is governed and its account. */
export interface FoundDao {
    id: string;
    name: string;
    address: string;
    /** "Governed by a member list" / "Governed by stakers". */
    governed: string;
}

/** A name search: the DAOs found, or `unavailable` (BZE Scan down, or a Scan without the name search): paste only. */
export type DaoSearchAnswer = {state: 'ok'; items: FoundDao[]} | {state: 'unavailable'};

/** What a nominee field needs: a name search (Scan) and the DAO behind an address (chain). Injected. */
export interface DaoSearchClient {
    search(term: string): Promise<DaoSearchAnswer>;
    /** The DAO that owns an account; null when it is none, or when that cannot be told. Never throws. */
    byAddress(address: string): Promise<FoundDao | null>;
}

/** The shortest name search Scan runs (BFE-368). */
export const MIN_SEARCH = 2;
export const SEARCH_LIMIT = 8;

/** "Governed by a member list" / "Governed by stakers", from Scan's (`static_list`, `stake`) or the chain's type. */
export function governedText(type: string): string {
    return type === 'stake' || type === 'DAO_TYPE_STAKE' ? 'Governed by stakers' : 'Governed by a member list';
}

/**
 * Whether what was typed is meant as an address (pasted or typed), not a name to search: anything starting with
 * bze1, or shaped like another chain's bech32 address (`cosmos1…`), which the nominee check then refuses.
 */
export const looksLikeAddress = (text: string): boolean => /^bze1/i.test(text.trim()) || /^[a-z]{2,12}1[a-z0-9]{3,}$/i.test(text.trim());

/** The line under a picked DAO (F7): accepting needs its voters. */
export const nomineeDaoLine = (name: string): string => `${name} is a DAO: its voters will need to pass a proposal to accept.`;

/**
 * The live search: Scan's `/daos?q=` only when Scan runs its filters (an older Scan ignores `q` and would answer
 * every DAO, so it is "unavailable" then, like a Scan that is down); the address lookup reads the chain.
 */
export function createDaoSearch(scan: DaoScanClient, chain: {getDaoByAddress(address: string): Promise<Dao | null>}): DaoSearchClient {
    return {
        async search(term) {
            const q = term.trim();
            if (q.length < MIN_SEARCH) return {state: 'ok', items: []};
            try {
                if (await scan.filtersSupported() !== 'yes') return {state: 'unavailable'};
                const list = await scan.listDaos({q, limit: SEARCH_LIMIT});
                return {
                    state: 'ok',
                    items: list.items.map((d) => ({id: String(d.id), name: d.name, address: d.address, governed: governedText(d.type)})),
                };
            } catch {
                return {state: 'unavailable'};
            }
        },
        async byAddress(address) {
            const canonical = canonicalAddress(address.trim());
            if (!canonical) return null;
            try {
                const dao = await chain.getDaoByAddress(canonical);
                return dao ? {id: dao.id, name: dao.name, address: dao.address, governed: governedText(dao.type)} : null;
            } catch {
                return null;
            }
        },
    };
}
