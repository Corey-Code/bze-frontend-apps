import { afterEach, describe, expect, it, vi } from 'vitest'

import { appRobots, isTestnetBuild, robotsFloor, TESTNET_ROBOTS, tightenRobots } from './robots'

describe('robotsFloor', () => {
    it('is noindex, nofollow on testnet and nothing on mainnet', () => {
        expect(robotsFloor(true)).toEqual({ index: false, follow: false })
        expect(robotsFloor(false)).toBeUndefined()
    })
})

describe('tightenRobots', () => {
    it("never loosens the floor: a page's follow: true stays nofollow on testnet", () => {
        expect(tightenRobots(TESTNET_ROBOTS, { index: false, follow: true })).toEqual({ index: false, follow: false })
        expect(tightenRobots(TESTNET_ROBOTS, { index: true, follow: true })).toEqual({ index: false, follow: false })
        expect(tightenRobots(TESTNET_ROBOTS, undefined)).toEqual({ index: false, follow: false })
        expect(tightenRobots(TESTNET_ROBOTS, null)).toEqual({ index: false, follow: false })
    })

    it('lets a page tighten a partial floor', () => {
        expect(tightenRobots({ index: false }, { follow: false })).toEqual({ index: false, follow: false })
        expect(tightenRobots({ follow: false }, { index: true, follow: true })).toEqual({ index: true, follow: false })
    })

    it('reads string robots on either side', () => {
        expect(tightenRobots('noindex, nofollow', 'index, follow')).toEqual({ index: false, follow: false })
        expect(tightenRobots('none', { index: true })).toEqual({ index: false, follow: false })
        expect(tightenRobots(TESTNET_ROBOTS, 'noindex')).toEqual({ index: false, follow: false })
    })

    it("keeps the page's other rules and floors its googleBot too", () => {
        const page = { index: true, follow: true, nocache: true, googleBot: { index: true, follow: true, 'max-snippet': 50 } }

        expect(tightenRobots(TESTNET_ROBOTS, page)).toEqual({
            index: false, follow: false, nocache: true, googleBot: { index: false, follow: false, 'max-snippet': 50 },
        })
        expect(tightenRobots(TESTNET_ROBOTS, { googleBot: 'index, follow' })).toEqual({
            index: false, follow: false, googleBot: { index: false, follow: false },
        })
    })

    it('passes the page through unchanged without a restricting floor (mainnet)', () => {
        const page = { index: false, follow: true }

        expect(tightenRobots(undefined, page)).toBe(page)
        expect(tightenRobots({ index: true, follow: true }, page)).toBe(page)
        expect(tightenRobots(undefined, undefined)).toBeUndefined()
        expect(tightenRobots(null, 'noindex')).toBe('noindex')
    })
})

describe('appRobots', () => {
    afterEach(() => vi.unstubAllEnvs())

    it('gives a root layout the floor and a page its own rules tightened to it', () => {
        expect(appRobots(undefined, true)).toEqual({ index: false, follow: false })
        expect(appRobots({ index: false, follow: true }, true)).toEqual({ index: false, follow: false })
        expect(appRobots(undefined, false)).toBeUndefined()
        expect(appRobots({ index: false, follow: true }, false)).toEqual({ index: false, follow: true })
    })

    it('reads the build from NEXT_PUBLIC_CHAIN_IS_TESTNET when not told', () => {
        for (const [raw, testnet] of [['true', true], ['1', true], ['false', false], ['', false]] as const) {
            vi.stubEnv('NEXT_PUBLIC_CHAIN_IS_TESTNET', raw)
            expect(isTestnetBuild()).toBe(testnet)
            expect(appRobots({ index: false, follow: true })).toEqual({ index: false, follow: !testnet })
        }
    })
})
