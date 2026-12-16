import { describe, it, expect } from 'vitest'
import { plural } from './plural'

describe('plural', () => {
    it('returns the singular word for one only', () => {
        expect(plural(1, 'member', 'members')).toBe('member')
        expect(plural(0, 'member', 'members')).toBe('members')
        expect(plural(2, 'member', 'members')).toBe('members')
        expect(plural(1.5, 'member', 'members')).toBe('members')
    })

    it('fits counts, verbs and whole sentences', () => {
        const n = 1
        expect(`${n} ${plural(n, 'member', 'members')}`).toBe('1 member')
        expect(`${n} of 10 proposal slots ${plural(n, 'is', 'are')} in use`).toBe('1 of 10 proposal slots is in use')
        expect(plural(3, 'The only account of the snapshot is shown.', 'All 3 accounts of the snapshot are shown.')).toBe('All 3 accounts of the snapshot are shown.')
    })
})
