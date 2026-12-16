// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'

import type { Asset } from '../types/asset'

// The hook derives fee tokens from the pools and assets of the app's context and the user's
// preferred fee denom from settings; all are fed directly.
const { useLiquidityPoolsMock, useAssetsContextMock, useSettingsMock, updatePreferredFeeDenomMock, getTradebinParamsMock } = vi.hoisted(() => ({
    getTradebinParamsMock: vi.fn(),
    useLiquidityPoolsMock: vi.fn(),
    useAssetsContextMock: vi.fn(),
    useSettingsMock: vi.fn(),
    updatePreferredFeeDenomMock: vi.fn(),
}))

vi.mock('./useLiquidityPools', () => ({ useLiquidityPools: () => useLiquidityPoolsMock() }))
vi.mock('./useAssets', () => ({ useAssetsContext: () => useAssetsContextMock() }))
vi.mock('./useSettings', () => ({ useSettings: () => useSettingsMock() }))
vi.mock('../query/tradebin_params', () => ({ getTradebinParams: () => getTradebinParamsMock() }))
vi.mock('../constants/assets', () => ({ getChainNativeAssetDenom: () => 'ubze' }))

import { useFeeTokens } from './useFeeTokens'

const asset = (denom: string, halted = false): Asset => ({
    type: 'Factory', denom, decimals: 6, name: denom, ticker: denom, logo: '', stable: false, verified: true,
    supply: BigInt(1000), halted,
})

const DEEP = '200000000000'
const pool = (other: string) => ({ id: `${other}_ubze`, base: 'ubze', quote: other, reserve_base: DEEP, reserve_quote: DEEP })

describe('useFeeTokens', () => {
    beforeEach(() => {
        updatePreferredFeeDenomMock.mockReset()
        getTradebinParamsMock.mockReset()
        getTradebinParamsMock.mockResolvedValue(undefined)
        useLiquidityPoolsMock.mockReturnValue({ pools: [pool('uactive'), pool('uhalted')], isLoading: false })
        useAssetsContextMock.mockReturnValue({
            assetsMap: new Map([['ubze', asset('ubze')], ['uactive', asset('uactive')], ['uhalted', asset('uhalted', true)]]),
            isLoading: false,
        })
        useSettingsMock.mockReturnValue({ feeDenom: 'ubze', updatePreferredFeeDenom: updatePreferredFeeDenomMock })
    })

    it('never offers a halted denom as fee token', async () => {
        const { result } = renderHook(() => useFeeTokens())
        await waitFor(() => expect(result.current.isLoading).toBe(false))

        expect(result.current.feeTokens.map(t => t.denom)).toEqual(['ubze', 'uactive'])
        expect(result.current.isValidFeeDenom('uhalted')).toBe(false)
        expect(result.current.isValidFeeDenom('uactive')).toBe(true)
    })

    it('never rewrites the saved fee token when it is no longer a valid fee token', async () => {
        useSettingsMock.mockReturnValue({ feeDenom: 'uhalted', updatePreferredFeeDenom: updatePreferredFeeDenomMock })
        const { result, rerender } = renderHook(() => useFeeTokens())

        // let every effect run (the params fetch resolves), then check nothing was written
        await waitFor(() => expect(result.current.isLoading).toBe(false))
        rerender()
        await new Promise((resolve) => setTimeout(resolve, 20))

        expect(result.current.isValidFeeDenom('uhalted')).toBe(false)
        expect(updatePreferredFeeDenomMock).not.toHaveBeenCalled()
    })

    it('is loading, with no fee tokens, until the min liquidity param is known', async () => {
        let resolveParams: (value: unknown) => void = () => undefined
        getTradebinParamsMock.mockReturnValue(new Promise((resolve) => { resolveParams = resolve }))
        // deep enough for the default threshold, too shallow for the chain's value
        useLiquidityPoolsMock.mockReturnValue({ pools: [pool('uactive')], isLoading: false })
        const { result } = renderHook(() => useFeeTokens())

        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(result.current.isLoading).toBe(true)
        expect(result.current.feeTokens).toEqual([])
        expect(result.current.isValidFeeDenom('uactive')).toBe(false)

        resolveParams({ minNativeLiquidityForModuleSwap: '300000000000' })
        await waitFor(() => expect(result.current.isLoading).toBe(false))
        expect(result.current.minLiquidity).toBe(300000000000)
        expect(result.current.feeTokens.map(t => t.denom)).toEqual(['ubze'])
    })

    it('falls back to the default threshold when the params fetch fails', async () => {
        getTradebinParamsMock.mockRejectedValue(new Error('offline'))
        const { result } = renderHook(() => useFeeTokens())

        await waitFor(() => expect(result.current.isLoading).toBe(false))
        expect(result.current.minLiquidity).toBe(100000000000)
        expect(result.current.isValidFeeDenom('uactive')).toBe(true)
    })
})
