import { afterEach, describe, it, expect, vi } from 'vitest'
import { truncateAddress, validateBech32Address, valoperToAccountAddress } from './address'

describe('truncateAddress', () => {
    it('keeps the first 6 and the last 5 characters of a bze1 address', () => {
        expect(truncateAddress('bze1prm55vzlp5u6excqdunwlm4tw254cq94fl9jwy')).toBe('bze1pr…l9jwy')
        expect(truncateAddress('bze1abcdefghi')).toBe('bze1ab…efghi')
    })

    it('leaves a value of 12 characters or fewer whole', () => {
        expect(truncateAddress('bze1abcdefgh')).toBe('bze1abcdefgh')
        expect(truncateAddress('bze1short')).toBe('bze1short')
    })
})

describe('validateBech32Address', () => {
    afterEach(() => vi.restoreAllMocks())

    it('accepts an address with the expected prefix', () => {
        expect(validateBech32Address('bze1prm55vzlp5u6excqdunwlm4tw254cq94fl9jwy', 'bze')).toEqual({ isValid: true, message: '' })
    })

    it('names the other network for another prefix', () => {
        const result = validateBech32Address('bze1prm55vzlp5u6excqdunwlm4tw254cq94fl9jwy', 'cosmos')
        expect(result.isValid).toBe(false)
        expect(result.message).toContain('(bze)')
    })

    it('says Invalid address for empty or malformed input, without logging to the console', () => {
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(validateBech32Address('', 'bze')).toEqual({ isValid: false, message: 'Invalid address' })
        expect(validateBech32Address('bze1short', 'bze')).toEqual({ isValid: false, message: 'Invalid address' })
        expect(consoleError).not.toHaveBeenCalled()
    })
})

describe('valoperToAccountAddress', () => {
    it("gives a mainnet validator's own account", () => {
        // ChainTools on beezee-1; the account holds the validator's self-delegation.
        expect(valoperToAccountAddress('bzevaloper1prm55vzlp5u6excqdunwlm4tw254cq943m6e6m'))
            .toBe('bze1prm55vzlp5u6excqdunwlm4tw254cq94fl9jwy')
    })

    it('throws on an address that is not bech32', () => {
        expect(() => valoperToAccountAddress('not-an-address')).toThrow()
    })
})
