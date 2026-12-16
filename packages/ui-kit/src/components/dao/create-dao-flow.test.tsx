// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {ChakraProvider, defaultSystem} from '@chakra-ui/react'
import BigNumber from 'bignumber.js'
import {toBech32} from '@interchainjs/encoding'
import {RECORDED_PARAMS} from '../../query/dao.fixtures'
import type {DaoStakeSource} from '../../utils/dao/create-sources'
import type {CreateDaoTx} from '../../hooks/useCreateDao'
import {initialDraft, presetRules} from '../../utils/dao/create'
import {CreateDaoFlow, type CreateDaoFlowProps, type SubDaoMode} from './create-dao-flow'

const addr = (n: number) => toBech32('bze', new Uint8Array(20).fill(n))
const CREATOR = addr(1)

// The wallet, assets and fee hooks are fed directly; the chain reads go through `services`.
const {txMock, chain, supply, wallet} = vi.hoisted(() => ({
    txMock: {current: undefined as unknown as CreateDaoTx},
    // the wallet's BZE (base units) and what the fee engine answers for it
    wallet: {ubze: '900000000000', honey: '0', method: 'native' as 'native' | 'insufficient', resolvedFee: {denom: 'ubze', amount: '50000000000'}},
    chain: {address: undefined as string | undefined},
    // HONEY's total supply in base units (6 decimals): 20,000,000 HONEY, a 1,000 HONEY Token community deposit
    supply: {honey: BigInt('20000000000000')},
}))

vi.mock('@interchain-kit/react', () => ({useChain: () => ({address: chain.address ?? CREATOR})}))
vi.mock('../../hooks/useAssets', () => ({
    useAssets: () => ({
        denomTicker: (d: string) => (d === 'ubze' ? 'BZE' : d.split('/').pop()!.toUpperCase()),
        denomDecimals: () => 6,
        getAsset: (d: string) => (d === 'factory/bze1x/honey' ? {denom: d, decimals: 6, supply: supply.honey} : undefined),
    }),
}))
vi.mock('../../hooks/useBalances', () => ({
    useBalance: (denom: string) => ({balance: {denom, amount: new BigNumber(denom === 'ubze' ? wallet.ubze : wallet.honey)}}),
    useBalances: () => ({getBalanceByDenom: (denom: string) => ({denom, amount: new BigNumber(denom === 'ubze' ? wallet.ubze : wallet.honey)})}),
}))
vi.mock('../../hooks/useTx', () => ({useBZETx: () => ({tx: (...a: Parameters<CreateDaoTx>) => txMock.current(...a)})}))
vi.mock('../../hooks/useFeeEstimate', () => ({
    useFeeEstimate: () => ({method: wallet.method, isLoading: false, resolvedFee: wallet.resolvedFee}),
}))
vi.mock('../../hooks/useGasFeeEstimate', () => ({useGasFeeEstimate: () => ({estimate: undefined})}))
vi.mock('../../hooks/useTxFeeDenom', () => ({useTxFeeDenom: () => ({denom: 'ubze'})}))
vi.mock('../fee-estimate', () => ({
    FeeEstimateRow: ({label, description}: {label: string; description: string}) => <span data-testid="fee-row">{`${label}: ${description}`}</span>,
}))

const HONEY = 'factory/bze1x/honey'
const SOURCES: DaoStakeSource[] = [
    {kind: 'sr', id: '1', stakingDenom: HONEY, lock: 14, staked: '5000000'},
    {kind: 'sr', id: '3', stakingDenom: 'ubze', lock: 21, staked: '9000000'},
]

const services = (over: Partial<NonNullable<CreateDaoFlowProps['services']>> = {}) => ({
    getParams: async () => RECORDED_PARAMS.params,
    getSources: async () => SOURCES,
    getDaoByAddress: async () => null,
    fetchTxEvents: vi.fn().mockRejectedValue(new Error('x')),
    getTxLanding: vi.fn().mockResolvedValue('notfound'),
    ...over,
})

const renderFlow = (props: Partial<CreateDaoFlowProps> = {}) =>
    render(
        <ChakraProvider value={defaultSystem}>
            <CreateDaoFlow onCreated={vi.fn()} services={services()} {...props}/>
        </ChakraProvider>,
    )

const next = (name = 'Continue') => fireEvent.click(screen.getByRole('button', {name: new RegExp(name)}))
const current = () => document.querySelector('[data-state="active"]')!.getAttribute('data-testid')

const {scrollTo, scrollIntoView} = Element.prototype
afterEach(() => {
    vi.unstubAllGlobals()
    Element.prototype.scrollTo = scrollTo
    Element.prototype.scrollIntoView = scrollIntoView
})

beforeEach(() => {
    cleanup()
    txMock.current = vi.fn(async () => true)
    chain.address = undefined
    supply.honey = BigInt('20000000000000')
    wallet.ubze = '900000000000'
    wallet.honey = '0'
    wallet.method = 'native'
    wallet.resolvedFee = {denom: 'ubze', amount: '50000000000'}
    // jsdom lacks what Chakra's Select (zag, the rules step's selects) touches
    Element.prototype.scrollTo = vi.fn()
    Element.prototype.scrollIntoView = vi.fn()
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})

describe('CreateDaoFlow with a locked type and staking token', () => {
    const preset = {type: 'DAO_TYPE_STAKE' as const, name: 'HONEY Holders', electorate: {sr_ids: ['1'], dr_denom: ''}}

    it('skips the Type step and lists only the rewards of that token', async () => {
        renderFlow({preset, locked: {type: true, stakingDenom: HONEY}})

        await screen.findByTestId('create-dao-flow')
        expect(current()).toBe('step-name')
        // the step the host fixed is neither drawn nor counted
        expect(screen.queryByTestId('step-type')).toBeNull()
        expect((screen.getByPlaceholderText('Hive Council') as HTMLInputElement).value).toBe('HONEY Holders')

        next()
        await screen.findByTestId('source-picker')
        expect(screen.getByTestId('source-sr-1')).toBeTruthy()
        expect(screen.queryByTestId('source-sr-3')).toBeNull() // the BZE reward is not offered
        expect(screen.getByTestId('source-sr-1').querySelector('input')!.checked).toBe(true)
    })

    it('the preset deposit is in the signed rules from the start (the token is known)', async () => {
        renderFlow({preset, locked: {type: true, stakingDenom: HONEY}})
        await screen.findByTestId('create-dao-flow')
        next(); await screen.findByTestId('source-picker')
        next(); next() // voters, admin: an external admin keeps it valid either way
        // admin: nobody decides is valid here (HONEY is staked), so the next step is rules
        await waitFor(() => expect(current()).toBe('step-rules'))
        expect(screen.getByTestId('preset-token-community').getAttribute('data-checked')).toBe('')
        next('Continue to review')
        expect((await screen.findByTestId('review-proposal deposit')).textContent).toContain('1,000 HONEY')
        // a stakers DAO settles an expedited vote early only after the params' minimum delay (1 day)
        expect(screen.getByTestId('review-rules').textContent).toContain('settles it early, at the earliest 1 day after submission.')
    })

    it('the rules step refuses an expedited duration shorter than the minimum expedite delay', async () => {
        renderFlow({preset, locked: {type: true, stakingDenom: HONEY}})
        await screen.findByTestId('create-dao-flow')
        next(); await screen.findByTestId('source-picker')
        next(); next()
        await waitFor(() => expect(current()).toBe('step-rules'))

        fireEvent.change(screen.getByTestId('rules-expeditedDays-input'), {target: {value: '12'}})
        fireEvent.change(screen.getByTestId('rules-expeditedDays-unit'), {target: {value: 'hours'}})
        expect(screen.getByTestId('step-error').textContent).toBe('Fix 1 field to continue.')
        expect(screen.getByTestId('rules-expeditedDays').textContent).toContain('At least 1 day: a stakers DAO settles an expedited vote early')
        next('Continue to review')
        expect(current()).toBe('step-rules')
    })

    it('a supply that loads after the deposit was filled fills it, and nothing reads as edited', async () => {
        supply.honey = BigInt(0) // not known yet
        const props = {onCreated: vi.fn(), services: services(), preset, locked: {type: true, stakingDenom: HONEY}}
        const view = render(<ChakraProvider value={defaultSystem}><CreateDaoFlow {...props}/></ChakraProvider>)
        await screen.findByTestId('create-dao-flow')
        next(); await screen.findByTestId('source-picker')
        next(); next()
        await waitFor(() => expect(current()).toBe('step-rules'))
        expect((screen.getByLabelText('Proposal deposit amount') as HTMLInputElement).value).toBe('')
        expect(screen.queryByTestId('rules-edited')).toBeNull()

        supply.honey = BigInt('20000000000000')
        view.rerender(<ChakraProvider value={defaultSystem}><CreateDaoFlow {...props}/></ChakraProvider>)
        await waitFor(() => expect((screen.getByLabelText('Proposal deposit amount') as HTMLInputElement).value).toBe('1000'))
        expect(screen.getByTestId('preset-token-community').getAttribute('data-checked')).toBe('')
        expect(screen.queryByTestId('rules-edited')).toBeNull()
        expect(screen.queryByTestId('preset-edited')).toBeNull()
    })

    it('the preset deposit follows the token\'s supply', async () => {
        supply.honey = BigInt('640000000000000') // 640,000,000 HONEY
        renderFlow({preset, locked: {type: true, stakingDenom: HONEY}})
        await screen.findByTestId('create-dao-flow')
        next(); await screen.findByTestId('source-picker')
        next(); next()
        await waitFor(() => expect(current()).toBe('step-rules'))
        expect(screen.getByTestId('preset-token-community').getAttribute('data-checked')).toBe('')
        expect(screen.queryByTestId('rules-edited')).toBeNull()
        next('Continue to review')
        expect((await screen.findByTestId('review-proposal deposit')).textContent).toContain('30,000 HONEY')
        // the done Rules step names the preset (the review row of a DAO shows the rules sentence)
        expect(screen.getByTestId('step-rules').textContent).toContain('Token community')
        expect(screen.getByTestId('step-rules').textContent).not.toContain('edited')
    })

    it('the rules step: a field error says how many fields to fix, an edit keeps the preset, the coins pin BZE then the staked token', async () => {
        renderFlow({preset, locked: {type: true, stakingDenom: HONEY}})
        await screen.findByTestId('create-dao-flow')
        next(); await screen.findByTestId('source-picker')
        next(); next()
        await waitFor(() => expect(current()).toBe('step-rules'))

        fireEvent.change(screen.getByTestId('rules-expediteQuorumPct-input'), {target: {value: '10'}})
        expect(screen.getByTestId('step-error').textContent).toBe('Fix 1 field to continue.')
        expect(screen.getByTestId('rules-expediteQuorumPct').textContent).toContain('At least the turnout for a normal vote (33.4%).')
        fireEvent.change(screen.getByTestId('rules-expediteQuorumPct-input'), {target: {value: '70'}})
        expect(screen.queryByTestId('step-error')).toBeNull()
        expect(screen.getByTestId('preset-token-community').getAttribute('data-checked')).toBe('')
        expect(screen.getByTestId('rules-edited').textContent).toContain('Edited from Token community · 1 field')

        fireEvent.click(screen.getByTestId('rules-cost-coin'))
        const coins = within(screen.getByTestId('rules-cost-coin-list')).getAllByRole('option')
        expect(coins.map(o => o.querySelector('strong')?.textContent)).toEqual(['BZE', 'HONEY'])
        expect(coins[1].textContent).toContain('Your voters stake it')
    })
})

const toReview = async (props: Partial<CreateDaoFlowProps> = {}) => {
    renderFlow({preset: {name: 'Hive Council', members: [CREATOR, addr(2)]}, ...props})
    await screen.findByTestId('create-dao-flow')
    fireEvent.click(screen.getByTestId('type-static'))
    next() // type
    next() // name
    next() // voters
    next() // admin
    next('Continue to review')
    await screen.findByTestId('review')
}

describe('the review', () => {
    it('says the wallet holds enough BZE for the fee in one line', async () => {
        await toReview()
        expect(screen.getByTestId('fee-balance').textContent).toBe('You hold enough BZE')
    })

    it('says how much BZE the wallet is short of', async () => {
        wallet.ubze = '14928347000'
        wallet.method = 'insufficient'
        await toReview()
        expect(screen.getByTestId('fee-balance').textContent).toBe('You hold 14,928.347 BZE: 35,071.653 BZE short.')
    })

    it('still says how much BZE is short when the summed check names no denom', async () => {
        // the fee token covers what the check sums, yet the engine says the fee can't be paid
        wallet.ubze = '14928347000'
        wallet.honey = '5000000'
        wallet.resolvedFee = {denom: 'factory/bze1x/honey', amount: '1000000'}
        wallet.method = 'insufficient'
        await toReview()
        expect(screen.getByTestId('fee-balance').textContent).toBe('You hold 14,928.347 BZE: 35,071.653 BZE short.')
    })

    it('says just not enough when nothing short can be counted', async () => {
        wallet.method = 'insufficient'
        await toReview()
        expect(screen.getByTestId('fee-balance').textContent).toBe('You hold 900,000 BZE: not enough.')
    })

    it('shows the proposal cost and deposit that will be signed and the free-proposals warning', async () => {
        await toReview()
        expect(screen.getByTestId('review-proposal cost').textContent).toContain('None')
        expect(screen.getByTestId('review-proposal deposit').textContent).toContain('None')
        expect(screen.getByText(/Proposals are free here/)).toBeTruthy()
    })

    it('edited Token community rules taken to a member list stay as they are, but never as Token community', async () => {
        const saved = {
            ...initialDraft({creator: CREATOR, preset: {type: 'DAO_TYPE_STAKE'}}),
            presetId: 'token-community' as const,
            rules: {...presetRules('token-community'), quorumPct: '40'},
        }
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR, addr(2)]}, draft: saved})
        await screen.findByTestId('create-dao-flow')
        fireEvent.click(screen.getByTestId('type-static'))
        next() // type
        next() // name
        next() // voters
        next() // admin
        expect(screen.queryByTestId('preset-token-community')).toBeNull()
        expect((screen.getAllByLabelText('Turnout')[0] as HTMLInputElement).value).toBe('40')
        next('Continue to review')
        await screen.findByTestId('review')
        // the done Rules step names the preset (the review row of a DAO shows the rules sentence)
        expect(screen.getByTestId('step-rules').textContent).not.toContain('Token community')
        expect(screen.getByTestId('step-rules').textContent).toContain('Custom rules')
        expect(screen.getByTestId('review-rules').textContent).toContain('at least 40% of all members')
    })
})

describe('creating', () => {
    it('clears the draft and does not call onCreated when the DAO exists but its id could not be read', async () => {
        const onCreated = vi.fn(), onDraftChange = vi.fn()
        txMock.current = async (_m, o) => { o?.onSuccess?.({txhash: 'ABC', height: 1, code: 0}); return true }
        await toReview({onCreated, onDraftChange})

        fireEvent.click(screen.getByRole('button', {name: /Create DAO/}))
        await screen.findByText('The DAO was created')
        expect(onDraftChange).toHaveBeenLastCalledWith(undefined)
        expect(onCreated).not.toHaveBeenCalled()
    })

    it('after a timeout the button stays off, the hash can be checked and a refused tx frees the retry', async () => {
        const tx = vi.fn<CreateDaoTx>(async (_m, o) => { o?.onBroadcast?.('HASH1'); o?.onFailure?.('took too long', {stage: 'timeout'}); return false })
        txMock.current = tx
        const getTxLanding = vi.fn().mockResolvedValue('failed')
        await toReview({services: services({getTxLanding})})

        fireEvent.click(screen.getByRole('button', {name: /Create DAO/}))
        await screen.findByText('Waiting for the chain')
        expect((screen.getByRole('button', {name: /Create DAO/}) as HTMLButtonElement).disabled).toBe(true)
        fireEvent.click(screen.getByRole('button', {name: /Create DAO/}))
        expect(tx).toHaveBeenCalledTimes(1)

        fireEvent.click(screen.getByTestId('check-tx'))
        await screen.findByText(/refused by the chain/)
        expect(getTxLanding).toHaveBeenCalledWith('HASH1')
    })

    it('hands a created DAO to onCreated', async () => {
        const onCreated = vi.fn()
        const events = [{type: 'bze.dao.EventDaoCreated', attributes: [{key: 'id', value: '"9"'}, {key: 'address', value: '"bze1d"'}]}]
        txMock.current = async (_m, o) => { o?.onSuccess?.({txhash: 'ABC', height: 1, code: 0, events}); return true }
        await toReview({onCreated})
        fireEvent.click(screen.getByRole('button', {name: /Create DAO/}))
        await waitFor(() => expect(onCreated).toHaveBeenCalledWith({id: '9', address: 'bze1d', txHash: 'ABC'}))
    })
})

describe('the SubDAO mode', () => {
    const PARENT = addr(7)
    const MEMBER = addr(3)
    const subDao = (over: Partial<SubDaoMode> = {}): SubDaoMode => ({
        parent: {name: 'Hive Council', address: PARENT},
        treasury: [{denom: 'ubze', amount: '250000000000'}],
        onAdd: vi.fn(),
        ...over,
    })
    const renderSub = (mode: SubDaoMode, props: Partial<CreateDaoFlowProps> = {}, svc = services()) =>
        render(
            <ChakraProvider value={defaultSystem}>
                <CreateDaoFlow subDao={mode} services={svc} {...(props as object)}/>
            </ChakraProvider>,
        )
    const fillName = (name = 'Bounty Board') => fireEvent.change(screen.getByPlaceholderText('Hive Council'), {target: {value: name}})
    /** Type (Stakers) → Name → Voters (None yet) → Rules → Review. */
    const stakersToReview = async () => {
        await screen.findByTestId('create-dao-flow')
        fireEvent.click(screen.getByTestId('type-stake'))
        next(); fillName(); next()
        expect(current()).toBe('step-voters')
        next()
        next('Continue to review')
        await screen.findByTestId('review')
    }

    it('needs no wallet: the parent DAO is the creator, with a fixed "Run by" line and five steps, no Admin step', async () => {
        chain.address = ''
        renderSub(subDao())
        await screen.findByTestId('create-dao-flow')
        expect(screen.queryByText('Connect your wallet')).toBeNull()
        expect(screen.getByTestId('subdao-run-by').textContent).toContain('Run by Hive Council')
        fireEvent.click(within(screen.getByTestId('subdao-run-by')).getByRole('button', {name: 'About Run by'}))
        expect(screen.getByTestId('subdao-run-by').textContent).toContain("Hive Council's proposals act for it, without its own vote.")
        expect(document.querySelector('[data-state="active"]')!.textContent).toContain('Step 1 of 5 · Type')
        expect(screen.queryByTestId('step-admin')).toBeNull()
    })

    it('a Stakers SubDAO starts with "None yet": no rewards are read, no deposit, and the message comes back unsigned', async () => {
        const getSources = vi.fn(async () => SOURCES)
        const mode = subDao()
        renderSub(mode, {}, services({getSources}))
        await screen.findByTestId('create-dao-flow')
        fireEvent.click(screen.getByTestId('type-stake'))
        next(); fillName(); next()
        expect(screen.getByTestId('voters-later').textContent).toContain('None yet, Hive Council runs it')
        expect(screen.getByTestId('voters-later').textContent).toContain('Default')
        expect(screen.getByTestId('voters-later').getAttribute('aria-checked')).toBe('true')
        expect(screen.queryByTestId('source-picker')).toBeNull()
        next()
        next('Continue to review')
        await screen.findByTestId('review')
        expect(getSources).not.toHaveBeenCalled()
        expect(screen.getByTestId('review-voters').textContent).toBe('None yet, Hive Council runs it')
        expect(screen.getByTestId('review-run by').textContent).toBe('Hive Council')
        expect(screen.getByTestId('review-rules').textContent).toContain('Token community')
        expect(screen.getByTestId('review-proposal deposit').textContent).toContain('None')
        expect(screen.getByTestId('fee-amount').textContent).toBe("Paid from Hive Council's treasury: 50,000 BZE, burned")
        expect(screen.getByTestId('fee-balance').textContent).toBe('Treasury holds enough BZE')
        expect(txMock.current).not.toHaveBeenCalled()

        fireEvent.click(screen.getByRole('button', {name: /Add to proposal/}))
        const added = (mode.onAdd as ReturnType<typeof vi.fn>).mock.calls[0][0]
        expect(added.msg.typeUrl).toBe('/bze.dao.MsgCreateDao')
        expect(added.args).toMatchObject({creator: PARENT, admin: PARENT, type: 'DAO_TYPE_STAKE', name: 'Bounty Board', members: [], electorate: {sr_ids: [], dr_denom: ''}})
        expect(added.args.config.proposal_deposit).toBeNull()
        expect(added.draft.votersLater).toBe(true)
        expect(txMock.current).not.toHaveBeenCalled()
    })

    it('drops the deposit the rewards gave once the voters go back to "None yet"', async () => {
        const mode = subDao()
        renderSub(mode)
        await screen.findByTestId('create-dao-flow')
        fireEvent.click(screen.getByTestId('type-stake'))
        next(); fillName(); next()
        fireEvent.click(screen.getByTestId('voters-now'))
        await screen.findByTestId('source-picker')
        fireEvent.click(screen.getByTestId('source-sr-1').querySelector('input')!)
        next()
        await waitFor(() => expect(current()).toBe('step-rules'))
        next('Continue to review')
        expect((await screen.findByTestId('review-proposal deposit')).textContent).toContain('1,000 HONEY')

        fireEvent.click(screen.getByRole('button', {name: 'Edit Voters'}))
        fireEvent.click(screen.getByTestId('voters-later'))
        next()
        next('Continue to review')
        expect((await screen.findByTestId('review-proposal deposit')).textContent).toContain('None')
        fireEvent.click(screen.getByRole('button', {name: /Add to proposal/}))
        expect((mode.onAdd as ReturnType<typeof vi.fn>).mock.calls[0][0].args.electorate).toEqual({sr_ids: [], dr_denom: ''})
    })

    it('"Pick staking rewards now" needs at least one reward', async () => {
        renderSub(subDao())
        await screen.findByTestId('create-dao-flow')
        fireEvent.click(screen.getByTestId('type-stake'))
        next(); fillName(); next()
        fireEvent.click(screen.getByTestId('voters-now'))
        await screen.findByTestId('source-picker')
        expect(screen.getByTestId('step-error').textContent).toBe('Pick at least one staking reward, or choose "None yet".')
    })

    it('a member list starts empty (the parent is not a member) and needs at least one member', async () => {
        renderSub(subDao())
        await screen.findByTestId('create-dao-flow')
        fireEvent.click(screen.getByTestId('type-static'))
        next(); fillName(); next()
        expect(current()).toBe('step-voters')
        expect(screen.getByTestId('step-voters').textContent).toContain('Step 3 of 5 · Members')
        expect((screen.getByRole('textbox', {name: 'Members'}) as HTMLTextAreaElement).value).toBe('')
        expect(screen.queryByTestId('voters-later')).toBeNull()
        // nothing typed yet: no error text, but Continue waits
        expect(screen.queryByTestId('step-error')).toBeNull()
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(true)
        expect(screen.getByRole('button', {name: 'About Members'})).toBeTruthy()
        fireEvent.change(screen.getByRole('textbox', {name: 'Members'}), {target: {value: MEMBER}})
        expect(screen.queryByTestId('step-error')).toBeNull()
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(false)
        fireEvent.change(screen.getByRole('textbox', {name: 'Members'}), {target: {value: ''}})
        expect(screen.getByTestId('step-error').textContent).toBe('Add at least one member.')
    })

    it('warns when the treasury is short but still adds, counting the rest of the proposal', async () => {
        const mode = subDao({treasury: [{denom: 'ubze', amount: '250000000000'}], otherSpend: [{denom: 'ubze', amount: '210000000000'}]})
        renderSub(mode)
        await stakersToReview()
        expect(screen.getByTestId('treasury-short').textContent).toBe('Not enough today: with the fee this proposal spends 260,000 BZE, the treasury holds 250,000 BZE. If it is still short when it passes, the actions fail and anyone can retry until the deadline.')
        expect(screen.getByTestId('fee-balance').textContent).toBe('Treasury holds 250,000 BZE: 10,000 BZE short.')
        fireEvent.click(screen.getByRole('button', {name: /Add to proposal/}))
        expect(mode.onAdd).toHaveBeenCalledTimes(1)
    })

    it('does not show the Factory free-proposals warning in SubDAO mode', async () => {
        renderSub(subDao())
        await stakersToReview()
        expect(screen.queryByText(/Proposals are free here/)).toBeNull()
        expect(screen.queryByText('Free proposals')).toBeNull()
    })

    it('blocks adding when the actions run at once and the treasury is short', async () => {
        const mode = subDao({treasury: [{denom: 'ubze', amount: '30000000000'}], runsNow: true, addLabel: 'Add to the list'})
        renderSub(mode)
        await stakersToReview()
        expect(screen.getByTestId('fee-amount').textContent).toBe("Paid from Hive Council's treasury now: 50,000 BZE, burned")
        expect(screen.getByTestId('treasury-short').textContent).toBe('The treasury holds 30,000 BZE; the fee is 50,000 BZE. Add funds first: this runs now, all or nothing.')
        expect((screen.getByRole('button', {name: /Add to the list/}) as HTMLButtonElement).disabled).toBe(true)
    })

    it('says so when the treasury could not be read', async () => {
        renderSub(subDao({treasury: null}))
        await stakersToReview()
        expect(screen.getByTestId('fee-balance').textContent).toBe('The treasury could not be read right now.')
    })

    it('reopens a draft on Review (Edit)', async () => {
        const first = subDao()
        renderSub(first)
        await stakersToReview()
        fireEvent.click(screen.getByRole('button', {name: /Add to proposal/}))
        const {draft} = (first.onAdd as ReturnType<typeof vi.fn>).mock.calls[0][0]
        cleanup()

        renderSub(subDao({startAt: 'review'}), {draft})
        await screen.findByTestId('review')
        expect(current()).toBe('step-review')
        expect(screen.getByTestId('review-name').textContent).toBe('Bounty Board')
    })
})

describe('the wizard steps (Factory flow)', () => {
    const stakePreset = {type: 'DAO_TYPE_STAKE' as const, name: 'HONEY Holders', electorate: {sr_ids: ['1'], dr_denom: HONEY}}
    const stakeLocked = {type: true, stakingDenom: HONEY}
    const heading = () => document.querySelector('[data-state="active"]')!.textContent ?? ''

    it('numbers one list after the host steps, and names the Voters step as the host says', async () => {
        renderFlow({preset: stakePreset, locked: stakeLocked, stepsBefore: 2, stepNames: {voters: 'Rewards'}})
        await screen.findByTestId('create-dao-flow')
        expect(heading()).toContain('Step 3 of 7 · Name')
        next()
        await screen.findByTestId('source-picker')
        expect(current()).toBe('step-voters')
        expect(heading()).toContain('Step 4 of 7 · Rewards')
    })

    it('summarises the rewards in words, not in a count', async () => {
        renderFlow({preset: {...stakePreset, electorate: {sr_ids: ['1'], dr_denom: HONEY}}, locked: stakeLocked, stepNames: {voters: 'Rewards'},
            // the compounded reward the preset picks has to exist, or the Rewards step stays invalid
            services: services({getSources: async () => [...SOURCES, {kind: 'dr', id: HONEY, stakingDenom: HONEY, lock: 14, staked: '1000000'}]})})
        await screen.findByTestId('create-dao-flow')
        next(); await screen.findByTestId('source-picker')
        next()
        await waitFor(() => expect(current()).toBe('step-admin'))
        expect(screen.getByTestId('step-voters').textContent).toContain('Compounded reward + 1 simple reward')
    })

    it('counts the name and the description, and has no "DAO number" notice', async () => {
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, locked: {type: true}})
        await screen.findByTestId('create-dao-flow')
        expect(screen.getByTestId('name-count').textContent).toBe('12 / 64 characters')
        expect(screen.getByTestId('description-count').textContent).toBe('0 / 2,000 characters')
        expect(screen.getByTestId('step-name').textContent).toContain('Both can change later by proposal.')
        expect(screen.getByTestId('step-name').textContent).not.toContain('DAO number')
    })

    it('Import CSV is a button that opens the file picker and appends the file to the members', async () => {
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, locked: {type: true}})
        await screen.findByTestId('create-dao-flow')
        next()
        const click = vi.spyOn(HTMLInputElement.prototype, 'click')
        fireEvent.click(screen.getByRole('button', {name: 'Import CSV'}))
        expect(click).toHaveBeenCalled()
        click.mockRestore()
        fireEvent.change(screen.getByTestId('import-csv-file'), {target: {files: [{text: async () => addr(7)}]}})
        await waitFor(() => expect((screen.getByRole('textbox', {name: 'Members'}) as HTMLTextAreaElement).value).toContain(addr(7)))
    })

    it('Import CSV reads a normal CSV: header and names column ignored, invalid lines left out with a warning, Continue open', async () => {
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, locked: {type: true}})
        await screen.findByTestId('create-dao-flow')
        next()
        const file = `address,name\n${addr(7)},Alice\nBob without address,Bob\n${addr(8)},Carol,${addr(9)}\n${CREATOR},Me`
        fireEvent.change(screen.getByTestId('import-csv-file'), {target: {files: [{text: async () => file}]}})
        const box = () => (screen.getByRole('textbox', {name: 'Members'}) as HTMLTextAreaElement).value
        await waitFor(() => expect(box()).toBe([CREATOR, addr(7), addr(8)].join('\n')))
        expect(screen.getByTestId('import-csv-warning').textContent).toBe(
            'Some entries were invalid and left out: line 3. 1 address already in the list was skipped. 1 further address on the same line was not read: only the first column is imported.')
        expect(screen.queryAllByTestId('member-error')).toHaveLength(0)
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(false)
    })

    it('Import CSV says the format in a tip and offers an example file of placeholders', async () => {
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, locked: {type: true}})
        await screen.findByTestId('create-dao-flow')
        next()
        fireEvent.click(screen.getByRole('button', {name: 'About the CSV format'}))
        expect(screen.getByTestId('import-csv-tip-text').textContent).toContain('first column')
        const example = screen.getByTestId('import-csv-example')
        expect(example.getAttribute('download')).toBe('members-example.csv')
        const csv = decodeURIComponent(example.getAttribute('href')!.split(',').slice(1).join(','))
        expect(csv).toContain('address_1')
        expect(csv).not.toContain('bze1')
    })

    it('the members box numbers errors by real line, several addresses on one line allowed', async () => {
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, locked: {type: true}})
        await screen.findByTestId('create-dao-flow')
        next()
        fireEvent.change(screen.getByRole('textbox', {name: 'Members'}), {target: {value: `${CREATOR}, ${addr(7)}\nnope`}})
        expect(screen.getAllByTestId('member-error').map(e => e.textContent)).toEqual(['Line 2: nope: Not a BZE address'])
        expect(screen.getByTestId('member-count').textContent).toContain('2 valid · 1 to fix')
    })

    it('a member error shortens a valid address and shows any other typed text whole', async () => {
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, locked: {type: true}})
        await screen.findByTestId('create-dao-flow')
        next()
        fireEvent.change(screen.getByRole('textbox', {name: 'Members'}), {target: {value: `${CREATOR}
not-an-address-at-all
${addr(7)}
${addr(7)}`}})
        expect(screen.getAllByTestId('member-error').map(e => e.textContent)).toEqual([
            'Line 2: not-an-address-at-all: Not a BZE address',
            "Line 4: bze1qu…ht3jk: Already in the list (line 3)",
        ])
    })

    it('the Admin step searches DAOs by name, and shows only the name once one is picked', async () => {
        const search = {
            search: vi.fn(async () => ({state: 'ok' as const, items: [{id: '4', name: 'Hive Council', address: addr(9), governed: 'Governed by stakers'}]})),
            byAddress: vi.fn(async (a: string) => (a === addr(9) ? {id: '4', name: 'Hive Council', address: addr(9), governed: 'Governed by stakers'} : null)),
        }
        renderFlow({preset: {name: 'Mine', members: [CREATOR]}, locked: {type: true}, daoSearch: search, services: services({getDaoByAddress: async () => ({id: '4', name: 'Hive Council', address: addr(9), type: 'DAO_TYPE_STAKE'} as never)})})
        await screen.findByTestId('create-dao-flow')
        next(); next()
        await waitFor(() => expect(current()).toBe('step-admin'))
        fireEvent.click(screen.getByTestId('admin-other'))
        fireEvent.change(screen.getByTestId('admin-field'), {target: {value: 'Hive'}})
        fireEvent.click(await screen.findByTestId('admin-result-4'))
        expect(await screen.findByTestId('admin-picked-name')).toHaveProperty('textContent', 'Hive Council')
        expect(search.search).toHaveBeenCalledWith('Hive')
        expect(screen.getByTestId('admin-dao-line').textContent).toContain('Hive Council is a DAO')
        expect(screen.getByTestId('step-admin').textContent).not.toContain('DAO #')
        // pasting an address still works: clearing and pasting keeps the address
        fireEvent.click(screen.getByTestId('admin-clear'))
        fireEvent.change(screen.getByTestId('admin-field'), {target: {value: addr(5)}})
        next()
        await waitFor(() => expect(current()).toBe('step-rules'))
    })

    it('folds the finished steps into one row on a phone, until Show', async () => {
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, locked: {type: true}, foldDone: true})
        await screen.findByTestId('create-dao-flow')
        expect(screen.queryByTestId('steps-folded')).toBeNull()
        next(); next()
        await waitFor(() => expect(current()).toBe('step-admin'))
        const folded = screen.getByTestId('steps-folded')
        expect(folded.textContent).toContain('2 steps done · 1 member')
        // the finished steps stand behind that row: hidden on a phone, until Show
        for (const id of ['step-name', 'step-voters']) expect(screen.getByTestId(id).getAttribute('data-folded')).toBe('true')
        expect(screen.getByTestId('step-admin').getAttribute('data-folded')).toBeNull()
        fireEvent.click(screen.getByRole('button', {name: 'Show'}))
        expect(screen.queryByTestId('steps-folded')).toBeNull()
        expect(screen.getByTestId('step-name').getAttribute('data-folded')).toBeNull()
    })

    it('reports the answers and what the wallet pays to the host panel', async () => {
        const onPanel = vi.fn()
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, locked: {type: true}, onPanel})
        await screen.findByTestId('create-dao-flow')
        next()
        await waitFor(() => expect(onPanel).toHaveBeenLastCalledWith(expect.objectContaining({rows: [{label: 'Name', value: 'Hive Council'}]})))
        const last = onPanel.mock.calls[onPanel.mock.calls.length - 1][0]
        expect(last.pay).toEqual(expect.objectContaining({enough: true, feeCoin: {denom: 'ubze', amount: '50000000000'}}))
    })

    it('counts the bytes the chain counts, called characters, and says why multibyte text is too long', async () => {
        renderFlow({preset: {name: 'é'.repeat(40), members: [CREATOR]}, locked: {type: true}})
        await screen.findByTestId('create-dao-flow')
        // 40 characters, 80 bytes: over the chain's 64 bytes
        expect(screen.getByTestId('name-count').textContent).toBe('80 / 64 characters. Too long: accents and emoji count as 2–4 characters.')
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(true)
        // the step's error waits until the field was left
        expect(screen.queryByTestId('step-error')).toBeNull()
        fireEvent.blur(screen.getByPlaceholderText('Hive Council'))
        expect(screen.getByTestId('step-error').textContent).toBeTruthy()
    })

    it('says what the Type step needs in a line each, and that it cannot change', async () => {
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}})
        await screen.findByTestId('create-dao-flow')
        const type = screen.getByTestId('step-type').textContent!
        expect(type).toContain('A fixed list of addresses, one vote each. For a team or a council.')
        expect(type).toContain('Everyone who stakes in the rewards you pick. Voting power = stake.')
        expect(type).toContain("This can't change later.")
        expect(type).not.toContain('Members are added and removed')
    })

    it('preselects nothing: Continue waits for a pick, Stakers first, then the member list', async () => {
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}})
        await screen.findByTestId('create-dao-flow')
        const cards = within(screen.getByRole('radiogroup', {name: 'Who votes'})).getAllByRole('radio')
        expect(cards.map(c => c.textContent)).toEqual([
            'StakersEveryone who stakes in the rewards you pick. Voting power = stake.',
            'A member listA fixed list of addresses, one vote each. For a team or a council.',
        ])
        expect(cards.map(c => c.getAttribute('aria-checked'))).toEqual(['false', 'false'])
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(true)

        fireEvent.click(screen.getByTestId('type-static'))
        expect(screen.getByTestId('type-static').getAttribute('aria-checked')).toBe('true')
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(false)
    })

    it('a draft saved before any type was picked comes back with none picked, and one with a pick keeps it', async () => {
        const base = initialDraft({creator: CREATOR, preset: {members: [CREATOR]}})
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, draft: {...base, typeChosen: false}})
        await screen.findByTestId('create-dao-flow')
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(true)
        cleanup()

        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, draft: {...base, typeChosen: true}})
        await screen.findByTestId('create-dao-flow')
        expect(screen.getByTestId('type-static').getAttribute('aria-checked')).toBe('true')
    })

    it('a Stakers draft with no type picked: picking Stakers counts as the answer and the rewards are read once', async () => {
        const getSources = vi.fn(async () => SOURCES)
        const base = initialDraft({creator: CREATOR, preset: {type: 'DAO_TYPE_STAKE'}})
        renderFlow({preset: {name: 'Hive Council'}, draft: {...base, typeChosen: false}, services: services({getSources})})
        await screen.findByTestId('create-dao-flow')
        expect(screen.getByTestId('type-stake').getAttribute('aria-checked')).toBe('false')
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(true)

        fireEvent.click(screen.getByTestId('type-stake'))
        expect(screen.getByTestId('type-stake').getAttribute('aria-checked')).toBe('true')
        next(); next()
        await screen.findByTestId('source-picker')
        expect(getSources).toHaveBeenCalledTimes(1)
    })

    it('names the people step Members for a member list and Voters for Stakers', async () => {
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, locked: {type: true}})
        await screen.findByTestId('create-dao-flow')
        next()
        expect(heading()).toContain('Members')
        cleanup()
        renderFlow({preset: stakePreset, locked: stakeLocked})
        await screen.findByTestId('create-dao-flow')
        next()
        await screen.findByTestId('source-picker')
        expect(heading()).toContain('Voters')
    })

    it('puts the members rule in a tip, not in a notice', async () => {
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, locked: {type: true}})
        await screen.findByTestId('create-dao-flow')
        next()
        expect(screen.getByTestId('step-voters').textContent).not.toContain('Every member gets one vote')
        fireEvent.click(screen.getByRole('button', {name: 'About Members'}))
        expect((await screen.findAllByText(/Every member gets one vote/)).length).toBeGreaterThan(0)
    })

    it('warns about admins in one line with a tip, and closes the flow on a one-line Permanent note', async () => {
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, locked: {type: true}})
        await screen.findByTestId('create-dao-flow')
        next(); next()
        await waitFor(() => expect(current()).toBe('step-admin'))
        expect(screen.queryByTestId('admin-warning')).toBeNull()
        fireEvent.click(screen.getByTestId('admin-me'))
        expect(screen.getByTestId('admin-warning').textContent).toContain('An admin can run anything as the DAO, including spending the treasury.')
        expect(screen.getByTestId('admin-warning').textContent).not.toContain('superuser')
        expect(screen.getByTestId('step-admin').textContent).not.toContain(CREATOR.slice(0, 8))
        next(); await waitFor(() => expect(current()).toBe('step-rules'))
        next('Continue to review')
        await screen.findByTestId('review')
        expect(screen.getByTestId('step-review').textContent).toContain("Permanent: the DAO, its address and its type can't be deleted. The rest can change by proposal.")
    })

    it('reads the rules as the preset name, and "edited" once a field differs (the panel and the done row)', async () => {
        const onPanel = vi.fn()
        renderFlow({preset: {name: 'Hive Council', members: [CREATOR]}, locked: {type: true}, onPanel})
        await screen.findByTestId('create-dao-flow')
        next(); next(); await waitFor(() => expect(current()).toBe('step-admin'))
        next(); await waitFor(() => expect(current()).toBe('step-rules'))
        next('Continue to review')
        await screen.findByTestId('review')
        const rows = () => onPanel.mock.calls[onPanel.mock.calls.length - 1][0].rows as {label: string; value: string}[]
        await waitFor(() => expect(rows().find(r => r.label === 'Rules')?.value).toBe('Simple majority'))
        expect(screen.getByTestId('step-rules').textContent).toContain('Simple majority')
        expect(screen.getByTestId('step-rules').textContent).not.toContain('A proposal passes')
    })
})

describe('errors wait for an edit (F15)', () => {
    it('the name step shows no error before anything is typed, then after an edit or a blur', async () => {
        renderFlow({preset: {members: [CREATOR]}, locked: {type: true}})
        await screen.findByTestId('create-dao-flow')
        expect(current()).toBe('step-name')
        expect(screen.queryByTestId('step-error')).toBeNull()
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(true)

        fireEvent.blur(screen.getByPlaceholderText('Hive Council'))
        expect(screen.getByTestId('step-error').textContent).toBe('Enter a name.')
        fireEvent.change(screen.getByPlaceholderText('Hive Council'), {target: {value: 'Hive'}})
        expect(screen.queryByTestId('step-error')).toBeNull()
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(false)
    })

    it('"Another address or DAO" shows no error until the address is edited', async () => {
        renderFlow({preset: {name: 'Mine', members: [CREATOR]}, locked: {type: true}})
        await screen.findByTestId('create-dao-flow')
        next(); next()
        await waitFor(() => expect(current()).toBe('step-admin'))
        fireEvent.click(screen.getByTestId('admin-other'))
        expect(screen.queryByTestId('step-error')).toBeNull()
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(true)
        fireEvent.change(screen.getByRole('textbox', {name: 'Admin address'}), {target: {value: 'bze1abc'}})
        expect(screen.getByTestId('step-error').textContent).toBe('Enter a valid BZE address.')
    })

    it('a DAO name typed but not picked gets a neutral hint, not the address error', async () => {
        const search = {
            search: vi.fn(async () => ({state: 'ok' as const, items: [{id: '4', name: 'Hive Council', address: addr(9), governed: 'Governed by stakers'}]})),
            byAddress: vi.fn(async () => null),
        }
        renderFlow({preset: {name: 'Mine', members: [CREATOR]}, locked: {type: true}, daoSearch: search})
        await screen.findByTestId('create-dao-flow')
        next(); next()
        await waitFor(() => expect(current()).toBe('step-admin'))
        fireEvent.click(screen.getByTestId('admin-other'))
        expect(screen.queryByTestId('admin-pick-hint')).toBeNull()
        fireEvent.change(screen.getByTestId('admin-field'), {target: {value: 'Hive'}})
        fireEvent.blur(screen.getByTestId('admin-field'))
        expect(screen.getByTestId('admin-pick-hint').textContent).toBe('Pick a DAO from the list, or paste an address.')
        expect(screen.queryByTestId('step-error')).toBeNull()
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(true)
        // a pasted address that is not one is an error again
        fireEvent.change(screen.getByTestId('admin-field'), {target: {value: 'bze1qqqqqqqqqqqq'}})
        expect(screen.queryByTestId('admin-pick-hint')).toBeNull()
        expect(screen.getByTestId('step-error').textContent).toBe('Enter a valid BZE address.')
    })
})

describe('the Admin step', () => {
    it('refuses your own address as "Another address or DAO" (F13)', async () => {
        renderFlow({preset: {name: 'Mine', members: [CREATOR]}, locked: {type: true}})
        await screen.findByTestId('create-dao-flow')
        next(); next()
        await waitFor(() => expect(current()).toBe('step-admin'))
        fireEvent.click(screen.getByTestId('admin-other'))
        fireEvent.change(screen.getByRole('textbox', {name: 'Admin address'}), {target: {value: CREATOR}})
        expect(screen.getByTestId('step-error').textContent).toBe("That's you: pick Me instead.")
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(true)
    })

    // a reward with nothing staked: a DAO governed by nobody could not vote
    const EMPTY_SOURCES: DaoStakeSource[] = [{kind: 'sr', id: '1', stakingDenom: HONEY, lock: 14, staked: '0'}]
    const stakePreset = {type: 'DAO_TYPE_STAKE' as const, name: 'HONEY Holders', electorate: {sr_ids: ['1'], dr_denom: ''}}
    const toAdmin = async (props: Partial<CreateDaoFlowProps> = {}) => {
        renderFlow({preset: stakePreset, locked: {type: true, stakingDenom: HONEY}, services: services({getSources: async () => EMPTY_SOURCES}), ...props})
        await screen.findByTestId('create-dao-flow')
        next(); await screen.findByTestId('source-picker')
        next()
        await waitFor(() => expect(current()).toBe('step-admin'))
    }

    it('a disabled "Nobody" says why once, inside the card, and nothing is picked until you pick (F19)', async () => {
        await toAdmin()
        const nobody = screen.getByTestId('admin-voters') as HTMLButtonElement
        expect(nobody.disabled).toBe(true)
        expect(nobody.textContent).toContain('With nobody as admin the voters must be able to vote from day one')
        expect(screen.getByTestId('step-admin').textContent!.split('With nobody as admin').length).toBe(2)
        expect(screen.queryByTestId('step-error')).toBeNull()
        for (const id of ['admin-voters', 'admin-me', 'admin-other']) expect(screen.getByTestId(id).getAttribute('aria-checked')).toBe('false')
        expect(screen.queryByTestId('admin-warning')).toBeNull()
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(true)

        fireEvent.click(screen.getByTestId('admin-me'))
        expect(screen.getByTestId('admin-me').getAttribute('aria-checked')).toBe('true')
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(false)
    })

    it('a saved draft without an admin choice comes back with nothing picked when "Nobody" is disabled', async () => {
        const saved: Partial<ReturnType<typeof initialDraft>> = {...initialDraft({creator: CREATOR, preset: stakePreset}), typeChosen: true}
        delete saved.adminChoice
        await toAdmin({draft: saved as ReturnType<typeof initialDraft>})
        for (const id of ['admin-voters', 'admin-me', 'admin-other']) expect(screen.getByTestId(id).getAttribute('aria-checked')).toBe('false')
        expect((screen.getByRole('button', {name: 'Continue'}) as HTMLButtonElement).disabled).toBe(true)
    })
})

describe('the review fee (F17)', () => {
    it('writes the creation fee once: the fee row has the amount and where it goes', async () => {
        await toReview()
        expect(screen.getByTestId('fee-row').textContent).toBe('Creation fee: A one-time payment to create the DAO. It is burned.')
        expect(screen.queryByTestId('fee-amount')).toBeNull()
    })

    it('still says when there is no creation fee', async () => {
        const free = {...RECORDED_PARAMS.params, dao_creation_fee: {denom: 'ubze', amount: '0'}}
        await toReview({services: services({getParams: async () => free})})
        expect(screen.queryByTestId('fee-row')).toBeNull()
        expect(screen.getByTestId('fee-amount').textContent).toBe('No creation fee')
    })
})
