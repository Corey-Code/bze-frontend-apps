// @vitest-environment jsdom
import BigNumber from 'bignumber.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ChakraProvider } from '@chakra-ui/react'

const { state, configsMock, updatePreferredFeeDenomMock, updateEndpointsMock } = vi.hoisted(() => ({
    state: { preferredFeeDenom: 'ubze' as string | undefined, feeTokensLoading: false },
    configsMock: vi.fn(),
    updatePreferredFeeDenomMock: vi.fn(() => true),
    updateEndpointsMock: vi.fn(() => true),
}))

vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'dark', setTheme: vi.fn() }) }))
vi.mock('../../hooks/useToast', () => ({ useToast: () => ({ toast: { success: vi.fn(), error: vi.fn() } }) }))
vi.mock('../../hooks/useConnectionType', () => ({ useConnectionType: () => ({ connectionType: 'polling' }) }))
vi.mock('../../utils/validation', async (importActual) => ({
    ...(await importActual<typeof import('../../utils/validation')>()),
    validateEndpoints: async () => ({ isValid: true, rest: { isValid: true }, rpc: { isValid: true } }),
}))
// a fee token the user saved that can't pay fees any more (not in the fee token list below)
vi.mock('../../hooks/useAssets', () => ({
    useAssetsContext: () => ({ assetsMap: new Map([['factory/a/gone', { denom: 'factory/a/gone', ticker: 'GONE', name: 'Gone', logo: '', type: 'Factory', verified: true }]]), isLoading: false }),
}))
vi.mock('../../hooks/useDenomConfigs', () => ({ useDenomConfigs: (d: string[]) => configsMock(d) }))
vi.mock('../../hooks/useFeeTokens', () => {
    const tok = (denom: string, ticker: string) => ({ denom, ticker, name: ticker })
    const feeTokens = [tok('ubze', 'BZE'), tok('factory/a/surch', 'SURCH'), tok('factory/a/xfer', 'XFER'), tok('factory/a/both', 'BOTH'), tok('factory/a/none', 'NONE'), tok('factory/a/old', 'OLD'), tok('factory/a/tiny', 'TINY')]
    return { useFeeTokens: () => (state.feeTokensLoading ? { feeTokens: [], isLoading: true } : { feeTokens, isLoading: false }) }
})
vi.mock('../../hooks/useSettings', () => {
    // one settings object per stored denom, like the real hook: a new object on every render would reset the form
    const cache = new Map<string | undefined, object>()
    const settingsFor = (denom: string | undefined) => {
        if (!cache.has(denom)) cache.set(denom, { endpoints: { restEndpoint: 'https://rest.example', rpcEndpoint: 'https://rpc.example' }, preferredFeeDenom: denom })
        return cache.get(denom)
    }
    return {
        useSettings: () => {
            const settings = settingsFor(state.preferredFeeDenom)
            return { settings, isLoaded: true, updateEndpoints: updateEndpointsMock, updatePreferredFeeDenom: updatePreferredFeeDenomMock, defaultSettings: settings }
        },
    }
})

import { createHiveGlowSystem } from '../../theme'
import { SettingsSidebarContent } from './settings-sidebar'

const cfg = (gas: string, transfer: string, communityPool = '') =>
    ({ status: 'ok', communityPool, gasSurcharge: new BigNumber(gas), transferFee: new BigNumber(transfer) })

const wrapper = ({ children }: { children: ReactNode }) => (
    <ChakraProvider value={createHiveGlowSystem('dex')}>{children}</ChakraProvider>
)

const renderDrawer = async (preferred: string | undefined, configs: Record<string, ReturnType<typeof cfg>>) => {
    state.preferredFeeDenom = preferred
    configsMock.mockReturnValue(new Map(Object.entries(configs)))
    render(<SettingsSidebarContent />, { wrapper })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })
}

const unsupported = { status: 'unsupported', communityPool: '', gasSurcharge: new BigNumber(0), transferFee: new BigNumber(0) }

const ALL = {
    'factory/a/surch': cfg('0.5', '0', 'bze1pool'),
    'factory/a/xfer': cfg('0', '0.01'),
    'factory/a/both': cfg('0.5', '0.01'),
    'factory/a/none': cfg('0', '0'),
    'factory/a/old': unsupported,
    'factory/a/tiny': cfg('0.00001', '0.00001'),
}

// jsdom has no ResizeObserver; Chakra parts may need one.
beforeEach(() => {
    updatePreferredFeeDenomMock.mockClear()
    updateEndpointsMock.mockClear()
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})

afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
})

describe('SettingsSidebarContent fee token notes', () => {
    it('notes each option with a setting, in the same order, and none for BZE or a zero config', async () => {
        await renderDrawer('ubze', ALL)
        fireEvent.click(screen.getByTestId('fee-token-picker'))

        const notes = await screen.findAllByText(/network fee|app fees/)
        expect(notes.map(n => n.textContent)).toEqual(['network fee +50%', 'app fees +1%', 'network fee +50% · app fees +1%', 'network fee +<0.01% · app fees +<0.01%'])
        expect(screen.getAllByRole('option').map(o => o.querySelector('strong')?.textContent)).toEqual(['BZE', 'SURCH', 'XFER', 'BOTH', 'NONE', 'OLD', 'TINY'])
    })

    it('uses the shared coin picker: a list whose scroll stays inside it, and a pick changes the explanation', async () => {
        await renderDrawer('ubze', ALL)
        const trigger = screen.getByTestId('fee-token-picker')
        expect(trigger.getAttribute('aria-haspopup')).toBe('listbox')
        expect(trigger.getAttribute('aria-label')).toBe('Preferred fee token: BZE, BZE')
        fireEvent.click(trigger)

        const list = screen.getByTestId('fee-token-picker-list')
        expect(getComputedStyle(list).overscrollBehavior).toBe('contain')
        fireEvent.click(screen.getByTestId('fee-token-picker-option-factory/a/xfer'))
        expect(screen.queryByTestId('fee-token-picker-list')).toBeNull()
        expect(screen.getByText('App fees paid in XFER cost 1% more.')).toBeTruthy()
    })

    it('while the fee tokens load, shows the default text and is disabled, never a raw denom', async () => {
        state.feeTokensLoading = true
        try {
            await renderDrawer('ubze', ALL)
            const trigger = screen.getByTestId('fee-token-picker')
            expect(trigger.textContent).toBe('Native Token (default)')
            expect(trigger).toHaveProperty('disabled', true)
        } finally {
            state.feeTokensLoading = false
        }
    })

    it('explains a surcharge token whose fees go to the community', async () => {
        await renderDrawer('factory/a/surch', ALL)
        expect(screen.getByText('Paying fees in SURCH costs 50% more network fee, which goes to the SURCH community.')).toBeTruthy()
    })

    it('explains a burned surcharge together with the app fee', async () => {
        await renderDrawer('factory/a/both', ALL)
        expect(screen.getByText('Paying fees in BOTH costs 50% more network fee, which is burned. App fees paid in BOTH cost 1% more.')).toBeTruthy()
    })

    it('explains a transfer-fee-only token', async () => {
        await renderDrawer('factory/a/xfer', ALL)
        expect(screen.getByText('App fees paid in XFER cost 1% more.')).toBeTruthy()
    })

    it('shows no explanation for BZE, a token without settings or a v8.2.0 node', async () => {
        await renderDrawer('factory/a/none', ALL)
        expect(screen.queryByText(/Paying fees in|App fees paid in/)).toBeNull()
        cleanup()
        await renderDrawer('ubze', ALL)
        expect(screen.queryByText(/Paying fees in|App fees paid in/)).toBeNull()
    })

    it('shows no note or explanation for a v8.2.0 node (unsupported, zeroed config)', async () => {
        await renderDrawer('factory/a/old', ALL)
        expect(screen.queryByText(/Paying fees in|App fees paid in/)).toBeNull()
    })

    it('shows "<0.01%" for a ratio below 0.01%, never "0%"', async () => {
        await renderDrawer('factory/a/tiny', ALL)
        expect(screen.getByText('Paying fees in TINY costs <0.01% more network fee, which is burned. App fees paid in TINY cost <0.01% more.')).toBeTruthy()
        expect(screen.queryByText(/\+0%|[^.<]0% more/)).toBeNull()
    })
})

describe('SettingsSidebarContent saved fee token that cannot pay fees', () => {
    it('keeps it selected and says BZE pays until it can again, without rewriting it', async () => {
        await renderDrawer('factory/a/gone', ALL)

        expect(screen.getByTestId('fee-token-picker').getAttribute('aria-label')).toContain('GONE')
        expect(screen.getByTestId('fee-token-not-usable').textContent).toBe(
            "GONE can't pay fees right now: its liquidity pool with BZE is too small or the token is halted. Fees are paid in BZE until GONE can pay them again; your choice stays saved.",
        )
        fireEvent.click(screen.getByTestId('fee-token-picker'))
        expect(screen.getByTestId('fee-token-picker-option-factory/a/gone').textContent).toContain('not usable right now')
        expect(updatePreferredFeeDenomMock).not.toHaveBeenCalled()
    })

    it('saving the other settings keeps the saved fee token as it is', async () => {
        await renderDrawer('factory/a/gone', ALL)

        fireEvent.change(screen.getByLabelText('REST Endpoint'), { target: { value: 'https://rest2.example' } })
        await act(async () => { fireEvent.click(screen.getByText('Save Settings')) })

        expect(updateEndpointsMock).toHaveBeenCalled()
        expect(updatePreferredFeeDenomMock).toHaveBeenCalledWith('factory/a/gone')
    })

    it('an explicit pick of a usable token is saved', async () => {
        await renderDrawer('factory/a/gone', ALL)

        fireEvent.click(screen.getByTestId('fee-token-picker'))
        fireEvent.click(screen.getByTestId('fee-token-picker-option-factory/a/xfer'))
        expect(screen.queryByTestId('fee-token-not-usable')).toBeNull()
        await act(async () => { fireEvent.click(screen.getByText('Save Settings')) })

        expect(updatePreferredFeeDenomMock).toHaveBeenCalledWith('factory/a/xfer')
    })

    it('shows no warning for a usable saved token or BZE', async () => {
        await renderDrawer('factory/a/xfer', ALL)
        expect(screen.queryByTestId('fee-token-not-usable')).toBeNull()
        cleanup()
        await renderDrawer('ubze', ALL)
        expect(screen.queryByTestId('fee-token-not-usable')).toBeNull()
    })

    it('shows no warning while the fee tokens (or the min liquidity param) are still loading', async () => {
        state.feeTokensLoading = true
        try {
            await renderDrawer('factory/a/gone', ALL)
            expect(screen.queryByTestId('fee-token-not-usable')).toBeNull()
        } finally {
            state.feeTokensLoading = false
        }
    })
})
