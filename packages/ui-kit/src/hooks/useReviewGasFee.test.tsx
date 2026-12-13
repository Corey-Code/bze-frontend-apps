// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import BigNumber from 'bignumber.js'

const NATIVE = 'ubze'
const asset = { denom: NATIVE, ticker: 'BZE', decimals: 6 }

// The table estimate is fed in directly: 1,000 ubze for a send.
const table = {
    denom: NATIVE,
    amount: new BigNumber(1000),
    displayAmount: new BigNumber('0.001'),
    ticker: 'BZE',
    asset,
    estimate: { denom: NATIVE, amount: new BigNumber(1000), gas: new BigNumber(100000), nativeAmount: new BigNumber(1000), isNative: true },
    isNative: true,
    isLoading: false,
}
vi.mock('../constants/assets', () => ({ getChainNativeAssetDenom: () => 'ubze' }))

import { messagesKey, useReviewGasFee } from './useReviewGasFee'

const msg = (amount: string) => [{ typeUrl: '/cosmos.bank.v1beta1.MsgSend', value: { amount: [{ denom: NATIVE, amount }] } }]
const fee = (amount: string) => ({ amount: [{ denom: NATIVE, amount }], gas: '50000' })

describe('useReviewGasFee', () => {
    let simulateFee: ReturnType<typeof vi.fn>
    beforeEach(() => {
        simulateFee = vi.fn().mockResolvedValue(fee('420'))
    })

    it('shows the table estimate first and the simulated fee once it answers', async () => {
        const { result } = renderHook(() => useReviewGasFee({ estimate: table, messages: msg('1'), simulateFee }))
        expect(result.current.isSimulated).toBe(false)
        expect(result.current.isSimulating).toBe(true)
        expect(result.current.amount.toNumber()).toBe(1000)

        await waitFor(() => expect(result.current.isSimulated).toBe(true))
        expect(result.current.amount.toNumber()).toBe(420)
        expect(result.current.displayAmount.toString()).toBe('0.00042')
        expect(result.current.ticker).toBe('BZE')
        expect(result.current.isSimulating).toBe(false)
        expect(simulateFee).toHaveBeenCalledTimes(1)
    })

    it('does not simulate while disabled or without messages', () => {
        const { result, rerender } = renderHook((p: { enabled: boolean; messages?: ReturnType<typeof msg> }) =>
            useReviewGasFee({ estimate: table, messages: p.messages, simulateFee, enabled: p.enabled }),
            { initialProps: { enabled: false, messages: msg('1') } })
        rerender({ enabled: true, messages: undefined })
        expect(simulateFee).not.toHaveBeenCalled()
        expect(result.current.isSimulated).toBe(false)
        expect(result.current.amount.toNumber()).toBe(1000)
    })

    it('keeps the table estimate when the simulation fails', async () => {
        simulateFee.mockRejectedValue(new Error('boom'))
        const { result } = renderHook(() => useReviewGasFee({ estimate: table, messages: msg('1'), simulateFee }))
        await waitFor(() => expect(simulateFee).toHaveBeenCalledTimes(1))
        await act(async () => { await Promise.resolve() })
        expect(result.current.isSimulated).toBe(false)
        expect(result.current.amount.toNumber()).toBe(1000)
    })

    it('simulates once for equal messages across re-renders, and again when they change', async () => {
        const { result, rerender } = renderHook((p: { amount: string }) =>
            useReviewGasFee({ estimate: table, messages: msg(p.amount), simulateFee }), { initialProps: { amount: '1' } })
        await waitFor(() => expect(result.current.isSimulated).toBe(true))

        rerender({ amount: '1' })
        rerender({ amount: '1' })
        expect(simulateFee).toHaveBeenCalledTimes(1)

        simulateFee.mockResolvedValue(fee('900'))
        rerender({ amount: '2' })
        expect(result.current.isSimulated).toBe(false)
        await waitFor(() => expect(result.current.amount.toNumber()).toBe(900))
        expect(simulateFee).toHaveBeenCalledTimes(2)
    })

    it('tries again after a failure once the signing client (and so simulateFee) changes', async () => {
        const failing = vi.fn().mockRejectedValue(new Error('client not ready'))
        const { result, rerender } = renderHook((p: { run: typeof simulateFee }) =>
            useReviewGasFee({ estimate: table, messages: msg('1'), simulateFee: p.run }), { initialProps: { run: failing } })
        await waitFor(() => expect(failing).toHaveBeenCalledTimes(1))
        await act(async () => { await Promise.resolve() })

        rerender({ run: simulateFee })
        await waitFor(() => expect(result.current.isSimulated).toBe(true))
        expect(result.current.amount.toNumber()).toBe(420)
    })

    it('keeps the table number when the simulation paid in another token than the table assumed', async () => {
        simulateFee.mockResolvedValue({ amount: [{ denom: 'uother', amount: '5' }], gas: '50000' })
        const { result } = renderHook(() => useReviewGasFee({ estimate: table, messages: msg('1'), simulateFee }))
        await waitFor(() => expect(simulateFee).toHaveBeenCalledTimes(1))
        await act(async () => { await Promise.resolve() })
        expect(result.current.isSimulated).toBe(false)
        expect(result.current.amount.toNumber()).toBe(1000)
    })

    it('simulates again when the fee token changes at the review step', async () => {
        const other = { ...table, denom: 'uother', asset: { denom: 'uother', ticker: 'OTH', decimals: 6 } }
        const { result, rerender } = renderHook((p: { t: typeof table }) =>
            useReviewGasFee({ estimate: p.t, messages: msg('1'), simulateFee }), { initialProps: { t: table } })
        await waitFor(() => expect(result.current.isSimulated).toBe(true))
        simulateFee.mockResolvedValue({ amount: [{ denom: 'uother', amount: '77' }], gas: '50000' })
        rerender({ t: other })
        await waitFor(() => expect(result.current.amount.toNumber()).toBe(77))
        expect(simulateFee).toHaveBeenCalledTimes(2)
    })

    it('falls back to the table without a simulateFee', () => {
        const { result } = renderHook(() => useReviewGasFee({ estimate: table, messages: msg('1') }))
        expect(result.current.isSimulated).toBe(false)
        expect(result.current.isSimulating).toBe(false)
        expect(result.current.amount.toNumber()).toBe(1000)
    })
})

describe('messagesKey', () => {
    it('serialises bigints and byte arrays, which JSON.stringify cannot', () => {
        const a = messagesKey([{ typeUrl: '/x', value: { n: BigInt(5), b: new Uint8Array([1, 2]) } }])
        expect(a).toContain('5n')
        expect(a).not.toBe(messagesKey([{ typeUrl: '/x', value: { n: BigInt(6), b: new Uint8Array([1, 2]) } }]))
        expect(a).not.toBe(messagesKey([{ typeUrl: '/x', value: { n: BigInt(5), b: new Uint8Array([1, 3]) } }]))
    })
})
