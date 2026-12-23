// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import BigNumber from 'bignumber.js'

// The wallet, signing client and toasts are fed directly. Most tests pass a fixed fee, which
// skips simulation, so a tx only signs, broadcasts and reports the result; the simulateFee
// tests leave the fee out and feed the simulate query and the chain params instead.
const { disabledMock, toastMock, signAndBroadcastMock, simulateMock, txFeeParamsMock, denomConfigMock, settings, getDenomsPoolMock, isValidFeeDenomMock, connected, queryClient, simulationNode } = vi.hoisted(() => ({
    // What the x/circuit disable list reader answers; [] unless a test sets it.
    disabledMock: vi.fn(),
    toastMock: {
        loading: vi.fn(() => 'toast-id'),
        dismiss: vi.fn(),
        error: vi.fn(),
        success: vi.fn(),
        clickableSuccess: vi.fn(),
    },
    signAndBroadcastMock: vi.fn(),
    simulateMock: vi.fn(),
    txFeeParamsMock: vi.fn(),
    denomConfigMock: vi.fn(),
    settings: { feeDenom: 'ubze', feeDenomOverride: undefined as string | undefined },
    getDenomsPoolMock: vi.fn(),
    // Whether the fee token still has enough liquidity; true unless a test says otherwise.
    isValidFeeDenomMock: vi.fn(() => true),
    // The useChain() wallet (a ChainWalletStore); undefined unless a test connects one.
    connected: { wallet: undefined as unknown },
    // The node the signing client sends the simulate query to.
    simulationNode: {
        queryAbci: vi.fn(),
    },
    // The node the direct signer reads the account from and broadcasts to.
    queryClient: {
        getBaseAccount: vi.fn(),
        broadcastTxSync: vi.fn(),
        getTx: vi.fn(),
    },
}))

vi.mock('@interchain-kit/react', () => ({
    useChain: () => ({
        address: 'addr1',
        disconnect: vi.fn(),
        wallet: connected.wallet,
        chain: { chainId: 'bzetestnet-3', bech32Prefix: 'bze' },
        getRpcEndpoint: async () => 'http://rpc.test',
    }),
}))
// The direct path builds a real interchainjs DirectSigner; only its node connection is faked.
vi.mock('@interchainjs/cosmos', () => ({ createCosmosQueryClient: async () => queryClient }))
vi.mock('./useSigningClient', () => ({
    useSigningClient: () => ({
        signingClient: {
            signAndBroadcast: signAndBroadcastMock,
            // What simulateFee needs from the interchainjs signer: an encoder per message type,
            // the account sequence and the query client the simulate call is sent through.
            getEncoder: () => ({ encode: () => ({ finish: () => new Uint8Array([1, 2, 3]) }) }),
            getSequence: async () => BigInt(7),
            config: { queryClient: simulationNode },
        },
        isSigningClientReady: true,
        signingClientError: undefined,
    }),
}))
vi.mock('./useToast', () => ({ useToast: () => ({ toast: toastMock }) }))
vi.mock('./useLiquidityPools', () => ({ useLiquidityPools: () => ({ getDenomsPool: getDenomsPoolMock }) }))
vi.mock('./useSettings', () => ({ useSettings: () => settings }))
vi.mock('./useFeeTokens', () => ({ useFeeTokens: () => ({ isValidFeeDenom: isValidFeeDenomMock }) }))
vi.mock('@bze/bzejs/cosmos/tx/v1beta1/service.rpc.func', () => ({ getSimulate: simulateMock }))
vi.mock('../query/circuit', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../query/circuit')>()),
    getDisabledMessages: disabledMock,
}))
vi.mock('../query/denom_config', () => ({ getDenomConfig: denomConfigMock }))
vi.mock('../query/txfeecollector_params', () => ({ getTxFeeCollectorParams: txFeeParamsMock }))
vi.mock('../constants/chain', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../constants/chain')>()),
    getChainName: () => 'beezee',
}))

import { useBZETx, useIBCTx, TxStatus } from './useTx'
import { computeForeignGasFee, computeNativeGasFee, estimateGasFee, estimateGasUsed, GAS_ESTIMATES } from '../utils/gas_fee'
import type { TxSpec } from '../utils/gas_fee'
import { getForeignFeeSlippage, getGasMultiplier, getGasPrice } from '../constants/chain'
import type { LiquidityPoolSDKType } from '@bze/bzejs/bze/tradebin/store'
import { AuthInfo, TxBody, TxRaw } from '@bze/bzejs/cosmos/tx/v1beta1/tx'

const FEE = { amount: [{ denom: 'ubze', amount: '1000' }], gas: '200000' }
const MSG = { typeUrl: '/cosmos.bank.v1beta1.MsgSend', value: {} }

// Only the sign mode tests connect a wallet; every fee token is valid and has no gas surcharge unless a test says otherwise.
beforeEach(() => {
    connected.wallet = undefined
    disabledMock.mockReset().mockResolvedValue([])
    isValidFeeDenomMock.mockReset().mockReturnValue(true)
    denomConfigMock.mockReset().mockResolvedValue({ gasSurcharge: new BigNumber(0), transferFee: new BigNumber(0) })
})

describe('useTx success toast', () => {
    beforeEach(() => {
        Object.values(toastMock).forEach(m => m.mockClear())
        signAndBroadcastMock.mockReset()
        signAndBroadcastMock.mockResolvedValue({
            transactionHash: 'HASH',
            wait: async () => ({ code: 0, txhash: 'HASH', height: 10, events: [] }),
        })
    })

    it('links a BZE tx to the explorer', async () => {
        const { result } = renderHook(() => useBZETx())

        let ok = false
        await act(async () => { ok = await result.current.tx([MSG], { fee: FEE }) })

        expect(ok).toBe(true)
        expect(toastMock.clickableSuccess).toHaveBeenCalledWith(TxStatus.Successful, expect.any(Function), 'View on Explorer')
        expect(toastMock.success).not.toHaveBeenCalled()
    })

    it('skips only the success toast with successToast: false, and still calls onSuccess', async () => {
        const { result } = renderHook(() => useBZETx())
        const onSuccess = vi.fn()

        await act(async () => { await result.current.tx([MSG], { fee: FEE, onSuccess, successToast: false }) })

        expect(onSuccess).toHaveBeenCalledTimes(1)
        expect(toastMock.clickableSuccess).not.toHaveBeenCalled()
        expect(toastMock.success).not.toHaveBeenCalled()
        expect(toastMock.loading).toHaveBeenCalled()
    })

    // Regression: BZE Scan only knows BZE transactions, so a tx signed on another chain
    // (an IBC deposit) must never get a BZE Scan link. A develop merge once dropped this guard.
    it('gives a tx signed on another chain a plain toast without an explorer link', async () => {
        const { result } = renderHook(() => useIBCTx('osmosis'))

        let ok = false
        await act(async () => { ok = await result.current.tx([MSG], { fee: FEE }) })

        expect(ok).toBe(true)
        expect(toastMock.success).toHaveBeenCalledWith(TxStatus.Successful)
        expect(toastMock.clickableSuccess).not.toHaveBeenCalled()
    })
})

describe('useTx toasts and failure details', () => {
    beforeEach(() => {
        Object.values(toastMock).forEach(m => m.mockClear())
        signAndBroadcastMock.mockReset()
    })

    it('keeps today\'s toasts when the new options are not set', async () => {
        signAndBroadcastMock.mockResolvedValue({
            transactionHash: 'HASH',
            wait: async () => ({ code: 32, txhash: 'HASH', rawLog: 'out of gas in location', height: 10 }),
        })
        const onFailure = vi.fn()
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { fee: FEE, onFailure }) })

        expect(toastMock.loading).toHaveBeenCalledTimes(1)
        expect(toastMock.error).toHaveBeenCalledWith(TxStatus.Failed, 'out of gas in location')
        expect(toastMock.dismiss).toHaveBeenCalledWith('toast-id')
        // The first argument is unchanged; the details are an extra, optional argument.
        expect(onFailure).toHaveBeenCalledWith('out of gas in location', { stage: 'chain', txHash: 'HASH', rawLog: 'out of gas in location', code: 32 })
    })

    // v8.3.0: a bank "insufficient funds" refusal reads as plain copy, the raw log stays in the details.
    it('maps an insufficient funds refusal to the plain message', async () => {
        signAndBroadcastMock.mockResolvedValue({
            transactionHash: 'HASH',
            wait: async () => ({ code: 5, txhash: 'HASH', rawLog: 'insufficient funds', height: 10 }),
        })
        const onFailure = vi.fn()
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { fee: FEE, onFailure }) })

        const copy = "You don't have enough balance for this transaction (including fees)."
        expect(toastMock.error).toHaveBeenCalledWith(TxStatus.Failed, copy)
        expect(onFailure).toHaveBeenCalledWith(copy, { stage: 'chain', txHash: 'HASH', rawLog: 'insufficient funds', code: 5 })
    })

    it('fires no toast at all with toasts: false', async () => {
        signAndBroadcastMock.mockResolvedValue({
            transactionHash: 'HASH',
            wait: async () => ({ code: 0, txhash: 'HASH', height: 10 }),
        })
        const onSuccess = vi.fn()
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { fee: FEE, onSuccess, toasts: false }) })

        expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ txhash: 'HASH', height: 10 }))
        Object.values(toastMock).forEach(m => expect(m).not.toHaveBeenCalled())
    })

    it('reports a wallet that never broadcast as the sign stage', async () => {
        signAndBroadcastMock.mockRejectedValue(new Error('Request rejected'))
        const onFailure = vi.fn()
        const onBroadcast = vi.fn()
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { fee: FEE, onFailure, onBroadcast, toasts: false }) })

        expect(onBroadcast).not.toHaveBeenCalled()
        expect(onFailure).toHaveBeenCalledWith(expect.stringContaining('You declined the request in your wallet'), { stage: 'sign', txHash: undefined, rawLog: 'Request rejected' })
        expect(toastMock.error).not.toHaveBeenCalled()
    })

    // The chain refuses the tx at broadcast (code != 0 before a block): interchainjs' wait() then throws a
    // bare "broadcast failed with code 18", and the chain's reason is only in the broadcast response.
    it('reads a refused broadcast from the chain\'s log, not from the bare code', async () => {
        signAndBroadcastMock.mockResolvedValue({
            transactionHash: 'HASH',
            broadcastResponse: { code: 18, log: 'failed to execute message; message index: 0: can not buy more than 50 tickets: invalid request' },
            wait: async () => { throw new Error('Cannot wait for transaction HASH: broadcast failed with code 18') },
        })
        const onFailure = vi.fn()
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { fee: FEE, onFailure }) })

        const copy = 'You can add up to 50 entries per transaction.'
        expect(toastMock.error).toHaveBeenCalledWith(TxStatus.Failed, copy)
        expect(onFailure).toHaveBeenCalledWith(copy, {
            stage: 'chain',
            txHash: 'HASH',
            rawLog: 'failed to execute message; message index: 0: can not buy more than 50 tickets: invalid request',
            code: 18,
        })
    })

    // The sequence mismatch the node answers to a transaction sent too soon after another.
    it('reports a refused broadcast with its code, and never as a transaction to follow', async () => {
        signAndBroadcastMock.mockResolvedValue({
            transactionHash: 'HASH',
            broadcastResponse: { code: 32, log: 'account sequence mismatch, expected 12, got 11: incorrect account sequence' },
            wait: async () => { throw new Error('Cannot wait for transaction HASH: broadcast failed with code 32') },
        })
        const onFailure = vi.fn()
        const onBroadcast = vi.fn()
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { fee: FEE, onFailure, onBroadcast, toasts: false }) })

        expect(onBroadcast).not.toHaveBeenCalled()
        expect(onFailure).toHaveBeenCalledWith(
            'This was sent too soon after another transaction, while the wallet was still counting it. Wait a few seconds and try again.',
            { stage: 'chain', txHash: 'HASH', rawLog: 'account sequence mismatch, expected 12, got 11: incorrect account sequence', code: 32 },
        )
    })

    it('still reports a transaction that ran in a block as a chain failure with its code, after onBroadcast', async () => {
        signAndBroadcastMock.mockResolvedValue({
            transactionHash: 'HASH',
            broadcastResponse: { code: 0, log: '' },
            wait: async () => ({ code: 11, txhash: 'HASH', rawLog: 'out of gas in location', height: 10 }),
        })
        const onBroadcast = vi.fn()
        const onFailure = vi.fn()
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { fee: FEE, onFailure, onBroadcast, toasts: false }) })

        expect(onBroadcast).toHaveBeenCalledWith('HASH')
        expect(onFailure).toHaveBeenCalledWith('out of gas in location', expect.objectContaining({ stage: 'chain', code: 11 }))
    })

    it('keeps the bare code when a refused broadcast has no log', async () => {
        signAndBroadcastMock.mockResolvedValue({
            transactionHash: 'HASH',
            broadcastResponse: { code: 7, log: '' },
            wait: async () => { throw new Error('Cannot wait for transaction HASH: broadcast failed with code 7') },
        })
        const onFailure = vi.fn()
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { fee: FEE, onFailure, toasts: false }) })

        expect(onFailure).toHaveBeenCalledWith(expect.stringContaining('fee token may not have enough liquidity'), expect.objectContaining({ stage: 'chain', code: 7 }))
    })

    it('reports a wait that gave up after broadcast as the timeout stage', async () => {
        signAndBroadcastMock.mockResolvedValue({
            transactionHash: 'HASH',
            wait: async () => { throw new Error('Transaction HASH not found within timeout period') },
        })
        const onFailure = vi.fn()
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { fee: FEE, onFailure, toasts: false }) })

        expect(onFailure).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ stage: 'timeout', txHash: 'HASH' }))
    })
})

describe('useTx simulateFee', () => {
    // Mainnet's validator_min_gas_fee; the gas margin and foreign fee slippage are the defaults (1.2 / 1.1).
    const CHAIN_GAS_PRICE = 0.01
    // 1M BZE : 10k USDC → spot = 100 ubze per uusdc
    const pool = { base: 'ubze', quote: 'uusdc', fee: '0.003', reserve_base: '1000000000000', reserve_quote: '10000000000' }

    const sentFee = async () => {
        const { result } = renderHook(() => useBZETx())
        await act(async () => { await result.current.tx([MSG], { toasts: false }) })
        expect(signAndBroadcastMock).toHaveBeenCalledTimes(1)
        return signAndBroadcastMock.mock.calls[0][2] as { amount: { denom: string; amount: string }[]; gas: string }
    }

    beforeEach(() => {
        Object.values(toastMock).forEach(m => m.mockClear())
        signAndBroadcastMock.mockReset().mockResolvedValue({
            transactionHash: 'HASH',
            wait: async () => ({ code: 0, txhash: 'HASH', height: 10, events: [] }),
        })
        simulateMock.mockReset().mockResolvedValue({ gasInfo: { gasUsed: BigInt(123_410), gasWanted: BigInt(0) } })
        txFeeParamsMock.mockReset().mockResolvedValue({
            validatorMinGasFee: { denom: 'ubze', amount: '0.010000000000000000' },
            blockedIbcInbound: [],
        })
        getDenomsPoolMock.mockReset().mockReturnValue(undefined)
        denomConfigMock.mockReset().mockResolvedValue({ gasSurcharge: new BigNumber(0), transferFee: new BigNumber(0) })
        settings.feeDenom = 'ubze'
        settings.feeDenomOverride = undefined
    })

    // gasUsed 123410 × 1.2 = 148092 gas (was × 1.5 = 185115); 148092 × 0.01 = 1480.92 → 1481 ubze,
    // rounded up: the ante handler requires ceil(gas × minGasPrice) and rejects one ubze less.
    it('sends ceil(ceil(gasUsed × 1.2) × chain gas price) in the native denom', async () => {
        const fee = await sentFee()

        expect(fee.gas).toBe('148092')
        expect(fee.amount).toEqual([{ denom: 'ubze', amount: '1481' }])
    })

    it('uses the chain gas price, not the env default', async () => {
        txFeeParamsMock.mockResolvedValue({ validatorMinGasFee: { denom: 'ubze', amount: '0.05' }, blockedIbcInbound: [] })

        const fee = await sentFee()

        // ceil(148092 × 0.05) = ceil(7404.6)
        expect(fee.amount).toEqual([{ denom: 'ubze', amount: '7405' }])
    })

    // The simulation already carries the fee token, so a foreign fee gets the same gas limit as a
    // native one (no second ×1.5, which sent 277673 gas and 31 uusdc here) and is the native fee
    // for that limit at spot × 1.1.
    it('sends a foreign fee with the native gas limit, priced at spot with the slippage buffer', async () => {
        settings.feeDenom = 'uusdc'
        getDenomsPoolMock.mockReturnValue(pool)

        const fee = await sentFee()

        expect(fee.gas).toBe('148092')                                   // ceil(123410 × 1.2), as in ubze
        expect(fee.amount).toEqual([{ denom: 'uusdc', amount: '17' }])   // ceil(ceil(148092 × 0.01) / 100 × 1.1)
        const required = Math.ceil(Number(fee.gas) * CHAIN_GAS_PRICE / 100)
        expect(Number(fee.amount[0].amount)).toBeGreaterThanOrEqual(required)
    })

    // A token page pays in its own token without touching the saved preference.
    it('pays in the page fee denom override while it is set, not the saved preference', async () => {
        settings.feeDenom = 'ubze'
        settings.feeDenomOverride = 'uusdc'
        getDenomsPoolMock.mockReturnValue(pool)

        const fee = await sentFee()

        expect(fee.amount).toEqual([{ denom: 'uusdc', amount: '17' }])
    })

    it('pays in BZE when the page overrides a saved foreign fee token with BZE', async () => {
        settings.feeDenom = 'uusdc'
        settings.feeDenomOverride = 'ubze'
        getDenomsPoolMock.mockReturnValue(pool)

        const fee = await sentFee()

        expect(fee.amount[0].denom).toBe('ubze')
    })

    it('goes back to the saved preference once the override is gone', async () => {
        settings.feeDenom = 'uusdc'
        settings.feeDenomOverride = undefined
        getDenomsPoolMock.mockReturnValue(pool)

        const fee = await sentFee()

        expect(fee.amount[0].denom).toBe('uusdc')
    })

    // v8.3.0: the chain multiplies the token's gas price by 1 + gas_surcharge, and splits the fee when it
    // deducts it. The 1-unit simulation fee is never split, so 30,000 gas is added before the margin.
    it('adds 30,000 gas before the margin for a fee token with a gas surcharge, and prices the fee on that limit', async () => {
        settings.feeDenom = 'uusdc'
        getDenomsPoolMock.mockReturnValue(pool)
        denomConfigMock.mockResolvedValue({ gasSurcharge: new BigNumber(0.5), transferFee: new BigNumber(0) })

        const fee = await sentFee()

        expect(fee.gas).toBe('184092')                                   // ceil((123410 + 30000) × 1.2)
        expect(fee.amount).toEqual([{ denom: 'uusdc', amount: '31' }])   // ceil(ceil(184092 × 0.01) / 100 × 1.5 × 1.1 = 30.3765)
        const required = Math.ceil(Number(fee.gas) * CHAIN_GAS_PRICE / 100 * 1.5)
        expect(Number(fee.amount[0].amount)).toBeGreaterThanOrEqual(required)
    })

    it('reads the fee token config once per simulation', async () => {
        settings.feeDenom = 'uusdc'
        getDenomsPoolMock.mockReturnValue(pool)
        denomConfigMock.mockResolvedValue({ gasSurcharge: new BigNumber(0.5), transferFee: new BigNumber(0) })

        const fee = await sentFee()

        expect(denomConfigMock).toHaveBeenCalledTimes(1)
        expect(denomConfigMock).toHaveBeenCalledWith('uusdc')
        expect(fee.gas).toBe('184092')
    })

    it('adds no gas for a fee token without a gas surcharge', async () => {
        settings.feeDenom = 'uusdc'
        getDenomsPoolMock.mockReturnValue(pool)

        const fee = await sentFee()

        expect(denomConfigMock).toHaveBeenCalledTimes(1)
        expect(fee.gas).toBe('148092')                                   // ceil(123410 × 1.2), as today
        expect(fee.amount).toEqual([{ denom: 'uusdc', amount: '17' }])
    })

    it('never reads a token config and adds no gas for a fee in ubze', async () => {
        denomConfigMock.mockResolvedValue({ gasSurcharge: new BigNumber(0.5), transferFee: new BigNumber(0) })

        const fee = await sentFee()

        expect(denomConfigMock).not.toHaveBeenCalled()
        expect(fee.gas).toBe('148092')
        expect(fee.amount).toEqual([{ denom: 'ubze', amount: '1481' }])
    })

    it('falls back to the native fee when the fee token has no pool', async () => {
        settings.feeDenom = 'uusdc'
        denomConfigMock.mockResolvedValue({ gasSurcharge: new BigNumber(0.5), transferFee: new BigNumber(0) })

        const fee = await sentFee()

        expect(fee.gas).toBe('148092')                                   // no extra gas: the fee is not paid in the token
        expect(fee.amount).toEqual([{ denom: 'ubze', amount: '1481' }])
        expect(denomConfigMock).not.toHaveBeenCalled()
    })

    it('falls back to the native fee without extra gas when the fee token lost its liquidity', async () => {
        settings.feeDenom = 'uusdc'
        getDenomsPoolMock.mockReturnValue(pool)
        isValidFeeDenomMock.mockReturnValue(false)
        denomConfigMock.mockResolvedValue({ gasSurcharge: new BigNumber(0.5), transferFee: new BigNumber(0) })

        const fee = await sentFee()

        expect(fee.gas).toBe('148092')
        expect(fee.amount).toEqual([{ denom: 'ubze', amount: '1481' }])
        expect(denomConfigMock).not.toHaveBeenCalled()
    })

    it('falls back to the native fee without extra gas when the pool cannot price the fee', async () => {
        settings.feeDenom = 'uusdc'
        getDenomsPoolMock.mockReturnValue({ ...pool, reserve_base: '0', reserve_quote: '0' })
        denomConfigMock.mockResolvedValue({ gasSurcharge: new BigNumber(0.5), transferFee: new BigNumber(0) })

        const fee = await sentFee()

        expect(fee.gas).toBe('148092')
        expect(fee.amount).toEqual([{ denom: 'ubze', amount: '1481' }])
    })

    describe('when the simulation fails', () => {
        const SIM_ERROR = 'failed to execute message; message index: 0: validator for this address is currently jailed'

        beforeEach(() => {
            simulateMock.mockRejectedValue(new Error(SIM_ERROR))
        })

        it('signs and broadcasts nothing with abortOnSimulationError, and reports the prepare stage', async () => {
            const onFailure = vi.fn()
            const { result } = renderHook(() => useBZETx())

            let ok = true
            await act(async () => { ok = await result.current.tx([MSG], { abortOnSimulationError: true, onFailure }) })

            expect(ok).toBe(false)
            expect(signAndBroadcastMock).not.toHaveBeenCalled()
            expect(onFailure).toHaveBeenCalledWith(expect.stringContaining('jailed'), { stage: 'prepare', rawLog: SIM_ERROR })
            expect(toastMock.error).toHaveBeenCalledWith(TxStatus.Failed, expect.stringContaining('jailed'))
            expect(toastMock.dismiss).toHaveBeenCalledWith('toast-id')
        })

        it('still falls back to the fallback fee without the option', async () => {
            const fee = await sentFee()

            // a send: its measured gas with the simulation's margin, at the chain gas price
            const expected = computeNativeGasFee(GAS_ESTIMATES.send.base, CHAIN_GAS_PRICE, getGasMultiplier())
            expect(fee.gas).toBe(expected.gas.toFixed(0))
            expect(fee.amount).toEqual([{ denom: 'ubze', amount: expected.amount.toFixed(0) }])
        })
    })

    // The interchainjs query client's request() hands back the response value whatever the code
    // says, so a refused simulation used to read as "Gas simulation returned 0".
    describe('when the node refuses the simulation', () => {
        const LOG = 'spendable balance 0ubze is smaller than 1ubze: insufficient funds: insufficient funds'
        const REFUSAL = `ABCI query failed (code 5): ${LOG}`

        beforeEach(async () => {
            const { getSimulate } = await vi.importActual<typeof import('@bze/bzejs/cosmos/tx/v1beta1/service.rpc.func')>('@bze/bzejs/cosmos/tx/v1beta1/service.rpc.func')
            simulateMock.mockImplementation(getSimulate)
            simulationNode.queryAbci.mockResolvedValue({ code: 5, log: `${LOG} [x/txfeecollector/ante/deduct_fee.go:145] with gas used: '12639'`, value: new Uint8Array() })
        })

        it('reports the chain\'s reason with abortOnSimulationError', async () => {
            const onFailure = vi.fn()
            const { result } = renderHook(() => useBZETx())

            await act(async () => { await result.current.tx([MSG], { abortOnSimulationError: true, onFailure }) })

            expect(signAndBroadcastMock).not.toHaveBeenCalled()
            const reason = "You don't have enough funds to pay the transaction fee. Top up your wallet and try again."
            expect(onFailure).toHaveBeenCalledWith(reason, { stage: 'prepare', rawLog: REFUSAL })
            expect(toastMock.error).toHaveBeenCalledWith(TxStatus.Failed, reason)
        })

        it('shows any other refusal without the query wrapper and source location, and cuts a huge log', async () => {
            simulationNode.queryAbci.mockResolvedValue({ code: 18, log: `${'x'.repeat(600)} [a/b.go:1] with gas used: '9'`, value: new Uint8Array() })
            const onFailure = vi.fn()
            const { result } = renderHook(() => useBZETx())

            await act(async () => { await result.current.tx([MSG], { abortOnSimulationError: true, onFailure }) })

            expect(onFailure.mock.calls[0][0]).toBe(`${'x'.repeat(500)}…`)
        })

        it('still falls back to the fallback fee without the option', async () => {
            const fee = await sentFee()

            expect(fee.gas).toBe(computeNativeGasFee(GAS_ESTIMATES.send.base, CHAIN_GAS_PRICE, getGasMultiplier()).gas.toFixed(0))
        })
    })

    // The simulation is not supposed to fail; when it does, the most common messages are priced from
    // the measured gas table and anything else gets a flat 2,000,000 gas, in the settings fee token.
    describe('fallback fee when the simulation fails', () => {
        const SEND = { typeUrl: '/cosmos.bank.v1beta1.MsgSend', value: {} }
        const EXIT_STAKING = { typeUrl: '/bze.rewards.MsgExitStaking', value: {} }
        const CANCEL_ORDER = { typeUrl: '/bze.tradebin.MsgCancelOrder', value: {} }
        const WITHDRAW_REWARD = { typeUrl: '/cosmos.distribution.v1beta1.MsgWithdrawDelegatorReward', value: {} }
        const SET_WITHDRAW_ADDRESS = { typeUrl: '/cosmos.distribution.v1beta1.MsgSetWithdrawAddress', value: {} }
        const VOTE = { typeUrl: '/cosmos.gov.v1.MsgVote', value: {} }
        // left out of the table on purpose: its gas grows with the destinations
        const MULTI_SEND = { typeUrl: '/cosmos.bank.v1beta1.MsgMultiSend', value: { inputs: [{}], outputs: [{}, {}, {}] } }
        // a real message the fallback table leaves out
        const FUND_BURNER = { typeUrl: '/bze.burner.MsgFundBurner', value: {} }
        const fill = (entries: number) => ({ typeUrl: '/bze.tradebin.MsgFillOrders', value: { orders: Array.from({ length: entries }, () => ({})) } })
        const swap = (hops: number) => ({ typeUrl: '/bze.tradebin.MsgMultiSwap', value: { routes: Array.from({ length: hops }, (_, i) => `pool-${i}`) } })

        const feeFor = async (msgs: { typeUrl: string; value: unknown }[]) => {
            const { result } = renderHook(() => useBZETx())
            await act(async () => { await result.current.tx(msgs, { toasts: false }) })
            expect(signAndBroadcastMock).toHaveBeenCalledTimes(1)
            return signAndBroadcastMock.mock.calls[0][2] as { amount: { denom: string; amount: string }[]; gas: string }
        }
        // The native fee the table gives a spec, with the simulation's margin.
        const nativeFor = (spec: TxSpec, gasPrice = CHAIN_GAS_PRICE) => computeNativeGasFee(estimateGasUsed(spec), gasPrice, getGasMultiplier())
        // The pre-submit estimate runs the same table and fee math, so it is the fee the fallback must send.
        const estimateFor = (spec: TxSpec, txFeeDenom: string) => estimateGasFee({
            spec,
            nativeDenom: 'ubze',
            txFeeDenom,
            gasPrice: CHAIN_GAS_PRICE,
            gasMultiplier: getGasMultiplier(),
            foreignFeeSlippage: getForeignFeeSlippage(),
            pool: txFeeDenom === 'ubze' ? undefined : pool as LiquidityPoolSDKType,
            minNativeLiquidity: 0,
        })

        beforeEach(() => {
            simulateMock.mockRejectedValue(new Error('rpc unreachable'))
        })

        it('prices a send from the measured gas table', async () => {
            const fee = await feeFor([SEND])

            const expected = nativeFor('send')
            expect(fee.gas).toBe(expected.gas.toFixed(0))
            expect(fee.amount).toEqual([{ denom: 'ubze', amount: expected.amount.toFixed(0) }])
        })

        it('gives exit-staking enough gas for the chain\'s 1M extra', async () => {
            const fee = await feeFor([EXIT_STAKING])

            expect(Number(fee.gas)).toBeGreaterThanOrEqual(1_200_000)
            expect(fee.gas).toBe(nativeFor('exit-staking').gas.toFixed(0))
        })

        it('sends 2,000,000 gas, without a margin, for a message missing from the table', async () => {
            const fee = await feeFor([FUND_BURNER])

            expect(fee.gas).toBe('2000000')
            expect(fee.amount).toEqual([{ denom: 'ubze', amount: '20000' }]) // 2,000,000 × 0.01
        })

        it('prices a set-withdraw-address from the measured gas table', async () => {
            const fee = await feeFor([SET_WITHDRAW_ADDRESS])

            const expected = computeNativeGasFee(GAS_ESTIMATES['set-withdraw-address'].base, CHAIN_GAS_PRICE, getGasMultiplier())
            expect(fee.gas).toBe(expected.gas.toFixed(0))
            expect(fee.amount).toEqual([{ denom: 'ubze', amount: expected.amount.toFixed(0) }])
        })

        it('prices a governance vote from the measured gas table', async () => {
            const fee = await feeFor([VOTE])

            const expected = computeNativeGasFee(GAS_ESTIMATES.vote.base, CHAIN_GAS_PRICE, getGasMultiplier())
            expect(fee.gas).toBe(expected.gas.toFixed(0))
            expect(fee.amount).toEqual([{ denom: 'ubze', amount: expected.amount.toFixed(0) }])
        })

        it('sends the flat 2,000,000 gas for a multi-send, whatever its destinations', async () => {
            const fee = await feeFor([MULTI_SEND])

            expect(fee.gas).toBe('2000000')
        })

        it('sends 2,000,000 gas for the whole tx when one of its messages is missing from the table', async () => {
            const fee = await feeFor([SEND, FUND_BURNER])

            expect(fee.gas).toBe('2000000')
        })

        it('sums the messages of a multi-message tx', async () => {
            const fee = await feeFor([SEND, CANCEL_ORDER])

            const expected = computeNativeGasFee(GAS_ESTIMATES.send.base + GAS_ESTIMATES['cancel-order'].base, CHAIN_GAS_PRICE, getGasMultiplier())
            expect(fee.gas).toBe(expected.gas.toFixed(0))
        })

        it('counts the entries of a fill', async () => {
            const fee = await feeFor([fill(5)])

            const profile = GAS_ESTIMATES['fill-orders']
            const expected = computeNativeGasFee(profile.base + 4 * (profile.perItem ?? 0), CHAIN_GAS_PRICE, getGasMultiplier())
            expect(fee.gas).toBe(expected.gas.toFixed(0))
            expect(Number(fee.gas)).toBeGreaterThan(Number(nativeFor('fill-orders').gas))
        })

        it('counts the hops of a swap route', async () => {
            const fee = await feeFor([swap(2)])

            expect(fee.gas).toBe(nativeFor({ kind: 'swap', count: 2 }).gas.toFixed(0))
        })

        it('counts reward claims as the forms do: one spec, one item per message', async () => {
            const fee = await feeFor([WITHDRAW_REWARD, WITHDRAW_REWARD, WITHDRAW_REWARD])

            expect(fee.gas).toBe(nativeFor({ kind: 'withdraw-delegator-reward', count: 3 }).gas.toFixed(0))
        })

        it('pays in the settings fee token when it is valid', async () => {
            settings.feeDenom = 'uusdc'
            getDenomsPoolMock.mockReturnValue(pool)

            const fee = await feeFor([SEND])

            const estimate = estimateFor('send', 'uusdc')
            expect(estimate.isNative).toBe(false)
            expect(fee.gas).toBe(estimate.gas.toFixed(0))
            expect(fee.amount).toEqual([{ denom: 'uusdc', amount: estimate.amount.toFixed(0) }])
        })

        it('adds the module fee swap gas for a swap paid in the fee token', async () => {
            settings.feeDenom = 'uusdc'
            getDenomsPoolMock.mockReturnValue(pool)

            const fee = await feeFor([swap(1)])

            const estimate = estimateFor({ kind: 'swap', count: 1 }, 'uusdc')
            expect(fee.gas).toBe(estimate.gas.toFixed(0))
            expect(fee.amount).toEqual([{ denom: 'uusdc', amount: estimate.amount.toFixed(0) }])
            expect(Number(fee.gas)).toBeGreaterThan(Number(nativeFor({ kind: 'swap', count: 1 }).gas))
        })

        it('prices the flat 2,000,000 gas in the fee token too', async () => {
            settings.feeDenom = 'uusdc'
            getDenomsPoolMock.mockReturnValue(pool)

            const fee = await feeFor([FUND_BURNER])

            const expected = computeForeignGasFee(new BigNumber(2_000_000), CHAIN_GAS_PRICE, getForeignFeeSlippage(), pool as LiquidityPoolSDKType, 'ubze')
            expect(fee.gas).toBe('2000000')
            expect(fee.amount).toEqual([{ denom: 'uusdc', amount: expected?.amount.toFixed(0) }])
        })

        it('pays in the native denom when the fee token lost its liquidity', async () => {
            settings.feeDenom = 'uusdc'
            getDenomsPoolMock.mockReturnValue(pool)
            isValidFeeDenomMock.mockReturnValue(false)

            const fee = await feeFor([SEND])

            expect(fee.amount).toEqual([{ denom: 'ubze', amount: nativeFor('send').amount.toFixed(0) }])
        })

        it('pays in the native denom when the fee token has no pool', async () => {
            settings.feeDenom = 'uusdc'

            const fee = await feeFor([SEND])

            expect(fee.gas).toBe(nativeFor('send').gas.toFixed(0))
            expect(fee.amount).toEqual([{ denom: 'ubze', amount: nativeFor('send').amount.toFixed(0) }])
        })

        it('still sends a fee at the env gas price in the native denom when the params query throws', async () => {
            settings.feeDenom = 'uusdc'
            getDenomsPoolMock.mockReturnValue(pool)
            txFeeParamsMock.mockRejectedValue(new Error('rest unreachable'))

            const fee = await feeFor([SEND])

            const expected = nativeFor('send', getGasPrice())
            expect(fee.gas).toBe(expected.gas.toFixed(0))
            expect(fee.amount).toEqual([{ denom: 'ubze', amount: expected.amount.toFixed(0) }])
        })

        it('still sends a fee at the env gas price in the native denom when the denom config read throws', async () => {
            settings.feeDenom = 'uusdc'
            getDenomsPoolMock.mockReturnValue(pool)
            denomConfigMock.mockRejectedValue(new Error('rest unreachable'))

            const fee = await feeFor([FUND_BURNER])

            expect(fee.gas).toBe('2000000')
            expect(fee.amount).toEqual([{ denom: 'ubze', amount: computeNativeGasFee(2_000_000, getGasPrice(), 1).amount.toFixed(0) }])
        })

        it('still aborts with abortOnSimulationError, without pricing a fallback', async () => {
            const onFailure = vi.fn()
            const { result } = renderHook(() => useBZETx())

            let ok = true
            await act(async () => { ok = await result.current.tx([EXIT_STAKING], { abortOnSimulationError: true, onFailure }) })

            expect(ok).toBe(false)
            expect(signAndBroadcastMock).not.toHaveBeenCalled()
            expect(onFailure).toHaveBeenCalledWith(expect.any(String), { stage: 'prepare', rawLog: 'rpc unreachable' })
        })
    })

    // Forms reserve the pre-submit estimate on MAX and warn with it, so for the same gas it must
    // be exactly the fee the tx is sent with, in either denom.
    describe('matches the pre-submit estimate', () => {
        const estimateFor = (txFeeDenom: string, gasSurcharge?: number) => estimateGasFee({
            spec: 'send',
            nativeDenom: 'ubze',
            txFeeDenom,
            gasPrice: CHAIN_GAS_PRICE,
            gasMultiplier: getGasMultiplier(),
            foreignFeeSlippage: getForeignFeeSlippage(),
            pool: txFeeDenom === 'ubze' ? undefined : pool as LiquidityPoolSDKType,
            minNativeLiquidity: 0,
            gasSurcharge,
        })

        beforeEach(() => {
            simulateMock.mockResolvedValue({ gasInfo: { gasUsed: BigInt(GAS_ESTIMATES.send.base), gasWanted: BigInt(0) } })
        })

        it('in the native denom', async () => {
            const estimate = estimateFor('ubze')

            const fee = await sentFee()

            expect(fee.gas).toBe(estimate.gas.toFixed(0))
            expect(fee.amount).toEqual([{ denom: 'ubze', amount: estimate.amount.toFixed(0) }])
        })

        it('in another token', async () => {
            settings.feeDenom = 'uusdc'
            getDenomsPoolMock.mockReturnValue(pool)
            const estimate = estimateFor('uusdc')

            const fee = await sentFee()

            expect(estimate.isNative).toBe(false)
            expect(fee.gas).toBe(estimate.gas.toFixed(0))
            expect(fee.amount).toEqual([{ denom: 'uusdc', amount: estimate.amount.toFixed(0) }])
        })

        it('in another token with a gas surcharge (both add the same 30,000 gas)', async () => {
            settings.feeDenom = 'uusdc'
            getDenomsPoolMock.mockReturnValue(pool)
            denomConfigMock.mockResolvedValue({ gasSurcharge: new BigNumber(0.5), transferFee: new BigNumber(0) })
            const estimate = estimateFor('uusdc', 0.5)

            const fee = await sentFee()

            expect(estimate.isNative).toBe(false)
            expect(estimate.gas.toNumber()).toBe(211_200)                 // ceil((146000 + 30000) × 1.2)
            expect(fee.gas).toBe(estimate.gas.toFixed(0))
            expect(fee.amount).toEqual([{ denom: 'uusdc', amount: estimate.amount.toFixed(0) }])
        })
    })
})

describe('useTx sign mode', () => {
    const TX_HASH = new Uint8Array(32).fill(0xab)
    // The fee the wallet puts in place of the requested one, as BeePocket does when ours cannot be paid.
    const WALLET_FEE = { amount: [{ denom: 'ubze', amount: '4321' }], gasLimit: BigInt(123_456) }

    // A connected interchain-kit wallet: the ChainWalletStore useChain() hands out, over a cosmos
    // wallet whose signDirect answers like the extension (the request's body, its own authInfo).
    const connectWallet = (name: string) => {
        const cosmosWallet = {
            getOfflineSigner: vi.fn(async () => ({
                getAccounts: async () => [{ address: 'addr1', pubkey: new Uint8Array(33).fill(2), algo: 'secp256k1' }],
                signDirect: (signer: string, doc: { authInfoBytes: Uint8Array }) => cosmosWallet.signDirect('bzetestnet-3', signer, doc),
            })),
            signDirect: vi.fn(async (_chainId: string, _signer: string, doc: { authInfoBytes: Uint8Array }) => {
                const authInfo = AuthInfo.decode(doc.authInfoBytes)
                const authInfoBytes = AuthInfo.encode({ ...authInfo, fee: { ...authInfo.fee!, ...WALLET_FEE } }).finish()
                return {
                    signed: { ...doc, authInfoBytes },
                    signature: { pub_key: { type: 'tendermint/PubKeySecp256k1', value: '' }, signature: btoa('s'.repeat(64)) },
                }
            }),
            signAmino: vi.fn(async () => { throw new Error('Not supported by BeePocket') }),
        }
        connected.wallet = { info: { name }, getWalletOfType: () => cosmosWallet }
        return cosmosWallet
    }

    const broadcastTx = () => {
        expect(queryClient.broadcastTxSync).toHaveBeenCalledTimes(1)
        return TxRaw.decode(queryClient.broadcastTxSync.mock.calls[0][0].tx)
    }

    beforeEach(() => {
        Object.values(toastMock).forEach(m => m.mockClear())
        signAndBroadcastMock.mockReset().mockResolvedValue({
            transactionHash: 'HASH',
            wait: async () => ({ code: 0, txhash: 'HASH', height: 10, events: [] }),
        })
        simulateMock.mockReset()
        txFeeParamsMock.mockReset()
        getDenomsPoolMock.mockReset().mockReturnValue(undefined)
        settings.feeDenom = 'ubze'
        queryClient.getBaseAccount.mockReset().mockResolvedValue({ accountNumber: BigInt(5), sequence: BigInt(3) })
        queryClient.broadcastTxSync.mockReset().mockResolvedValue({ code: 0, hash: TX_HASH })
        queryClient.getTx.mockReset().mockResolvedValue({ height: 10, hash: TX_HASH, txResult: { code: 0, events: [] } })
    })

    // One message per flow the five dapps sign: send, order book, swap, liquidity, staking,
    // governance, burner, token factory, rewards and an IBC transfer.
    it.each([
        '/cosmos.bank.v1beta1.MsgSend',
        '/bze.tradebin.MsgCreateOrder',
        '/bze.tradebin.MsgCancelOrder',
        '/bze.tradebin.MsgMultiSwap',
        '/bze.tradebin.MsgAddLiquidity',
        '/cosmos.staking.v1beta1.MsgDelegate',
        '/cosmos.gov.v1.MsgVote',
        '/bze.burner.MsgFundBurner',
        '/bze.tokenfactory.MsgCreateDenom',
        '/bze.rewards.MsgJoinStaking',
        '/ibc.applications.transfer.v1.MsgTransfer',
    ])('BeePocket signs %s in direct mode and never in amino', async (typeUrl) => {
        const beePocket = connectWallet('beepocket-extension')
        const { result } = renderHook(() => useBZETx())

        let ok = false
        await act(async () => { ok = await result.current.tx([{ typeUrl, value: {} }], { fee: FEE, toasts: false }) })

        expect(ok).toBe(true)
        expect(beePocket.getOfflineSigner).toHaveBeenCalledWith('bzetestnet-3', 'direct')
        expect(beePocket.signDirect).toHaveBeenCalledTimes(1)
        expect(beePocket.signAmino).not.toHaveBeenCalled()
        expect(signAndBroadcastMock).not.toHaveBeenCalled()
        expect(TxBody.decode(broadcastTx().bodyBytes).messages.map(m => m.typeUrl)).toEqual([typeUrl])
    })

    // BeePocket replaces our fee when it cannot be paid; the tx must carry the one it signed.
    it('BeePocket broadcasts the authInfo it returned, with the fee it signed, not the requested one', async () => {
        connectWallet('beepocket-extension')
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { fee: FEE, toasts: false }) })

        const fee = AuthInfo.decode(broadcastTx().authInfoBytes).fee!
        expect(fee.amount).toEqual(WALLET_FEE.amount)
        expect(fee.gasLimit).toBe(WALLET_FEE.gasLimit)
        expect(fee.amount).not.toEqual(FEE.amount)
    })

    // Regression: BeePocket used to get an empty fee on every tx and picked its own (BZE first),
    // so the fee token from the settings never reached it.
    it('BeePocket gets our simulated fee in the settings fee token', async () => {
        settings.feeDenom = 'uusdc'
        // 1M BZE : 10k USDC → spot = 100 ubze per uusdc
        getDenomsPoolMock.mockReturnValue({ base: 'ubze', quote: 'uusdc', fee: '0.003', reserve_base: '1000000000000', reserve_quote: '10000000000' })
        simulateMock.mockResolvedValue({ gasInfo: { gasUsed: BigInt(123_410), gasWanted: BigInt(0) } })
        txFeeParamsMock.mockResolvedValue({ validatorMinGasFee: { denom: 'ubze', amount: '0.01' }, blockedIbcInbound: [] })
        const beePocket = connectWallet('beepocket-extension')
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { toasts: false }) })

        expect(simulateMock).toHaveBeenCalledTimes(1)
        // The raw offline signer, never the wrapper that asks the wallet to set its own fee.
        expect(beePocket.signDirect).toHaveBeenCalledWith('bzetestnet-3', 'addr1', expect.anything())
        const requested = AuthInfo.decode(beePocket.signDirect.mock.calls[0][2].authInfoBytes).fee!
        expect(requested.amount).toEqual([{ denom: 'uusdc', amount: '17' }])   // see the simulateFee tests
        expect(requested.gasLimit).toBe(BigInt(148_092))
    })

    it('BeePocket gets the fee passed in the options', async () => {
        const beePocket = connectWallet('beepocket-extension')
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { fee: FEE, toasts: false }) })

        const requested = AuthInfo.decode(beePocket.signDirect.mock.calls[0][2].authInfoBytes).fee!
        expect(requested.amount).toEqual(FEE.amount)
        expect(requested.gasLimit).toBe(BigInt(FEE.gas))
    })

    it('BeePocket sets its own fee with letWalletSetFee: no simulation, an empty fee amount in the request', async () => {
        const beePocket = connectWallet('beepocket-extension')
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { letWalletSetFee: true, toasts: false }) })

        expect(simulateMock).not.toHaveBeenCalled()
        expect(beePocket.signDirect).toHaveBeenCalledWith('bzetestnet-3', 'addr1', expect.anything(), { preferNoSetFee: false })
        const requested = AuthInfo.decode(beePocket.signDirect.mock.calls[0][2].authInfoBytes).fee!
        expect(requested.amount).toEqual([])
    })

    it('BeePocket ignores a request for amino (useDirectSign: false)', async () => {
        const beePocket = connectWallet('beepocket-extension')
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { fee: FEE, useDirectSign: false, toasts: false }) })

        expect(beePocket.signDirect).toHaveBeenCalledTimes(1)
        expect(signAndBroadcastMock).not.toHaveBeenCalled()
    })

    it('Keplr keeps the amino signing client by default', async () => {
        const keplr = connectWallet('keplr-extension')
        const { result } = renderHook(() => useBZETx())

        let ok = false
        await act(async () => { ok = await result.current.tx([MSG], { fee: FEE, toasts: false }) })

        expect(ok).toBe(true)
        expect(signAndBroadcastMock).toHaveBeenCalledWith('addr1', [MSG], FEE, expect.any(String))
        expect(keplr.getOfflineSigner).not.toHaveBeenCalled()
        expect(queryClient.broadcastTxSync).not.toHaveBeenCalled()
    })

    it('Keplr signs direct with useDirectSign and sends the requested fee', async () => {
        const keplr = connectWallet('keplr-extension')
        const { result } = renderHook(() => useBZETx())

        await act(async () => { await result.current.tx([MSG], { fee: FEE, useDirectSign: true, toasts: false }) })

        expect(signAndBroadcastMock).not.toHaveBeenCalled()
        expect(keplr.getOfflineSigner).toHaveBeenCalledWith('bzetestnet-3', 'direct')
        // Without letWalletSetFee the request goes through the raw offline signer with our fee.
        const requested = AuthInfo.decode(keplr.signDirect.mock.calls[0][2].authInfoBytes).fee!
        expect(requested.amount).toEqual(FEE.amount)
        expect(requested.gasLimit).toBe(BigInt(FEE.gas))
    })
})

// x/circuit (BFE-381): a tx with a paused message type is refused before the fee simulation and
// the wallet, on the BZE chain only. Every other case must behave exactly as before.
describe('useTx paused messages guard', () => {
    const SWAP = { typeUrl: '/bze.tradebin.MsgMultiSwap', value: {} }
    const TRANSFER = { typeUrl: '/ibc.applications.transfer.v1.MsgTransfer', value: {} }
    const PAUSED_TEXT = 'This action is paused on BeeZee for now. Please try again later.'

    beforeEach(() => {
        Object.values(toastMock).forEach(m => m.mockClear())
        signAndBroadcastMock.mockReset().mockResolvedValue({
            transactionHash: 'HASH',
            wait: async () => ({ code: 0, txhash: 'HASH', height: 10, events: [] }),
        })
        simulateMock.mockReset().mockResolvedValue({ gasInfo: { gasUsed: BigInt(123_410), gasWanted: BigInt(0) } })
        txFeeParamsMock.mockReset().mockResolvedValue({ validatorMinGasFee: { denom: 'ubze', amount: '0.01' }, blockedIbcInbound: [] })
        getDenomsPoolMock.mockReset().mockReturnValue(undefined)
        denomConfigMock.mockReset().mockResolvedValue({ gasSurcharge: new BigNumber(0), transferFee: new BigNumber(0) })
        settings.feeDenom = 'ubze'
    })

    const run = async (hook: () => ReturnType<typeof useBZETx>, msgs: { typeUrl: string; value: object }[], options = {}) => {
        const { result } = renderHook(hook)
        let ok = true
        await act(async () => { ok = await result.current.tx(msgs, options) })
        return ok
    }

    it('refuses before simulating, signing or broadcasting when one of two messages is paused', async () => {
        disabledMock.mockResolvedValue([SWAP.typeUrl])

        const ok = await run(() => useBZETx(), [MSG, SWAP])

        expect(ok).toBe(false)
        expect(simulateMock).not.toHaveBeenCalled()
        expect(signAndBroadcastMock).not.toHaveBeenCalled()
        expect(toastMock.loading).not.toHaveBeenCalled()
        expect(toastMock.error).toHaveBeenCalledWith(TxStatus.Failed, PAUSED_TEXT)
    })

    it('refuses even when the caller passes a fixed fee', async () => {
        disabledMock.mockResolvedValue([MSG.typeUrl])

        const ok = await run(() => useBZETx(), [MSG], { fee: FEE })

        expect(ok).toBe(false)
        expect(signAndBroadcastMock).not.toHaveBeenCalled()
    })

    it('reports through onFailure at the prepare stage, without a toast, when toasts are off', async () => {
        disabledMock.mockResolvedValue([SWAP.typeUrl])
        const onFailure = vi.fn()

        const ok = await run(() => useBZETx(), [SWAP], { toasts: false, onFailure })

        expect(ok).toBe(false)
        expect(onFailure).toHaveBeenCalledWith(PAUSED_TEXT, { stage: 'prepare' })
        expect(toastMock.error).not.toHaveBeenCalled()
        expect(signAndBroadcastMock).not.toHaveBeenCalled()
    })

    it('lets the tx through unchanged when another message type is paused', async () => {
        disabledMock.mockResolvedValue(['/bze.tradebin.MsgCreateOrder'])

        const ok = await run(() => useBZETx(), [MSG], { fee: FEE })

        expect(ok).toBe(true)
        expect(signAndBroadcastMock).toHaveBeenCalledTimes(1)
        expect(toastMock.error).not.toHaveBeenCalled()
    })

    it('lets the tx through unchanged, simulating as before, when nothing is paused', async () => {
        disabledMock.mockResolvedValue([])

        const ok = await run(() => useBZETx(), [MSG])

        expect(ok).toBe(true)
        expect(simulateMock).toHaveBeenCalledTimes(1)
        expect(signAndBroadcastMock).toHaveBeenCalledTimes(1)
        expect(signAndBroadcastMock.mock.calls[0][2].gas).toBe('148092')
    })

    describe('when the list cannot be read', () => {
        afterEach(() => vi.unstubAllGlobals())

        it('fails open when the node answers 501 (v8.2.0)', async () => {
            const actual = await vi.importActual<typeof import('../query/circuit')>('../query/circuit')
            vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"code":12}', { status: 501 })))
            vi.spyOn(console, 'error').mockImplementation(() => {})
            disabledMock.mockImplementation(actual.getDisabledMessages)

            const ok = await run(() => useBZETx(), [SWAP], { fee: FEE })

            expect(ok).toBe(true)
            expect(signAndBroadcastMock).toHaveBeenCalledTimes(1)
        })

        it('fails open when the request fails', async () => {
            const actual = await vi.importActual<typeof import('../query/circuit')>('../query/circuit')
            vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')))
            vi.spyOn(console, 'error').mockImplementation(() => {})
            disabledMock.mockImplementation(actual.getDisabledMessages)

            const ok = await run(() => useBZETx(), [SWAP], { fee: FEE })

            expect(ok).toBe(true)
            expect(signAndBroadcastMock).toHaveBeenCalledTimes(1)
        })

        it('still signs once the 3 s wait on a node that never answers is over', async () => {
            vi.useFakeTimers()
            try {
                const actual = await vi.importActual<typeof import('../query/circuit')>('../query/circuit')
                vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})))
                vi.spyOn(console, 'error').mockImplementation(() => {})
                disabledMock.mockImplementation(actual.getDisabledMessages)
                const { result } = renderHook(() => useBZETx())

                let ok: boolean | undefined
                const running = act(async () => { ok = await result.current.tx([SWAP], { fee: FEE }) })
                await act(async () => { await vi.advanceTimersByTimeAsync(2_900) })
                expect(signAndBroadcastMock).not.toHaveBeenCalled()

                await act(async () => { await vi.advanceTimersByTimeAsync(200) })
                await running

                expect(ok).toBe(true)
                expect(signAndBroadcastMock).toHaveBeenCalledTimes(1)
            } finally {
                vi.useRealTimers()
            }
        })

        it('fails open when the reader itself throws', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {})
            disabledMock.mockRejectedValue(new Error('boom'))

            const ok = await run(() => useBZETx(), [SWAP], { fee: FEE })

            expect(ok).toBe(true)
            expect(signAndBroadcastMock).toHaveBeenCalledTimes(1)
        })
    })

    describe('on a counterparty chain', () => {
        it('still simulates and signs MsgTransfer while the BZE hook refuses the same tx', async () => {
            disabledMock.mockResolvedValue([TRANSFER.typeUrl])

            const foreign = await run(() => useIBCTx('osmosis'), [TRANSFER])

            expect(foreign).toBe(true)
            expect(disabledMock).not.toHaveBeenCalled()
            expect(simulateMock).toHaveBeenCalledTimes(1)
            expect(signAndBroadcastMock).toHaveBeenCalledTimes(1)

            signAndBroadcastMock.mockClear()
            simulateMock.mockClear()
            const bze = await run(() => useBZETx(), [TRANSFER])

            expect(bze).toBe(false)
            expect(simulateMock).not.toHaveBeenCalled()
            expect(signAndBroadcastMock).not.toHaveBeenCalled()
        })
    })
})
