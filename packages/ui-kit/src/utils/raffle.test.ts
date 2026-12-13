import { describe, expect, it } from 'vitest'
import { RAFFLE_MAX_TICKETS_ERROR, RAFFLE_MAX_TICKETS_PER_TX, raffleEntriesLimitError } from './raffle'
import { prettyError } from './user_errors'

describe('raffleEntriesLimitError', () => {
    it('accepts up to 50 entries in one transaction', () => {
        expect(RAFFLE_MAX_TICKETS_PER_TX).toBe(50)
        expect(raffleEntriesLimitError(1)).toBe('')
        expect(raffleEntriesLimitError('50')).toBe('')
    })

    it('refuses 51 and more with the limit sentence', () => {
        expect(raffleEntriesLimitError(51)).toBe('You can contribute up to 50 times per transaction')
        expect(raffleEntriesLimitError('1000')).toBe(RAFFLE_MAX_TICKETS_ERROR)
    })

    it('leaves a missing count to the form', () => {
        expect(raffleEntriesLimitError('')).toBe('')
    })

    it('says the same as the chain refusal does', () => {
        expect(prettyError('can not buy more than 50 tickets: invalid request')).toBe(RAFFLE_MAX_TICKETS_ERROR)
    })
})
