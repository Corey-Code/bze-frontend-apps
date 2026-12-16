import { describe, it, expect } from 'vitest'
import { dateText, dateTimeText, timeText } from './datetime'

// local-time cases build the Date from local fields, so they hold in any time zone
const now = new Date(2026, 11, 13, 12, 0)
const nowUtc = new Date(Date.UTC(2026, 11, 13, 12, 0))

describe('dateTimeText', () => {
    it('leaves the year out in the current year', () => {
        expect(dateTimeText(new Date(2026, 11, 3, 23, 31), { now })).toBe('3 Dec, 23:31')
    })

    it('shows the year in another year', () => {
        expect(dateTimeText(new Date(2025, 11, 3, 23, 31), { now })).toBe('3 Dec 2025, 23:31')
        expect(dateTimeText(new Date(2027, 0, 1, 8, 0), { now })).toBe('1 Jan 2027, 08:00')
    })

    it('pads hours and minutes, and prints midnight as 00', () => {
        expect(dateTimeText(new Date(2026, 8, 7, 0, 5), { now })).toBe('7 Sep, 00:05')
    })

    it('reads UTC fields and appends UTC', () => {
        expect(dateTimeText('2026-11-29T12:29:59Z', { utc: true, now: nowUtc })).toBe('29 Nov, 12:29 UTC')
        expect(dateTimeText('2025-11-29T00:05:00Z', { utc: true, now: nowUtc })).toBe('29 Nov 2025, 00:05 UTC')
    })

    it('uses the UTC year for the current-year check in UTC', () => {
        // 31 Dec 2025 23:30 UTC compared with 1 Jan 2026 00:10 UTC: different UTC years
        expect(dateTimeText('2025-12-31T23:30:00Z', { utc: true, now: new Date('2026-01-01T00:10:00Z') })).toBe('31 Dec 2025, 23:30 UTC')
        expect(dateTimeText('2026-01-01T00:00:00Z', { utc: true, now: new Date('2026-12-31T23:59:00Z') })).toBe('1 Jan, 00:00 UTC')
    })

    it('reads ISO strings and millisecond numbers in local time like the same Date', () => {
        const d = new Date(2026, 4, 9, 14, 7)
        const expected = '9 May, 14:07'
        expect(dateTimeText(d.toISOString(), { now })).toBe(expected)
        expect(dateTimeText(d.getTime(), { now })).toBe(expected)
    })

    it('treats numbers as milliseconds since the epoch', () => {
        expect(dateTimeText(Date.UTC(2026, 2, 4, 9, 15), { utc: true, now: nowUtc })).toBe('4 Mar, 09:15 UTC')
    })

    it('uses the current clock when now is not given', () => {
        const d = new Date()
        d.setHours(10, 20, 0, 0)
        expect(dateTimeText(d)).toMatch(/^\d{1,2} [A-Z][a-z]{2}, 10:20$/)
    })

    it('returns an empty string for unreadable input', () => {
        expect(dateTimeText('not a date', { now })).toBe('')
        expect(dateTimeText('', { now })).toBe('')
        expect(dateTimeText(Number.NaN, { now })).toBe('')
        expect(dateTimeText(new Date('nope'), { now })).toBe('')
    })
})

describe('dateText', () => {
    it('is the date part of dateTimeText: no year in the current year, the year otherwise', () => {
        expect(dateText(new Date(2026, 11, 3, 23, 31), { now })).toBe('3 Dec')
        expect(dateText(new Date(2025, 11, 3, 23, 31), { now })).toBe('3 Dec 2025')
    })

    it('reads UTC fields without a suffix', () => {
        expect(dateText('2025-12-31T23:30:00Z', { utc: true, now: nowUtc })).toBe('31 Dec 2025')
    })

    it('returns "" for unreadable input', () => {
        expect(dateText('not a date', { now })).toBe('')
        expect(dateText('', { now })).toBe('')
    })
})

describe('timeText', () => {
    it('is the time part of dateTimeText, 24 h and padded', () => {
        expect(timeText(new Date(2025, 11, 3, 23, 31))).toBe('23:31')
        expect(timeText(new Date(2026, 8, 7, 0, 5))).toBe('00:05')
    })

    it('reads UTC fields and appends UTC', () => {
        expect(timeText('2026-11-29T12:29:59Z', { utc: true })).toBe('12:29 UTC')
    })

    it('returns "" for unreadable input', () => {
        expect(timeText('not a date')).toBe('')
    })

    it('agrees with dateText and dateTimeText', () => {
        const t = new Date(2025, 4, 6, 7, 8)
        expect(`${dateText(t, { now })}, ${timeText(t)}`).toBe(dateTimeText(t, { now }))
    })
})
