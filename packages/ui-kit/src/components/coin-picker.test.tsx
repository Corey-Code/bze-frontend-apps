// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {ChakraProvider, defaultSystem} from '@chakra-ui/react'
import type {ComponentProps} from 'react'
import {CoinPicker} from './coin-picker'
import type {CoinOption} from '../utils/coin-options'

const coin = (denom: string, ticker: string, name: string, over: Partial<CoinOption> = {}): CoinOption => ({denom, ticker, name, type: 'Factory', ...over})
const BZE = coin('ubze', 'BZE', 'BeeZee', {type: 'Native', logo: 'bze.svg'})
const CTR = coin('factory/x/ctr', 'CTR', 'CoinTrunk')
const HONEY = coin('factory/x/honey', 'HONEY', 'Honey')
const ATOM = coin('ibc/atom', 'ATOM', 'Cosmos Hub', {type: 'IBC'})
const BEE = coin('factory/x/bee', 'BEE', 'Bee Token')
const OPTIONS = [HONEY, ATOM, CTR, BZE, BEE]

type Props = ComponentProps<typeof CoinPicker>
const renderPicker = (over: Partial<Props> = {}) => {
    const onChange = vi.fn()
    render(
        <ChakraProvider value={defaultSystem}>
            <CoinPicker value="factory/x/ctr" onChange={onChange} options={OPTIONS} ariaLabel="Deposit coin" presentation="popover" testId="coin" {...over}/>
        </ChakraProvider>,
    )
    return {onChange}
}
const open = () => fireEvent.click(screen.getByTestId('coin'))
const tickers = () => screen.getAllByRole('option').map(o => o.querySelector('strong')?.textContent)

const {scrollTo, scrollIntoView} = Element.prototype
beforeEach(() => {
    // jsdom lacks what Chakra's dialog (zag) touches when it opens
    Element.prototype.scrollTo = vi.fn()
    Element.prototype.scrollIntoView = vi.fn()
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    Element.prototype.scrollTo = scrollTo
    Element.prototype.scrollIntoView = scrollIntoView
})

describe('CoinPicker', () => {
    it('names the picked coin on its trigger and opens a listbox of options', () => {
        renderPicker()
        const trigger = screen.getByTestId('coin')
        expect(trigger.getAttribute('aria-label')).toBe('Deposit coin: CTR, CoinTrunk')
        expect(trigger.getAttribute('aria-haspopup')).toBe('listbox')
        expect(trigger.getAttribute('aria-expanded')).toBe('false')
        open()
        expect(trigger.getAttribute('aria-expanded')).toBe('true')
        expect(screen.getByRole('listbox', {name: 'Deposit coin'})).toBeTruthy()
        expect(screen.getAllByRole('option')).toHaveLength(5)
        expect(screen.getByTestId('coin-option-factory/x/ctr').getAttribute('aria-selected')).toBe('true')
    })

    it('pins the suggested coins in order with their reason, then a divider, then the rest A–Z by name', () => {
        renderPicker({value: 'ubze', pinned: [{denom: 'ubze', note: 'The chain coin'}, {denom: CTR.denom, note: 'Your voters stake it'}]})
        open()
        expect(tickers()).toEqual(['BZE', 'CTR', 'BEE', 'ATOM', 'HONEY'])
        const list = screen.getByTestId('coin-list')
        expect(list.textContent).toContain('Suggested')
        expect(list.textContent).toContain('All coins')
        expect(within(list).getByRole('separator')).toBeTruthy()
        expect(screen.getByTestId('coin-option-ubze').textContent).toContain('The chain coin')
    })

    it('lists a pinned coin once, and moves the coin set now up as "Set now"', () => {
        renderPicker({value: HONEY.denom, pinned: [{denom: 'ubze'}, {denom: 'ubze'}, {denom: CTR.denom}]})
        open()
        expect(tickers()).toEqual(['BZE', 'CTR', 'HONEY', 'BEE', 'ATOM'])
        expect(screen.getByTestId(`coin-option-${HONEY.denom}`).textContent).toContain('Set now')
    })

    it('always shows the coin set now, even one left out of the options (an old LP cost)', () => {
        renderPicker({value: 'ulp_7', pinned: [{denom: 'ubze'}], fallback: (d) => coin(d, 'BZE/HONEY', 'BZE/HONEY', {type: 'LP'})})
        expect(screen.getByTestId('coin').getAttribute('aria-label')).toBe('Deposit coin: BZE/HONEY, BZE/HONEY')
        open()
        const lp = screen.getByTestId('coin-option-ulp_7')
        expect(lp.textContent).toContain('Set now')
        expect(lp.textContent).toContain('LP')
        expect(lp.getAttribute('aria-selected')).toBe('true')
    })

    it('without a search box, opening moves focus to the list, so the arrows, Enter and Escape work', () => {
        const {onChange} = renderPicker({search: false})
        open()
        const list = screen.getByTestId('coin-list')
        expect(document.activeElement).toBe(list)
        fireEvent.keyDown(document.activeElement as Element, {key: 'ArrowDown'})
        fireEvent.keyDown(document.activeElement as Element, {key: 'Enter'})
        expect(onChange).toHaveBeenCalledTimes(1)
        open()
        fireEvent.keyDown(document.activeElement as Element, {key: 'Escape'})
        expect(screen.queryByTestId('coin-list')).toBeNull()
    })

    it('keeps the scroll of a long list inside it (no scrolling the page or drawer behind)', () => {
        renderPicker()
        open()
        expect(getComputedStyle(screen.getByTestId('coin-list')).overscrollBehavior).toBe('contain')
    })

    it('searches ticker, name and denom', () => {
        renderPicker({search: true})
        open()
        const search = screen.getByRole('combobox', {name: 'Search coins'})
        fireEvent.change(search, {target: {value: 'cosmos'}})
        expect(tickers()).toEqual(['ATOM'])
        fireEvent.change(search, {target: {value: 'x/hon'}})
        expect(tickers()).toEqual(['HONEY'])
        fireEvent.change(search, {target: {value: 'zzz'}})
        expect(screen.queryAllByRole('option')).toHaveLength(0)
        expect(screen.getByTestId('coin-list').textContent).toContain('No coin matches "zzz".')
    })

    it('shows the search from 8 coins (auto), or never when it is off', () => {
        renderPicker()
        open()
        expect(screen.queryByRole('combobox', {name: 'Search coins'})).toBeNull()
        cleanup()
        const many = Array.from({length: 8}, (_, i) => coin(`d${i}`, `T${i}`, `Token ${i}`))
        renderPicker({options: many, value: ''})
        open()
        expect(screen.getByRole('combobox', {name: 'Search coins'})).toBeTruthy()
        cleanup()
        renderPicker({options: many, value: '', search: false})
        open()
        expect(screen.queryByRole('combobox', {name: 'Search coins'})).toBeNull()
    })

    it('draws at most `limit` rows and says how to find the rest', () => {
        const many = Array.from({length: 30}, (_, i) => coin(`d${i}`, `T${String(i).padStart(2, '0')}`, `Token ${String(i).padStart(2, '0')}`))
        renderPicker({options: many, value: '', limit: 10})
        open()
        expect(screen.getAllByRole('option')).toHaveLength(10)
        expect(screen.getByTestId('coin-more').textContent).toBe('Showing 10 of 30 coins. Search to see more.')
        fireEvent.change(screen.getByRole('combobox', {name: 'Search coins'}), {target: {value: 'Token 2'}})
        expect(screen.getAllByRole('option')).toHaveLength(10)
        expect(screen.queryByTestId('coin-more')).toBeNull()
    })

    it('picks a coin on click and closes', () => {
        const {onChange} = renderPicker()
        open()
        fireEvent.click(screen.getByTestId(`coin-option-${ATOM.denom}`))
        expect(onChange).toHaveBeenCalledWith(ATOM.denom, expect.objectContaining({ticker: 'ATOM'}))
        expect(screen.queryByRole('listbox')).toBeNull()
    })

    it('a disabled coin says why and cannot be picked', () => {
        const {onChange} = renderPicker({options: [BZE, {...HONEY, disabledReason: 'The treasury holds none'}]})
        open()
        const honey = screen.getByTestId(`coin-option-${HONEY.denom}`)
        expect(honey.getAttribute('aria-disabled')).toBe('true')
        expect(honey.textContent).toContain('The treasury holds none')
        fireEvent.click(honey)
        expect(onChange).not.toHaveBeenCalled()
    })

    it('shows each balance only when asked', () => {
        const held = [{...BZE, balance: '250,000'}, {...CTR, balance: '12,000'}]
        renderPicker({options: held})
        open()
        expect(screen.queryAllByTestId('coin-balance')).toHaveLength(0)
        cleanup()
        renderPicker({options: held, showBalance: true, compare: null})
        open()
        expect(screen.getAllByTestId('coin-balance').map(b => b.textContent)).toEqual(['250,000', '12,000'])
    })

    it('draws a letter disc for a coin without a logo', () => {
        renderPicker()
        expect(within(screen.getByTestId('coin')).getByTestId('coin-letter').textContent).toBe('C')
    })

    it('moves with the arrow keys and picks with Enter; Escape closes', () => {
        const {onChange} = renderPicker({value: 'ubze', search: true})
        open()
        const search = screen.getByRole('combobox', {name: 'Search coins'})
        // the list opens on the picked coin (BZE, 2nd by name: Bee Token, BeeZee, CoinTrunk…); one down is CTR
        fireEvent.keyDown(search, {key: 'ArrowDown'})
        fireEvent.keyDown(search, {key: 'Enter'})
        expect(onChange).toHaveBeenCalledWith(CTR.denom, expect.anything())
        open()
        fireEvent.keyDown(screen.getByRole('combobox', {name: 'Search coins'}), {key: 'Escape'})
        expect(screen.queryByRole('listbox')).toBeNull()
    })

    it('opens as a bottom sheet when asked, with the search left unfocused', async () => {
        const {onChange} = renderPicker({presentation: 'sheet', search: true})
        open()
        const sheet = await screen.findByTestId('coin-sheet')
        expect(within(sheet).getByRole('listbox', {name: 'Deposit coin'})).toBeTruthy()
        expect(document.activeElement).not.toBe(within(sheet).getByRole('combobox', {name: 'Search coins'}))
        expect(screen.queryByTestId('coin-popover')).toBeNull()
        fireEvent.click(within(sheet).getByTestId(`coin-option-${BEE.denom}`))
        expect(onChange).toHaveBeenCalledWith(BEE.denom, expect.objectContaining({ticker: 'BEE'}))
        await waitFor(() => expect(screen.queryByTestId('coin-sheet')).toBeNull())
    })

    it('focuses the search when the popover opens on a wide screen', () => {
        renderPicker({search: true})
        open()
        expect(document.activeElement).toBe(screen.getByRole('combobox', {name: 'Search coins'}))
    })

    it('never focuses the search on a phone, even in a popover', () => {
        vi.stubGlobal('matchMedia', (query: string) => ({matches: true, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}}))
        renderPicker({search: true, presentation: 'popover'})
        open()
        expect(screen.getByTestId('coin-popover')).toBeTruthy()
        expect(document.activeElement).not.toBe(screen.getByRole('combobox', {name: 'Search coins'}))
    })

    it('picks the sheet by itself on a phone-sized screen', async () => {
        vi.stubGlobal('matchMedia', (query: string) => ({matches: query.includes('max-width'), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}}))
        renderPicker({presentation: 'auto'})
        open()
        expect(await screen.findByTestId('coin-sheet')).toBeTruthy()
    })

    it('opens as a popover on a wide screen (auto)', () => {
        vi.stubGlobal('matchMedia', (query: string) => ({matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}}))
        renderPicker({presentation: 'auto'})
        open()
        expect(screen.getByTestId('coin-popover')).toBeTruthy()
        expect(screen.queryByTestId('coin-sheet')).toBeNull()
    })
})
