import { describe, expect, it } from 'vitest'
import { assertUsdTokenForBuild, PRODUCTION_BUILD_PHASE, USD_TOKEN_ENV } from './build_guard'

describe('assertUsdTokenForBuild', () => {
    it('passes a production build that has the USD token', () => {
        expect(() => assertUsdTokenForBuild(PRODUCTION_BUILD_PHASE, { [USD_TOKEN_ENV]: 'factory/x/usd' })).not.toThrow()
    })

    it.each([undefined, '', '   '])('fails a production build when the token is %j', (value) => {
        expect(() => assertUsdTokenForBuild(PRODUCTION_BUILD_PHASE, { [USD_TOKEN_ENV]: value })).toThrow(USD_TOKEN_ENV)
    })

    it('fails a production build when the variable is absent', () => {
        expect(() => assertUsdTokenForBuild(PRODUCTION_BUILD_PHASE, {})).toThrow(/refuses to run/)
    })

    it.each(['phase-development-server', 'phase-production-server', 'phase-export'])('never guards %s', (phase) => {
        expect(() => assertUsdTokenForBuild(phase, {})).not.toThrow()
    })
})
