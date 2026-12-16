import { afterEach, describe, expect, it } from 'vitest'

import { TESTNET_RIBBON_HEIGHT, testnetRibbonHeight } from './testnet_ribbon'

describe('testnet ribbon height', () => {
    afterEach(() => {
        delete process.env.NEXT_PUBLIC_CHAIN_IS_TESTNET
    })

    it('is 28 px', () => {
        expect(TESTNET_RIBBON_HEIGHT).toBe(28)
    })

    it('takes no space on mainnet', () => {
        expect(testnetRibbonHeight()).toBe(0)
        process.env.NEXT_PUBLIC_CHAIN_IS_TESTNET = 'false'
        expect(testnetRibbonHeight()).toBe(0)
    })

    it('takes its height on testnet', () => {
        process.env.NEXT_PUBLIC_CHAIN_IS_TESTNET = 'true'
        expect(testnetRibbonHeight()).toBe(28)
        process.env.NEXT_PUBLIC_CHAIN_IS_TESTNET = '1'
        expect(testnetRibbonHeight()).toBe(28)
    })
})
