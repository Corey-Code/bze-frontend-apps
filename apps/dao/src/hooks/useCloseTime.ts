import {useAsync} from './useAsync';
import {closeSourceOf, type CloseTimes} from '@/lib/close-times';
import type {ProposalModel} from '@/lib/proposal-model';

/**
 * When a finished proposal really closed (ISO): Scan's time of its first settle when it has one, else the time of
 * the block it was settled or cancelled in, read through `reads` (cached). Null while it votes, while the block is
 * read, without `reads`, or when Scan cannot say: the timeline then words it by the planned end, as before.
 */
export function useCloseTime(reads: CloseTimes | undefined, model: Pick<ProposalModel, 'id' | 'status' | 'outcome'>): string | null {
    const source = closeSourceOf(model);
    const height = source && 'height' in source ? source.height : null;
    const read = useAsync(reads && height ? `${model.id}|${model.status}|${height}` : null, () => (reads && height ? reads.blockTime(height) : Promise.resolve(null)));
    if (!source) return null;
    if ('time' in source) return source.time;
    return read.data ?? null;
}
