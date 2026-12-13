import type {ScanGetter} from './dao-scan';
import type {DaoProposalScan} from './dao-proposal-scan';
import {outcomeOf, statusFromScan, type ProposalModel, type ProposalRow} from './proposal-model';

// When a finished proposal really closed: its first settle or its cancel. Scan's settles carry their time; otherwise
// it is the time of the block, read from BZE Scan's `blocks/{height}` (the public nodes drop old blocks). A block's
// time, a first settle and a cancel never change, so every answer is kept for good; a failed read is not kept and
// is asked again next time.

/** Where a close time comes from: a time Scan already gave, or the block to read it from. */
export type CloseSource = {time: string} | {height: number};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The reads behind the real close dates. Both answer null when Scan cannot say (down, not indexed), never throw. */
export interface CloseTimes {
    /** ISO time of the block at `height`. */
    blockTime(height: number): Promise<string | null>;
    /**
     * Where a finished proposal's close time comes from, read from Scan's own answer for it (the list answer has
     * neither the settles nor the cancel block): see `closeSourceOf`.
     */
    closeSource(id: string): Promise<CloseSource | null>;
}

/** Remembers each key's answer once it is not null; a read in flight is shared. */
function memo<K, V>(read: (key: K) => Promise<V | null>): (key: K) => Promise<V | null> {
    const kept = new Map<K, Promise<V | null>>();
    return (key) => {
        const hit = kept.get(key);
        if (hit) return hit;
        const answer = read(key).catch(() => null).then((value) => {
            if (value === null) kept.delete(key);
            return value;
        });
        kept.set(key, answer);
        return answer;
    };
}

export function createCloseTimes(get: ScanGetter, scan: Pick<DaoProposalScan, 'detail'>): CloseTimes {
    const blockTime = memo(async (height: number): Promise<string | null> => {
        if (!Number.isSafeInteger(height) || height <= 0) return null;
        const answer = await get(`blocks/${height}`, []);
        if (answer.status !== 200 || !isObject(answer.body) || typeof answer.body.time !== 'string') return null;
        return Number.isNaN(new Date(answer.body.time).getTime()) ? null : answer.body.time;
    });
    const closeSource = memo(async (id: string): Promise<CloseSource | null> => {
        const detail = await scan.detail(id);
        const status = detail ? statusFromScan(detail.status) : null;
        return detail && status ? closeSourceOf({status, outcome: outcomeOf(detail)}) : null;
    });
    return {blockTime, closeSource};
}

/**
 * Where a proposal's close time comes from: Scan's time of its first settle when Scan lists the settles (a retry
 * never moves it), else the block to read: the first settle, the latest settle of an older Scan, or the cancel.
 * Null while it votes or when nothing says.
 */
export function closeSourceOf(p: Pick<ProposalModel, 'status' | 'outcome'>): CloseSource | null {
    if (p.status === 'VOTING' || !p.outcome) return null;
    if (p.status === 'CANCELLED') return p.outcome.cancelledHeight ? {height: p.outcome.cancelledHeight} : null;
    const first = p.outcome.settles?.[0];
    if (first) return first.time ? {time: first.time} : {height: first.height};
    return p.outcome.settledHeight ? {height: p.outcome.settledHeight} : null;
}

/**
 * Whether a list row needs its close time: a cancelled row always (its date is all the When cell says), a settled
 * row only when it was expedited (only an expedited proposal can be settled before its planned end).
 */
export const rowNeedsCloseTime = (row: Pick<ProposalRow, 'status' | 'expedited' | 'settledHeight'>): boolean =>
    row.status === 'CANCELLED' || (row.status !== 'VOTING' && row.expedited && Boolean(row.settledHeight));

/**
 * The close times of the rows on screen, by row id; a row whose time could not be read is left out. Each row
 * reads the proposal's own answer first (`closeSource`): the first settle, so a retried execution never moves the
 * date (the list's `settled_height` is the latest settle), or the cancel block.
 */
export async function loadRowCloseTimes(reads: CloseTimes, rows: readonly Pick<ProposalRow, 'id' | 'status' | 'expedited' | 'settledHeight'>[]): Promise<Record<string, string>> {
    const times: Record<string, string> = {};
    await Promise.all(rows.filter(rowNeedsCloseTime).map(async (row) => {
        const source = await reads.closeSource(row.id);
        const time = !source ? null : 'time' in source ? source.time : await reads.blockTime(source.height);
        if (time) times[row.id] = time;
    }));
    return times;
}
