// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import BigNumber from 'bignumber.js'

// The hook reads USD prices and order-book market data from the app's assets context; both are
// fed directly. USDC and BZE get fixed denoms so the market ids are predictable.
const { useAssetsContextMock } = vi.hoisted(() => ({ useAssetsContextMock: vi.fn() }))

vi.mock('./useAssets', () => ({ useAssetsContext: () => useAssetsContextMock() }))
vi.mock('../constants/assets', () => ({ getUSDCDenom: () => 'uusdc', getChainNativeAssetDenom: () => 'ubze' }))

import { useAssetPrice } from './usePrices'

const context = (markets: Record<string, number>, prices: Record<string, string> = {}) => ({
    usdPricesMap: new Map(Object.entries(prices).map(([denom, price]) => [denom, new BigNumber(price)])),
    marketsDataMap: new Map(Object.entries(markets).map(([id, change]) => [id, { change }])),
    isLoadingPrices: false,
})

describe('useAssetPrice — 24h change', () => {
    beforeEach(() => {
        useAssetsContextMock.mockReset()
    })

    it('takes the change of the USDC market first', () => {
        useAssetsContextMock.mockReturnValue(context({ 'uvdl/uusdc': 4.2, 'uvdl/ubze': -1 }, { uvdl: '0.5' }))

        const { result } = renderHook(() => useAssetPrice('uvdl'))

        expect(result.current.change).toBe(4.2)
        expect(result.current.hasChange).toBe(true)
    })

    it('falls back to the BZE market', () => {
        useAssetsContextMock.mockReturnValue(context({ 'uvdl/ubze': -1.5 }, { uvdl: '0.5' }))

        const { result } = renderHook(() => useAssetPrice('uvdl'))

        expect(result.current.change).toBe(-1.5)
        expect(result.current.hasChange).toBe(true)
    })

    it('has a change of exactly 0 when a market says so', () => {
        useAssetsContextMock.mockReturnValue(context({ 'uvdl/uusdc': 0 }, { uvdl: '0.5' }))

        const { result } = renderHook(() => useAssetPrice('uvdl'))

        expect(result.current.change).toBe(0)
        expect(result.current.hasChange).toBe(true)
    })

    it('has no change figure without a market, while change stays 0 for older callers', () => {
        useAssetsContextMock.mockReturnValue(context({}, { uvdl: '0.5' }))

        const { result } = renderHook(() => useAssetPrice('uvdl'))

        expect(result.current.change).toBe(0)
        expect(result.current.hasChange).toBe(false)
        expect(result.current.hasPrice).toBe(true)
    })
})
