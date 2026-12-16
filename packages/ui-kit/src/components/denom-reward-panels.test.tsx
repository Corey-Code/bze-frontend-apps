// @vitest-environment jsdom
import BigNumber from 'bignumber.js'
import {afterEach, describe, expect, it, vi} from 'vitest'
import type {ReactNode} from 'react'
import {cleanup, render, screen} from '@testing-library/react'
import {ChakraProvider, defaultSystem} from '@chakra-ui/react'

// The panels' collaborators stand in with fixed answers.
vi.mock('@interchain-kit/react', () => ({useChain: () => ({address: 'bze1test'})}))
vi.mock('../constants/chain', () => ({getChainName: () => 'beezee'}))
vi.mock('../hooks/useAssets', () => ({useAsset: () => ({asset: {denom: 'factory/a/tok', ticker: 'TOK', decimals: 6}})}))
vi.mock('../hooks/usePrices', () => ({useAssetPrice: () => ({hasPrice: false, uAmountUsdValue: () => new BigNumber(0)})}))
vi.mock('../hooks/useTx', () => ({useBZETx: () => ({tx: vi.fn(), progressTrack: ''})}))
vi.mock('../hooks/useMaxSpendable', () => ({
    useMaxSpendable: () => ({balance: new BigNumber(50_000_000), amount: new BigNumber(50_000_000), inputValue: '50'}),
}))
vi.mock('../hooks/useCanAffordTx', () => ({
    useCanAffordTx: () => ({isLoading: false, canAfford: true, message: '', gasFee: {displayAmount: new BigNumber(0.01), ticker: 'BZE', isLoading: false}}),
}))
// The notice stands in as a probe of the props it gets: its wording (and its "program" default) is
// covered by dao-source-notice.test.tsx, and the exit text names no source at all.
vi.mock('./dao-source-notice', () => ({
    DaoSourceNotice: ({source, action, noun}: {source: string; action: string; noun?: string}) => (
        <span data-testid="notice-probe" data-source={source} data-action={action} data-noun={noun ?? '(default)'}/>
    ),
}))

import {DenomRewardExitPanel, DenomRewardStakePanel} from './denom-reward-panels'
import type {DenomRewardHolderItem} from '../utils/denom_rewards'

afterEach(cleanup)

const wrap = (node: ReactNode) => render(<ChakraProvider value={defaultSystem}>{node}</ChakraProvider>)

const item = {
    denomReward: {staking_denom: 'factory/a/tok', lock: 0, min_stake: '10000000', staked_amount: '1000000000'},
    dailyPrizes: [],
    position: {participant: {address: 'bze1test', staking_denom: 'factory/a/tok', amount: '20000000'}, pending: []},
    unlocks: [],
} as unknown as DenomRewardHolderItem

// what the notice was given, read off the probe
const probe = () => {
    const el = screen.getByTestId('notice-probe')
    return {source: el.getAttribute('data-source'), action: el.getAttribute('data-action'), noun: el.getAttribute('data-noun')}
}

describe('denom reward panels DAO notice noun', () => {
    it('leaves the noun to the notice when none is given', () => {
        wrap(<DenomRewardStakePanel item={item}/>)
        expect(probe()).toMatchObject({source: 'dr/factory/a/tok', action: 'stake', noun: '(default)'})
        cleanup()

        wrap(<DenomRewardExitPanel item={item}/>)
        expect(probe()).toMatchObject({action: 'exit', noun: '(default)'})
    })

    it('passes the noun to the notice of the stake panel', () => {
        wrap(<DenomRewardStakePanel item={item} noun="compounded reward"/>)
        expect(probe()).toMatchObject({action: 'stake', noun: 'compounded reward'})
    })

    it('passes the noun to the notice of the exit panel', () => {
        wrap(<DenomRewardExitPanel item={item} noun="compounded reward"/>)
        expect(probe()).toMatchObject({action: 'exit', noun: 'compounded reward'})
    })
})

describe('denom reward panels network fee', () => {
    it('labels the gas-table fee as a ceiling', () => {
        wrap(<DenomRewardExitPanel item={item}/>)
        expect(screen.getByText('up to 0.01 BZE')).toBeTruthy()
    })
})
