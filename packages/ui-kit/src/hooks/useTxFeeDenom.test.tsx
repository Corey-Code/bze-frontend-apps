// @vitest-environment jsdom
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {act, render, waitFor} from '@testing-library/react'

import type {Asset} from '../types/asset'

// The real settings provider and storage; the pools and assets that decide which tokens can pay fees are fed directly.
const {pools, assetsMap} = vi.hoisted(() => ({
    pools: {list: [] as object[]},
    assetsMap: new Map<string, object>(),
}))

vi.mock('./useLiquidityPools', () => ({useLiquidityPools: () => ({pools: pools.list, isLoading: false})}))
vi.mock('./useAssets', () => ({useAssetsContext: () => ({assetsMap, isLoading: false})}))
vi.mock('../query/tradebin_params', () => ({getTradebinParams: async () => undefined}))
vi.mock('../constants/assets', () => ({getChainNativeAssetDenom: () => 'ubze'}))

import {SettingsProvider} from '../components/settings-provider'
import {SETTINGS_STORAGE_KEY} from '../constants/settings'
import {getFromLocalStorage} from '../storage/storage'
import {useSettings} from './useSettings'
import {useTxFeeDenom, type UseTxFeeDenomResult} from './useTxFeeDenom'

const asset = (denom: string): Asset => ({
    type: 'Factory', denom, decimals: 6, name: denom, ticker: denom, logo: '', stable: false, verified: true,
    supply: BigInt(1000), halted: false,
})

const DEEP = '200000000000'
const SHALLOW = '1000'
const poolOf = (reserve: string) => ({id: 'uusdc_ubze', base: 'ubze', quote: 'uusdc', reserve_base: reserve, reserve_quote: reserve})

let settings: ReturnType<typeof useSettings>
let fee: UseTxFeeDenomResult

function Probe() {
    settings = useSettings()
    fee = useTxFeeDenom()
    return null
}

const App = () => <SettingsProvider><Probe/></SettingsProvider>

const storedSettings = () => getFromLocalStorage(SETTINGS_STORAGE_KEY)
/** Every localStorage entry, raw: any write shows up as a difference. */
const storageSnapshot = () => JSON.stringify(Array.from({length: localStorage.length}, (_, i) => {
    const key = localStorage.key(i) ?? ''
    return [key, localStorage.getItem(key)]
}))

beforeEach(() => {
    localStorage.clear()
    assetsMap.clear()
    assetsMap.set('ubze', asset('ubze'))
    assetsMap.set('uusdc', asset('uusdc'))
    pools.list = [poolOf(DEEP)]
})

/** Saves uusdc as the fee token the way the settings drawer does, then returns a snapshot of the storage. */
const saveUsdc = () => {
    act(() => {
        settings.updatePreferredFeeDenom('uusdc')
    })
    expect(JSON.parse(storedSettings() ?? '{}').preferredFeeDenom).toBe('uusdc')
    return storageSnapshot()
}

describe('useTxFeeDenom and the saved fee token', () => {
    it('pays in BZE while the saved token is not a valid fee token, without touching the saved choice', async () => {
        const {rerender} = render(<App/>)
        const saved = saveUsdc()

        pools.list = [poolOf(SHALLOW)]
        rerender(<App/>)
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })

        expect(fee.denom).toBe('ubze')
        expect(fee.isNative).toBe(true)
        expect(settings.feeDenom).toBe('uusdc')
        expect(settings.settings.preferredFeeDenom).toBe('uusdc')
        expect(storageSnapshot()).toBe(saved)
    })

    it('uses the saved token again once it is a valid fee token again', async () => {
        const {rerender} = render(<App/>)
        const saved = saveUsdc()

        pools.list = [poolOf(SHALLOW)]
        rerender(<App/>)
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
        expect(fee.denom).toBe('ubze')

        pools.list = [poolOf(DEEP)]
        rerender(<App/>)

        await waitFor(() => expect(fee.denom).toBe('uusdc'))
        expect(fee.isNative).toBe(false)
        expect(storageSnapshot()).toBe(saved)
    })

    it('still saves an explicit change by the user', () => {
        render(<App/>)
        saveUsdc()

        act(() => {
            settings.updatePreferredFeeDenom(undefined)
        })

        expect(settings.feeDenom).toBe('ubze')
        expect(JSON.parse(storedSettings() ?? '{}').preferredFeeDenom).toBeUndefined()
        expect(fee.denom).toBe('ubze')
    })
})
