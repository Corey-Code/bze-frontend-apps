import {describe, expect, it} from 'vitest';
import {redelegationLockedUntil, type RedelegationEntryInfo} from './redelegation-lock';

const NOW = new Date('2026-12-13T12:00:00Z');
const SOURCE = 'bzevaloper1source';

describe('redelegationLockedUntil', () => {
    it('returns null when nothing was moved into the source validator', () => {
        const entries: RedelegationEntryInfo[] = [
            {dstValidator: 'bzevaloper1other', completionTime: '2026-12-20T00:00:00Z'},
        ];
        expect(redelegationLockedUntil(entries, SOURCE, NOW)).toBeNull();
    });

    it('ignores moves into the source validator that already completed', () => {
        const entries: RedelegationEntryInfo[] = [
            {dstValidator: SOURCE, completionTime: '2026-12-01T00:00:00Z'},
        ];
        expect(redelegationLockedUntil(entries, SOURCE, NOW)).toBeNull();
    });

    it('returns the latest completion among the pending moves into the source validator', () => {
        const entries: RedelegationEntryInfo[] = [
            {dstValidator: SOURCE, completionTime: '2026-12-20T08:00:00Z'},
            {dstValidator: SOURCE, completionTime: new Date('2026-12-30T09:30:00Z')},
            {dstValidator: SOURCE, completionTime: '2026-12-10T00:00:00Z'},
            {dstValidator: 'bzevaloper1other', completionTime: '2027-01-30T00:00:00Z'},
        ];
        expect(redelegationLockedUntil(entries, SOURCE, NOW)?.toISOString()).toBe('2026-12-30T09:30:00.000Z');
    });

    it('skips entries with an unreadable time', () => {
        const entries: RedelegationEntryInfo[] = [{dstValidator: SOURCE, completionTime: ''}];
        expect(redelegationLockedUntil(entries, SOURCE, NOW)).toBeNull();
    });
});
