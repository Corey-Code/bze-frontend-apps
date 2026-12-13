import { describe, it, expect } from 'vitest'
import { durationText, parseDurationSeconds, protoDurationText, shortDurationText } from './duration'

describe('durationText', () => {
    it('shows the two largest units', () => {
        expect(durationText(2 * 86400 + 22 * 3600 + 15 * 60)).toBe('2 days 22 hours')
        expect(durationText(3 * 3600 + 5 * 60 + 30)).toBe('3 hours 5 min')
        expect(durationText(1 * 86400 + 1 * 3600)).toBe('1 day 1 hour')
    })

    it('drops empty smaller units and spare seconds', () => {
        expect(durationText(3600)).toBe('1 hour')
        expect(durationText(3603)).toBe('1 hour')
        expect(durationText(86400 * 21)).toBe('21 days')
        expect(durationText(86400 + 59 * 60)).toBe('1 day')
        expect(durationText(12 * 60 + 40)).toBe('12 min')
        expect(durationText(60)).toBe('1 min')
    })

    it('says less than a minute under a minute or for unreadable values', () => {
        expect(durationText(59)).toBe('less than a minute')
        expect(durationText(0)).toBe('less than a minute')
        expect(durationText(-120)).toBe('less than a minute')
        expect(durationText(Number.NaN)).toBe('less than a minute')
    })
})

describe('parseDurationSeconds', () => {
    it('reads protobuf JSON durations', () => {
        expect(parseDurationSeconds('432000s')).toBe(432000)
        expect(parseDurationSeconds('1.5s')).toBe(1.5)
        expect(parseDurationSeconds(' 60s ')).toBe(60)
    })

    it('returns null when unreadable', () => {
        expect(parseDurationSeconds('5 days')).toBeNull()
        expect(parseDurationSeconds('432000')).toBeNull()
        expect(parseDurationSeconds('')).toBeNull()
        expect(parseDurationSeconds(null)).toBeNull()
        expect(parseDurationSeconds(undefined)).toBeNull()
    })
})

describe('protoDurationText', () => {
    it('turns a protobuf duration into text', () => {
        expect(protoDurationText('432000s')).toBe('5 days')
        expect(protoDurationText('7200s')).toBe('2 hours')
        expect(protoDurationText('1814400s')).toBe('21 days')
        expect(protoDurationText('30s')).toBe('less than a minute')
    })

    it('returns null when unreadable', () => {
        expect(protoDurationText('two hours')).toBeNull()
        expect(protoDurationText(null)).toBeNull()
    })
})

describe('shortDurationText', () => {
    it('shows the largest unit only, rounded down', () => {
        expect(shortDurationText(3 * 86400 + 23 * 3600)).toBe('3d')
        expect(shortDurationText(86400)).toBe('1d')
        expect(shortDurationText(5 * 3600 + 59 * 60)).toBe('5h')
        expect(shortDurationText(3600)).toBe('1h')
        expect(shortDurationText(45 * 60 + 59)).toBe('45 min')
        expect(shortDurationText(60)).toBe('1 min')
    })

    it('says <1 min under a minute, at zero, below zero or for unreadable values', () => {
        expect(shortDurationText(59)).toBe('<1 min')
        expect(shortDurationText(0)).toBe('<1 min')
        expect(shortDurationText(-10)).toBe('<1 min')
        expect(shortDurationText(Number.NaN)).toBe('<1 min')
    })
})
