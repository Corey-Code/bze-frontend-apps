// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {cleanup, fireEvent, render, screen, within} from '@testing-library/react'
import {ChakraProvider, defaultSystem} from '@chakra-ui/react'
import type {ComponentProps} from 'react'
import {RECORDED_PARAMS} from '../../query/dao.fixtures'
import {presetRules, type DaoRulesDraft} from '../../utils/dao/create'
import type {CoinOption} from '../../utils/coin-options'
import {DaoRulesForm} from './dao-rules-form'

const HONEY = 'factory/bze1x/honey'
const SM = presetRules('simple-majority')
// HONEY has 20,000,000 in supply: its Token community deposit is 1,000
const SUPPLY = (d: string) => (d === HONEY ? '20000000' : undefined)
const TC = presetRules('token-community', HONEY, SUPPLY)
const COINS: CoinOption[] = [
    {denom: 'ubze', ticker: 'BZE', name: 'BeeZee', type: 'Native'},
    {denom: 'ibc/atom', ticker: 'ATOM', name: 'Cosmos Hub', type: 'IBC'},
    {denom: HONEY, ticker: 'HONEY', name: 'Honey', type: 'Factory'},
    {denom: 'factory/bze1x/bee', ticker: 'BEE', name: 'Bee Token', type: 'Factory'},
]
const tickerOf = (d: string) => COINS.find(c => c.denom === d)?.ticker ?? d

type Props = ComponentProps<typeof DaoRulesForm>
const renderForm = (over: Partial<Props> = {}) => {
    const onChange = vi.fn()
    render(
        <ChakraProvider value={defaultSystem}>
            <DaoRulesForm
                presetId="simple-majority"
                rules={SM}
                onChange={onChange}
                params={RECORDED_PARAMS.params}
                voters="members"
                stake={false}
                denoms={['ubze']}
                tickerOf={tickerOf}
                decimalsOf={() => 6}
                nativeDenom="ubze"
                coinPresentation="popover"
                {...over}
            />
        </ChakraProvider>,
    )
    return {onChange, last: () => onChange.mock.lastCall as [string, DaoRulesDraft]}
}

/** Every piece of text the form shows on its own (the tips closed). */
const texts = (root: HTMLElement): string[] => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const out: string[] = []
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = n.textContent?.trim()
        if (t) out.push(t)
    }
    return out
}

const {scrollTo, scrollIntoView} = Element.prototype
beforeEach(() => {
    // jsdom lacks what Chakra's Select (zag) touches when it opens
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

describe('DaoRulesForm', () => {
    it('offers a Stakers DAO three compact preset cards and no Custom card', () => {
        renderForm({voters: 'voting power', stake: true})
        const cards = within(screen.getByRole('radiogroup', {name: 'Rules preset'})).getAllByRole('radio')
        expect(cards.map(c => c.querySelector('strong')?.textContent)).toEqual(['Small council', 'Simple majority', 'Token community'])
        expect(screen.queryByTestId('preset-custom')).toBeNull()
        expect(screen.getByTestId('preset-small-council').textContent).toContain('3–15 people who act fast')
        expect(screen.getByTestId('preset-simple-majority').getAttribute('aria-checked')).toBe('true')
    })

    it('offers a member list no Token community card (it has no token)', () => {
        renderForm()
        const cards = within(screen.getByRole('radiogroup', {name: 'Rules preset'})).getAllByRole('radio')
        expect(cards.map(c => c.querySelector('strong')?.textContent)).toEqual(['Small council', 'Simple majority'])
        expect(screen.queryByTestId('preset-token-community')).toBeNull()
    })

    it('shows every field, always, under five headings with the new labels', () => {
        renderForm()
        const form = screen.getByTestId('rules-form')
        expect(form.textContent).not.toContain('Every setting')
        expect(form.querySelector('details')).toBeNull()
        for (const group of ['voting', 'expedited', 'propose', 'cost', 'deposit']) expect(screen.getByTestId(`rules-group-${group}`)).toBeTruthy()
        expect((screen.getByLabelText('Turnout') as HTMLInputElement).value).toBe('40')
        expect((screen.getByLabelText('Yes') as HTMLInputElement).value).toBe('50')
        expect((screen.getByLabelText('Voting time') as HTMLInputElement).value).toBe('7')
        expect(screen.getByRole('radiogroup', {name: 'Who can submit'}).textContent).toBe('Members onlyAnyone')
        for (const old of ['Quorum (% of all voting power)', 'Pass threshold', 'Voting period', 'Expedite yes', 'Turnout needed', 'Yes needed', 'Voting duration']) {
            expect(form.textContent).not.toContain(old)
        }
    })

    it('keeps the text short: no long line but the free-proposals warning', () => {
        renderForm()
        const long = texts(screen.getByTestId('rules-form')).filter(t => t.length > 60 && !t.startsWith('Proposals are free:') && !t.startsWith('Proposals cost nothing here:'))
        expect(long).toEqual([])
    })

    it('the tips name the term ("Quorum: …", "Threshold: …", "Expedite quorum: …")', () => {
        renderForm({rules: {...SM, allowExpedite: true}})
        const tipOf = (button: HTMLElement) => {
            fireEvent.click(button)
            const text = within(button.parentElement!).getByRole('status').textContent ?? ''
            fireEvent.click(button)
            return text
        }
        const [turnout, expediteTurnout] = screen.getAllByRole('button', {name: 'About Turnout'})
        const [yes, expediteYes] = screen.getAllByRole('button', {name: 'About Yes'})
        expect(tipOf(turnout)).toBe('Quorum: the share of all members that must vote.')
        expect(tipOf(yes)).toMatch(/^Threshold: /)
        expect(tipOf(expediteTurnout)).toMatch(/^Expedite quorum: /)
        expect(tipOf(expediteYes)).toMatch(/^Expedite threshold: /)
        expect(tipOf(screen.getByRole('button', {name: 'About Small council'}))).toContain('3-day vote')
    })

    it('a preset fills every field', () => {
        const {onChange} = renderForm({voters: 'voting power', stake: true})
        fireEvent.click(screen.getByTestId('preset-small-council'))
        expect(onChange).toHaveBeenCalledWith('small-council', presetRules('small-council'))
        fireEvent.click(screen.getByTestId('preset-token-community'))
        expect(onChange).toHaveBeenLastCalledWith('token-community', presetRules('token-community'))
    })

    it('a Token community preset takes its deposit in the given staking token, sized by its supply', () => {
        const {onChange} = renderForm({voters: 'voting power', stake: true, depositDenom: HONEY, supplyOf: SUPPLY})
        fireEvent.click(screen.getByTestId('preset-token-community'))
        expect(onChange).toHaveBeenCalledWith('token-community', TC)
        expect(TC).toMatchObject({depositAmount: '1000', depositDenom: HONEY})
        cleanup()
        const bigger = renderForm({voters: 'voting power', stake: true, depositDenom: HONEY, supplyOf: () => '64000000'})
        fireEvent.click(screen.getByTestId('preset-token-community'))
        expect(bigger.last()[1]).toMatchObject({depositAmount: '3000', depositDenom: HONEY})
    })

    it('an edit keeps the preset picked', () => {
        const {last} = renderForm()
        fireEvent.change(screen.getByLabelText('Turnout'), {target: {value: '45'}})
        expect(last()).toEqual(['simple-majority', {...SM, quorumPct: '45'}])
    })

    it('edited fields show "Edited", a "was …" note and the bar with Reset; Reset brings the preset back', () => {
        const {onChange} = renderForm({rules: {...SM, quorumPct: '45', openSubmission: true}})
        expect(screen.getByTestId('preset-simple-majority').textContent).toContain('Edited')
        expect(screen.getByTestId('rules-edited').textContent).toContain('Edited from Simple majority · 2 fields')
        expect(screen.getByTestId('rules-quorumPct').getAttribute('data-edited')).toBe('')
        expect(screen.getByTestId('rules-quorumPct').textContent).toContain('Edited · was 40 %')
        expect(screen.getByTestId('rules-group-propose').textContent).toContain('Edited · was Members only')
        expect(screen.getByTestId('rules-thresholdPct').getAttribute('data-edited')).toBeNull()
        fireEvent.click(screen.getByRole('button', {name: 'Reset to Simple majority'}))
        expect(onChange).toHaveBeenCalledWith('simple-majority', SM)
    })

    it('a value typed back is no edit, and the unedited form shows no marks', () => {
        renderForm({rules: {...SM, quorumPct: '40.0'}})
        expect(screen.queryByTestId('rules-edited')).toBeNull()
        expect(screen.queryByTestId('preset-edited')).toBeNull()
        expect(screen.queryAllByTestId('rules-was')).toHaveLength(0)
    })

    it('old rules with no preset show no card picked and no edited marks', () => {
        renderForm({presetId: 'custom', rules: {...SM, votingDays: '5'}})
        for (const card of within(screen.getByRole('radiogroup', {name: 'Rules preset'})).getAllByRole('radio')) {
            expect(card.getAttribute('aria-checked')).toBe('false')
        }
        expect(screen.queryByTestId('rules-edited')).toBeNull()
    })

    it('compares with a given baseline (the composer\'s current rules) whatever card is picked', () => {
        const current = {...SM, quorumPct: '33.4'}
        renderForm({
            presetId: 'small-council',
            rules: presetRules('small-council'),
            presets: [{id: 'current', name: 'Current rules', line: 'Today', rules: current, editedFrom: 'Changed from the current rules', resetLabel: 'Reset to current'}],
            baselineId: 'current',
        })
        expect(screen.getByTestId('rules-edited').textContent).toMatch(/^Changed from the current rules · \d+ fields/)
        expect(screen.getByTestId('rules-quorumPct').textContent).toContain('was 33.4 %')
        expect(screen.getByRole('button', {name: 'Reset to current'})).toBeTruthy()
    })

    describe('fields that do not apply hide', () => {
        it('the expedited fields only with expedited proposals allowed', () => {
            renderForm()
            expect(screen.queryByLabelText('Expedited voting time')).toBeNull()
            expect(screen.getByTestId('rules-expedite-off').textContent).toBe('Off: every proposal runs the full voting duration.')
            cleanup()
            renderForm({rules: {...SM, allowExpedite: true}})
            expect(screen.getByLabelText('Expedited voting time')).toBeTruthy()
            expect(screen.getAllByLabelText('Turnout')).toHaveLength(2)
            expect(screen.getAllByLabelText('Yes')).toHaveLength(2)
            expect(screen.queryByTestId('rules-expedite-off')).toBeNull()
        })

        it('"Goes to" only with a cost', () => {
            renderForm()
            expect(screen.queryByTestId('rules-costDestination')).toBeNull()
            cleanup()
            renderForm({rules: {...SM, costAmount: '5'}})
            expect(screen.getByTestId('rules-costDestination').textContent).toContain('Goes to')
        })

        it('"Kept deposits go to" only when a deposit can be kept', () => {
            renderForm()
            expect(screen.queryByTestId('rules-refundPolicy')).toBeNull()
            expect(screen.queryByTestId('rules-keptDepositDestination')).toBeNull()
            cleanup()
            renderForm({rules: {...SM, depositAmount: '10', refundPolicy: 'ALWAYS'}})
            expect(screen.getByTestId('rules-refundPolicy')).toBeTruthy()
            expect(screen.queryByTestId('rules-keptDepositDestination')).toBeNull()
            cleanup()
            renderForm({rules: TC, presetId: 'token-community', depositDenom: HONEY})
            expect(screen.getByTestId('rules-keptDepositDestination').textContent).toContain('Kept deposits go to')
        })

        it('turning expedite on brings its fields up to the visible ones, so they open valid', () => {
            const {last} = renderForm({rules: {...SM, quorumPct: '60', expediteQuorumPct: '10', expeditedDays: '30'}})
            fireEvent.click(screen.getByRole('switch', {name: 'Allow expedited proposals'}))
            expect(last()[1]).toMatchObject({allowExpedite: true, expediteQuorumPct: '60', expeditedDays: '7', expediteThresholdPct: '50'})
        })
    })

    describe('errors', () => {
        it('sit under their field, and never under a hidden one', () => {
            renderForm({rules: {...SM, expeditedDays: '30'}})
            // expedite is off: its 30-day period is hidden and follows the voting duration
            expect(screen.queryAllByTestId('rules-field-error')).toHaveLength(0)
            cleanup()
            renderForm({rules: {...SM, allowExpedite: true, expeditedDays: '30'}, error: 'The expedited period cannot be longer than the voting period.'})
            const errors = screen.getAllByTestId('rules-field-error')
            expect(errors.map(e => e.textContent)).toEqual(['At most the voting duration (7 days).'])
            expect(screen.getByTestId('rules-expeditedDays').contains(errors[0])).toBe(true)
            // the field explains it: no second notice
            expect(screen.queryByText('Check the rules')).toBeNull()
        })

        it('a stakers DAO refuses an expedited duration shorter than the minimum expedite delay, and says why', () => {
            // the recorded params: min_expedite_delay 1 day
            const short = {...TC, expeditedDays: '12', expeditedUnit: 'hours' as const}
            renderForm({rules: short, presetId: 'token-community', depositDenom: HONEY, voters: 'voting power', stake: true})
            const errors = screen.getAllByTestId('rules-field-error')
            expect(errors.map(e => e.textContent)).toEqual([
                'At least 1 day: a stakers DAO settles an expedited vote early at the earliest 1 day after it is submitted, so a shorter one could never settle early.',
            ])
            expect(screen.getByTestId('rules-expeditedDays').contains(errors[0])).toBe(true)
            cleanup()
            // a member list keeps no delay
            renderForm({rules: short, presetId: 'token-community', depositDenom: HONEY, voters: 'members', stake: false})
            expect(screen.queryAllByTestId('rules-field-error')).toHaveLength(0)
        })

        it('changing a DAO that already has a shorter expedited duration: only a new value is checked against the delay', () => {
            const short = {...TC, expeditedDays: '12', expeditedUnit: 'hours' as const}
            // unchanged (also as 0.5 days): no error, the other rules can still change
            renderForm({rules: {...short, quorumPct: '40'}, presetId: 'current', depositDenom: HONEY, voters: 'voting power', stake: true, currentRules: short})
            expect(screen.queryAllByTestId('rules-field-error')).toHaveLength(0)
            cleanup()
            renderForm({rules: {...short, expeditedDays: '0.5', expeditedUnit: 'days'}, presetId: 'current', depositDenom: HONEY, voters: 'voting power', stake: true, currentRules: short})
            expect(screen.queryAllByTestId('rules-field-error')).toHaveLength(0)
            cleanup()
            // another value below the delay is refused
            renderForm({rules: {...short, expeditedDays: '6'}, presetId: 'current', depositDenom: HONEY, voters: 'voting power', stake: true, currentRules: short})
            expect(screen.getByTestId('rules-expeditedDays').textContent).toContain('At least 1 day: a stakers DAO settles an expedited vote early')
        })

        it('a problem no field explains is shown below the form', () => {
            renderForm({error: 'Something the chain refuses.'})
            expect(screen.getByText('Something the chain refuses.')).toBeTruthy()
        })

        it('a coin amount with too many decimals says so in field words', () => {
            renderForm({rules: {...SM, costAmount: '0.0000001'}})
            expect(screen.getByTestId('rules-cost').textContent).toContain('BZE has at most 6 decimals.')
        })
    })

    describe('the cost and deposit coins', () => {
        const open = (kind: 'cost' | 'deposit') => fireEvent.click(screen.getByTestId(`rules-${kind}-coin`))
        const listed = (kind: 'cost' | 'deposit' = 'deposit') => within(screen.getByTestId(`rules-${kind}-coin-list`)).getAllByRole('option').map(o => o.querySelector('strong')?.textContent)

        it('pin BZE, then the staked token, then the coin set now; the rest A–Z by name', () => {
            renderForm({
                coins: COINS,
                suggestedCoins: [{denom: 'ubze', note: 'The chain coin'}, {denom: HONEY, note: 'Your voters stake it'}],
                rules: {...SM, depositAmount: '5', depositDenom: 'factory/bze1x/bee'},
            })
            open('deposit')
            expect(listed()).toEqual(['BZE', 'HONEY', 'BEE', 'ATOM'])
            expect(screen.getByTestId('rules-deposit-coin-option-factory/bze1x/bee').textContent).toContain('Set now')
        })

        it('always show the coin set now, even an LP share the host leaves out', () => {
            renderForm({coins: COINS, suggestedCoins: [{denom: 'ubze'}], rules: {...SM, costAmount: '1', costDenom: 'ulp_3'}})
            expect(screen.getByTestId('rules-cost-coin').getAttribute('aria-label')).toBe('Proposal cost coin: ulp_3, ulp_3')
            open('cost')
            expect(screen.getByTestId('rules-cost-coin-option-ulp_3').textContent).toContain('Set now')
        })

        it('a picked coin is written to the rules', () => {
            const {last} = renderForm({coins: COINS, suggestedCoins: [{denom: 'ubze'}]})
            open('cost')
            fireEvent.click(screen.getByTestId('rules-cost-coin-option-ibc/atom'))
            expect(last()[1].costDenom).toBe('ibc/atom')
        })

        it('an amount typed on the default coin keeps that coin (the deposit defaults to the staking token)', () => {
            const {last} = renderForm({coins: COINS, depositDenom: HONEY})
            expect(screen.getByTestId('rules-deposit-coin').getAttribute('aria-label')).toBe('Proposal deposit coin: HONEY, Honey')
            fireEvent.change(screen.getByLabelText('Proposal deposit amount'), {target: {value: '100'}})
            expect(last()[1]).toMatchObject({depositAmount: '100', depositDenom: HONEY})
        })
    })

    // Picking a choice is covered by the dao e2e (a real browser): zag's select does not pick in jsdom.
    it('the Returned select is a Chakra select: a combobox that shows the value and opens on the three choices', async () => {
        renderForm({rules: {...SM, depositAmount: '10', refundPolicy: 'ONLY_PASSED'}})
        const trigger = screen.getByTestId('rules-refundPolicy-select')
        expect(trigger.tagName).not.toBe('SELECT')
        expect(trigger.getAttribute('role')).toBe('combobox')
        expect(trigger.textContent).toContain('Only if it passes')
        fireEvent.click(trigger)
        // the choices of the list it opens (the duration fields' unit pickers have options of their own)
        const options = within(await screen.findByRole('listbox')).getAllByRole('option')
        expect(options.map(o => o.textContent)).toEqual(['Always', 'Only if it passes', 'Never'])
    })

    it('an amount in a coin whose details have not loaded is refused under the field', () => {
        renderForm({rules: {...SM, costAmount: '1.5'}, decimalsOf: (d) => (d === 'ubze' ? 6 : null), coins: COINS, suggestedCoins: [{denom: 'ubze'}]})
        expect(screen.queryByTestId('rules-field-error')).toBeNull()
        cleanup()
        renderForm({rules: {...SM, costAmount: '1.5', costDenom: HONEY}, decimalsOf: (d) => (d === 'ubze' ? 6 : null), coins: COINS})
        expect(screen.getByTestId('rules-cost').textContent).toContain("This coin's details haven't loaded yet.")
    })

    it('warns about free proposals in one sentence with the real slot count', () => {
        renderForm()
        expect(screen.getByTestId('free-proposals').textContent).toBe('Proposals are free: anyone who can submit can fill all 10 proposal slots.')
    })

    it('with a deposit that always comes back, the warning says why proposals still cost nothing', () => {
        renderForm({rules: {...SM, depositAmount: '50000', refundPolicy: 'ALWAYS'}})
        expect(screen.getByTestId('free-proposals').textContent)
            .toBe('Proposals cost nothing here: the deposit always comes back, so anyone who can submit can fill all 10 proposal slots.')
    })

    it('no warning with a cost, or a deposit that can be kept', () => {
        renderForm({rules: {...SM, costAmount: '5'}})
        expect(screen.queryByTestId('free-proposals')).toBeNull()
        cleanup()
        renderForm({rules: {...SM, depositAmount: '50000', refundPolicy: 'ONLY_PASSED'}})
        expect(screen.queryByTestId('free-proposals')).toBeNull()
    })
})

describe('duration fields: a number and a unit', () => {
    it('the unit follows the value: hours for 1 hour, days for 7 days', () => {
        renderForm({rules: {...SM, votingDays: '1', votingUnit: 'hours', allowExpedite: true, expeditedDays: '1', expeditedUnit: 'hours'}})
        expect((screen.getByTestId('rules-votingDays-input') as HTMLInputElement).value).toBe('1')
        expect((screen.getByTestId('rules-votingDays-unit') as HTMLSelectElement).value).toBe('hours')
        expect((screen.getByTestId('rules-expeditedDays-unit') as HTMLSelectElement).value).toBe('hours')
        cleanup()
        renderForm()
        expect((screen.getByTestId('rules-votingDays-input') as HTMLInputElement).value).toBe('7')
        expect((screen.getByTestId('rules-votingDays-unit') as HTMLSelectElement).value).toBe('days')
        expect(within(screen.getByTestId('rules-votingDays-unit')).getAllByRole('option').map(o => o.textContent)).toEqual(['hours', 'days'])
    })

    it('picking a unit keeps the number and changes what it means', () => {
        const {last} = renderForm()
        fireEvent.change(screen.getByTestId('rules-votingDays-unit'), {target: {value: 'hours'}})
        expect(last()[1]).toMatchObject({votingDays: '7', votingUnit: 'hours'})
    })

    it('the same length in another unit is not an edit, and "was" uses the duration text', () => {
        renderForm({rules: {...SM, votingDays: '168', votingUnit: 'hours'}})
        expect(screen.queryByTestId('rules-edited')).toBeNull()
        cleanup()
        const current = {...SM, votingDays: '1', votingUnit: 'hours' as const}
        renderForm({
            presetId: 'simple-majority',
            presets: [{id: 'current', name: 'Current rules', line: 'Today', rules: current}],
            baselineId: 'current',
        })
        expect(screen.getByTestId('rules-votingDays').textContent).toContain('Edited · was 1 hour')
    })

    it('turning expedite on brings a longer expedited duration down to the voting one, unit included', () => {
        const {last} = renderForm({rules: {...SM, votingDays: '5', votingUnit: 'hours', expeditedDays: '1', expeditedUnit: 'days'}})
        fireEvent.click(screen.getByRole('switch', {name: 'Allow expedited proposals'}))
        expect(last()[1]).toMatchObject({allowExpedite: true, expeditedDays: '5', expeditedUnit: 'hours'})
    })
})
