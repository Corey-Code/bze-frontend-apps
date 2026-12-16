// @vitest-environment jsdom
import {beforeEach, describe, expect, it} from 'vitest'
import {act, render} from '@testing-library/react'

import {SettingsProvider} from '../components/settings-provider'
import {usePageFeeDenom} from './usePageFeeDenom'
import {useSettings} from './useSettings'

type Seen = ReturnType<typeof useSettings>
let seen: Seen

function Probe() {
    seen = useSettings()
    return null
}

function Page({denom}: {denom?: string}) {
    usePageFeeDenom(denom)
    return null
}

function App({page}: {page?: {denom?: string}}) {
    return (
        <SettingsProvider>
            <Probe/>
            {page ? <Page denom={page.denom}/> : null}
        </SettingsProvider>
    )
}

beforeEach(() => {
    localStorage.clear()
})

describe('usePageFeeDenom', () => {
    it('overrides the fee denom while the page is mounted and leaves the saved preference alone', () => {
        const {rerender} = render(<App/>)
        act(() => {
            seen.updatePreferredFeeDenom('uusdc')
        })
        const saved = JSON.stringify(seen.settings)

        rerender(<App page={{denom: 'factory/bze1x/utok'}}/>)

        expect(seen.feeDenomOverride).toBe('factory/bze1x/utok')
        expect(seen.feeDenom).toBe('uusdc')
        expect(JSON.stringify(seen.settings)).toBe(saved)
        expect(seen.settings.preferredFeeDenom).toBe('uusdc')
    })

    it('clears the override when the page unmounts, keeping the saved preference', () => {
        const {rerender} = render(<App page={{denom: 'factory/bze1x/utok'}}/>)
        act(() => {
            seen.updatePreferredFeeDenom('uusdc')
        })

        rerender(<App/>)

        expect(seen.feeDenomOverride).toBeUndefined()
        expect(seen.feeDenom).toBe('uusdc')
    })

    it('sets nothing while the denom is undefined', () => {
        render(<App page={{denom: undefined}}/>)

        expect(seen.feeDenomOverride).toBeUndefined()
    })
})
