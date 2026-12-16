import {describe, expect, it} from 'vitest'
import type {Asset} from '../types/asset'
import {TOKEN_LOGO_PLACEHOLDER} from '../constants/placeholders'
import {buildCoinOptions, byCoinBalance, byCoinName, coinOptionFromAsset, orderCoins, searchCoins, unknownCoinOption, type CoinOption} from './coin-options'

const asset = (denom: string, ticker: string, name: string, over: Partial<Asset> = {}): Asset => ({
    type: denom.startsWith('factory/') ? 'Factory' : denom.startsWith('ibc/') ? 'IBC' : denom.startsWith('ulp_') ? 'LP' : 'Native',
    denom, decimals: 6, name, ticker, logo: `${ticker}.svg`, stable: false, verified: false, supply: BigInt(1000), ...over,
})

const BZE = asset('ubze', 'BZE', 'BeeZee', {verified: true})
const CTR = asset('factory/bze1x/ctr', 'CTR', 'CoinTrunk')
const HONEY = asset('factory/bze1x/honey', 'HONEY', 'Honey', {logo: TOKEN_LOGO_PLACEHOLDER})
const ATOM = asset('ibc/ATOM', 'ATOM', 'Cosmos Hub')
const LP = asset('ulp_1', 'BZE/HONEY', 'BZE/HONEY LP')
const EMPTY = asset('factory/bze1x/none', 'NONE', 'Nobody holds it', {supply: BigInt(0)})
const HALTED = asset('factory/bze1x/stop', 'STOP', 'Stopped', {halted: true})
const ALL = [HONEY, LP, ATOM, BZE, EMPTY, CTR, HALTED]

const denoms = (list: CoinOption[]) => list.map(o => o.denom)

describe('buildCoinOptions', () => {
    it('offers every coin with a supply except LP shares, in the order given', () => {
        expect(denoms(buildCoinOptions(ALL))).toEqual([HONEY.denom, ATOM.denom, BZE.denom, CTR.denom, HALTED.denom])
    })

    it('can include LP shares, empty coins, and leave out halted or named coins', () => {
        expect(denoms(buildCoinOptions(ALL, {includeLP: true}))).toContain(LP.denom)
        expect(denoms(buildCoinOptions(ALL, {includeEmpty: true}))).toContain(EMPTY.denom)
        expect(denoms(buildCoinOptions(ALL, {excludeHalted: true}))).not.toContain(HALTED.denom)
        expect(denoms(buildCoinOptions(ALL, {excludeDenoms: [ATOM.denom]}))).not.toContain(ATOM.denom)
    })

    it('shows the balance of a given map, and can keep only the coins it holds', () => {
        const options = buildCoinOptions(ALL, {balances: {ubze: '250000000000', [CTR.denom]: '12000000'}})
        expect(options.find(o => o.denom === 'ubze')?.balance).toBe('250,000')
        expect(options.find(o => o.denom === ATOM.denom)?.balance).toBe('0')
        expect(denoms(buildCoinOptions(ALL, {balances: {ubze: '1', [LP.denom]: '5'}, heldOnly: true, includeLP: true}))).toEqual([LP.denom, BZE.denom])
    })

    it('carries the type pill, extra badges, and no logo for a placeholder one', () => {
        const [honey] = buildCoinOptions([HONEY], {badges: () => ['Yours']})
        expect(honey).toMatchObject({type: 'Factory', badges: ['Yours'], logo: undefined})
        expect(coinOptionFromAsset(BZE).logo).toBe('BZE.svg')
        expect(unknownCoinOption('ulp_9')).toMatchObject({type: 'LP', ticker: 'ulp_9'})
    })
})

describe('orderCoins', () => {
    const options = buildCoinOptions(ALL)

    it('pins in the order asked, then every other coin A–Z by name', () => {
        const {pinned, rest} = orderCoins({options, pinned: [{denom: 'ubze', note: 'The chain coin'}, {denom: CTR.denom, note: 'Your voters stake it'}]})
        expect(pinned.map(o => [o.ticker, o.note])).toEqual([['BZE', 'The chain coin'], ['CTR', 'Your voters stake it']])
        expect(rest.map(o => o.name)).toEqual(['Cosmos Hub', 'Honey', 'Stopped'])
    })

    it('never lists a coin twice', () => {
        const {pinned, rest} = orderCoins({options, pinned: [{denom: 'ubze'}, {denom: 'ubze'}, {denom: CTR.denom}], current: CTR.denom})
        const all = denoms([...pinned, ...rest])
        expect(all).toEqual([...new Set(all)])
        expect(denoms(pinned)).toEqual(['ubze', CTR.denom])
    })

    it('moves the coin set now up as "Set now" when it is not pinned', () => {
        const {pinned, rest} = orderCoins({options, pinned: [{denom: 'ubze'}], current: HONEY.denom})
        expect(pinned.map(o => [o.ticker, o.note])).toEqual([['BZE', undefined], ['HONEY', 'Set now']])
        expect(denoms(rest)).not.toContain(HONEY.denom)
    })

    it('always lists the coin set now, even an LP share or a coin nobody knows', () => {
        expect(orderCoins({options, pinned: [{denom: 'ubze'}], current: LP.denom}).pinned.map(o => o.denom)).toEqual(['ubze', LP.denom])
        const unknown = orderCoins({options, current: 'factory/bze1x/gone', pinCurrent: false})
        expect(denoms(unknown.rest)).toContain('factory/bze1x/gone')
        expect(unknown.pinned).toEqual([])
    })

    it('skips a pinned coin it does not know, unless a fallback names it', () => {
        expect(orderCoins({options, pinned: [{denom: 'nope'}]}).pinned).toEqual([])
        expect(orderCoins({options, pinned: [{denom: 'nope'}], fallback: (d) => unknownCoinOption(d, 'NOPE')}).pinned[0].ticker).toBe('NOPE')
    })

    it('takes another order, or keeps the given one', () => {
        const held = buildCoinOptions([BZE, CTR, ATOM], {balances: {ubze: '1000000', [CTR.denom]: '5000000'}})
        expect(orderCoins({options: held, compare: byCoinBalance}).rest.map(o => o.ticker)).toEqual(['CTR', 'BZE', 'ATOM'])
        expect(orderCoins({options: held, compare: null}).rest.map(o => o.ticker)).toEqual(['BZE', 'CTR', 'ATOM'])
        expect([...held].sort(byCoinName).map(o => o.ticker)).toEqual(['BZE', 'CTR', 'ATOM'])
    })
})

describe('searchCoins', () => {
    const options = buildCoinOptions(ALL)

    it('matches ticker, name and denom, trimmed and in any case', () => {
        expect(denoms(searchCoins(options, ' hon '))).toEqual([HONEY.denom])
        expect(denoms(searchCoins(options, 'COSMOS'))).toEqual([ATOM.denom])
        expect(denoms(searchCoins(options, 'bze1x/ctr'))).toEqual([CTR.denom])
        expect(searchCoins(options, '')).toBe(options)
        expect(searchCoins(options, 'zzz')).toEqual([])
    })
})
