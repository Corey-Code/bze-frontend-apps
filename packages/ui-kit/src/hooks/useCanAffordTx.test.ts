// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import BigNumber from 'bignumber.js'

// A 0.0045 BZE gas-table fee and a wallet holding 0.001 BZE.
const gasFee = {
    denom: 'ubze', amount: new BigNumber(4500), displayAmount: new BigNumber('0.0045'), ticker: 'BZE',
    estimate: { denom: 'ubze', amount: new BigNumber(4500), gas: new BigNumber(100000), nativeAmount: new BigNumber(4500), isNative: true },
    isNative: true, isLoading: false,
}
vi.mock('./useGasFeeEstimate', () => ({ useGasFeeEstimate: () => gasFee }))
vi.mock('./useBalances', () => ({ useBalances: () => ({ getBalanceByDenom: () => ({ amount: new BigNumber(1000) }), isLoading: false }) }))
vi.mock('./useAssets', () => ({ useAssets: () => ({ denomTicker: () => 'BZE', denomDecimals: () => 6 }) }))

import { useCanAffordTx } from './useCanAffordTx'

describe('useCanAffordTx message', () => {
    it('names the gas-table fee as a ceiling when the wallet cannot pay it', () => {
        const { result } = renderHook(() => useCanAffordTx({ spec: 'send' }))
        expect(result.current.canAfford).toBe(false)
        expect(result.current.message).toBe('Not enough BZE left for the network fee (up to 0.0045 BZE)')
    })
})
