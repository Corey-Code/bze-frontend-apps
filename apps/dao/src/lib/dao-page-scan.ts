import {ScanUnavailableError, type ScanGetter} from './dao-scan';
import type {ScanDaoDetail, ScanDaoEventList, ScanVoterBallotList} from './dao-types';

/** The reads of the DAO page that BZE Scan answers: creation info, history, a wallet's votes. */
export interface DaoPageScan {
    /** The DAO as Scan indexed it; null when Scan does not know it (yet). */
    daoDetail(id: string): Promise<ScanDaoDetail | null>;
    /**
     * A page of the DAO's history, newest first: numbered (`page`, the answer has `total`) or by cursor, never both.
     * Asks for the settles of the DAO's proposals too (`include=proposals`). A Scan without them answers that with a
     * 400 or ignores it (its rows have no `message`): this client then reads the plain history for good, so the pages
     * and cursors of one list never mix the two answers.
     */
    history(id: string, at?: {page?: number; cursor?: string | null}, limit?: number): Promise<ScanDaoEventList>;
    votesByVoter(voter: string, cursor?: string | null, limit?: number): Promise<ScanVoterBallotList>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Whether a history answer with rows is one to `include=proposals`: Scan puts `message` on every row then. */
const hasProposals = (items: unknown[]): boolean => items.some((item) => isObject(item) && 'message' in item);

export function createDaoPageScan(get: ScanGetter): DaoPageScan {
    // Unknown until an answer with rows tells: 'include' (Scan merged the proposals in) or 'plain' (it can't).
    let historyMode: 'unknown' | 'include' | 'plain' = 'unknown';

    const read = async (path: string, query: [string, string][]): Promise<{status: number; body: unknown}> => {
        let answer;
        try {
            answer = await get(path, query);
        } catch (e) {
            throw new ScanUnavailableError(e instanceof Error ? e.message : 'BZE Scan is unreachable');
        }
        return answer;
    };

    const ok = async (path: string, query: [string, string][]): Promise<Record<string, unknown>> => {
        const answer = await read(path, query);
        if (answer.status !== 200 || !isObject(answer.body)) throw new ScanUnavailableError(`BZE Scan answered HTTP ${answer.status}`);
        return answer.body;
    };

    const paging = (cursor?: string | null, limit?: number): [string, string][] => {
        const query: [string, string][] = [];
        if (cursor) query.push(['cursor', cursor]);
        if (limit) query.push(['limit', String(limit)]);
        return query;
    };

    const list = <T,>(body: Record<string, unknown>): {items: T[]; next_cursor: string | null; supported: boolean} => {
        if (!Array.isArray(body.items)) throw new ScanUnavailableError('BZE Scan answered with an unexpected body');
        return {
            items: body.items as T[],
            next_cursor: typeof body.next_cursor === 'string' && body.next_cursor ? body.next_cursor : null,
            supported: body.supported !== false,
        };
    };

    return {
        async daoDetail(id) {
            const answer = await read(`daos/${encodeURIComponent(id)}`, []);
            if (answer.status === 404) return null;
            if (answer.status !== 200 || !isObject(answer.body)) throw new ScanUnavailableError(`BZE Scan answered HTTP ${answer.status}`);
            return answer.body as unknown as ScanDaoDetail;
        },

        async history(id, at = {}, limit) {
            const path = `daos/${encodeURIComponent(id)}/history`;
            const query: [string, string][] = at.page ? [['page', String(at.page)], ...paging(null, limit)] : paging(at.cursor, limit);
            const page = (answer: {status: number; body: unknown}): ScanDaoEventList => {
                if (answer.status !== 200 || !isObject(answer.body)) throw new ScanUnavailableError(`BZE Scan answered HTTP ${answer.status}`);
                const body = answer.body;
                const {items, next_cursor} = list<ScanDaoEventList['items'][number]>(body);
                const total = typeof body.total === 'number' && Number.isInteger(body.total) && body.total >= 0 ? body.total : null;
                return {items, next_cursor, total};
            };

            if (historyMode !== 'plain') {
                const answer = await read(path, [...query, ['include', 'proposals']]);
                // a 400 once the proposals were served is an error of its own (a bad cursor), not an older Scan
                if (!(answer.status === 400 && historyMode === 'unknown')) {
                    const result = page(answer);
                    if (historyMode === 'unknown' && result.items.length > 0) historyMode = hasProposals(result.items) ? 'include' : 'plain';
                    return result;
                }
            }
            // a Scan before include=proposals refused it: the plain history, from now on
            const result = page(await read(path, query));
            historyMode = 'plain';
            return result;
        },

        async votesByVoter(voter, cursor, limit) {
            return list<ScanVoterBallotList['items'][number]>(await ok('dao-votes', [['voter', voter], ...paging(cursor, limit)]));
        },
    };
}
