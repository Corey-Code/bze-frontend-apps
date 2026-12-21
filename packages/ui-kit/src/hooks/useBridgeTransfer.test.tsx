// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'

// Each chain has the address the wallet library restored from localStorage (`cached`) and the
// address the extension reports now (`live`). The wallet behaves as the library's does:
// refreshAccount() moves the live address into the cache and never throws, a failed read marks
// the chain disconnected and clears the cache, and getAccount() answers from the cache or asks
// the extension again.
const { chains, executeIbcTransfer, toastMock } = vi.hoisted(() => ({
    chains: {} as Record<string, { cached?: string; live?: string; refreshFails?: boolean; hangs?: boolean; disconnected?: boolean }>,
    executeIbcTransfer: vi.fn(),
    toastMock: { error: vi.fn() },
}))

vi.mock('@interchain-kit/react', () => ({
    useChain: (chainName: string) => {
        const chain = chains[chainName]
        return {
            address: chain.cached,
            wallet: {
                get walletState() {
                    return chain.disconnected ? 'Disconnected' : 'Connected'
                },
                refreshAccount: async () => {
                    if (chain.hangs) return new Promise<void>(() => {})
                    if (chain.refreshFails) {
                        chain.disconnected = true
                        chain.cached = undefined
                        return
                    }
                    chain.cached = chain.live
                },
                getAccount: async () => {
                    if (!chain.cached) chain.cached = chain.live
                    return chain.cached ? { address: chain.cached } : undefined
                },
            },
        }
    },
}))
vi.mock('./useIbcBridgeTransfer', () => ({
    useIbcBridgeTransfer: () => ({ executeIbcTransfer, isExecuting: false, progressMessage: '' }),
}))
vi.mock('./useToast', () => ({ useToast: () => ({ toast: toastMock }) }))
vi.mock('../constants/chain', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../constants/chain')>()),
    getChainName: () => 'beezee',
}))

import { useBridgeTransfer } from './useBridgeTransfer'

type Input = Parameters<typeof useBridgeTransfer>[0]

const WITHDRAW = {
    direction: 'withdraw',
    asset: { balance: { denom: 'ibc/PHOTON', decimals: 6 } },
    destination: { chainName: 'atomone', displayName: 'AtomOne', bzeSideChannelId: 'channel-6' },
    amount: '500',
    routePreview: undefined,
} as unknown as Input

const DEPOSIT = {
    direction: 'deposit',
    asset: {
        counterparty: { chainName: 'atomone', displayName: 'AtomOne' },
        ibcData: { counterparty: { channelId: 'channel-1' } },
        sourceDenom: 'uphoton',
        bzeAsset: { decimals: 6 },
    },
    amount: '500',
    routePreview: undefined,
} as unknown as Input

const run = async (input: Input) => {
    const { result } = renderHook(() => useBridgeTransfer(input))
    let ok = false
    await act(async () => { ok = await result.current.executeTransfer() })
    return ok
}

beforeEach(() => {
    vi.clearAllMocks()
    executeIbcTransfer.mockResolvedValue(true)
    chains.beezee = { cached: 'bze1current', live: 'bze1current' }
    chains.atomone = { cached: 'atone1current', live: 'atone1current' }
})

describe('useBridgeTransfer', () => {
    it('withdraws to the address the wallet reports now, not the restored one', async () => {
        chains.atomone = { cached: 'atone1previous', live: 'atone1current' }

        expect(await run(WITHDRAW)).toBe(true)

        expect(executeIbcTransfer).toHaveBeenCalledWith({
            isDeposit: false,
            sourceChannel: 'channel-6',
            tokenDenom: 'ibc/PHOTON',
            decimals: 6,
            sourceAddress: 'bze1current',
            destAddress: 'atone1current',
            amount: '500',
        })
    })

    it('deposits to the BeeZee address the wallet reports now', async () => {
        chains.beezee = { cached: 'bze1previous', live: 'bze1current' }

        expect(await run(DEPOSIT)).toBe(true)

        expect(executeIbcTransfer).toHaveBeenCalledWith({
            isDeposit: true,
            sourceChannel: 'channel-1',
            tokenDenom: 'uphoton',
            decimals: 6,
            sourceAddress: 'atone1current',
            destAddress: 'bze1current',
            amount: '500',
        })
    })

    it('sends nothing when reading the destination address fails, even if a second read would answer', async () => {
        chains.atomone = { cached: 'atone1previous', live: 'atone1current', refreshFails: true }

        expect(await run(WITHDRAW)).toBe(false)

        expect(executeIbcTransfer).not.toHaveBeenCalled()
        expect(toastMock.error).toHaveBeenCalledWith('Transfer failed', expect.stringContaining('reconnect'))
    })

    it('sends nothing when the wallet does not answer', async () => {
        vi.useFakeTimers()
        try {
            chains.atomone = { cached: 'atone1previous', live: 'atone1current', hangs: true }
            const { result } = renderHook(() => useBridgeTransfer(WITHDRAW))

            let ok: boolean | undefined
            await act(async () => {
                const pending = result.current.executeTransfer().then((r) => { ok = r })
                await vi.advanceTimersByTimeAsync(2_000)
                await pending
            })

            expect(ok).toBe(false)
            expect(executeIbcTransfer).not.toHaveBeenCalled()
            expect(toastMock.error).toHaveBeenCalledWith('Transfer failed', expect.stringContaining('reconnect'))
        } finally {
            vi.useRealTimers()
        }
    })

    it('asks for a wallet connection when the destination chain is not connected', async () => {
        chains.atomone = {}

        expect(await run(WITHDRAW)).toBe(false)

        expect(executeIbcTransfer).not.toHaveBeenCalled()
        expect(toastMock.error).toHaveBeenCalledWith('Transfer failed', expect.stringContaining('AtomOne'))
    })
})
