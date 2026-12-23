import { describe, it, expect } from 'vitest'
import BigNumber from 'bignumber.js'
import { LiquidityPoolSDKType } from '@bze/bzejs/bze/tradebin/store'
import {
    FALLBACK_DEFAULT_GAS,
    FEE_SWAP_GAS,
    GAS_ESTIMATES,
    SURCHARGE_SPLIT_GAS,
    TxKind,
    addSurchargeSplitGas,
    canAffordTx,
    computeForeignGasFee,
    computeNativeGasFee,
    estimateGasFee,
    estimateGasUsed,
    fallbackTxSpec,
    maxSpendableAmount,
    resolveGasPrice,
} from './gas_fee'

const NATIVE = 'ubze'
const USDC = 'uusdc'
const MIN_LIQUIDITY = '100000000000'

// What the ante handler requires for a gas limit paid in the native denom: ceil(gas × minGasPrice).
const chainNativeRequirement = (gas: BigNumber, gasPrice: number) =>
    gas.multipliedBy(gasPrice).integerValue(BigNumber.ROUND_CEIL)

// What the ante handler requires for a gas limit paid in the pool's other token:
// ceil(gas × minGasPrice / spot), spot = nativeReserve / foreignReserve.
const chainForeignRequirement = (gas: BigNumber, gasPrice: number, p: LiquidityPoolSDKType) => {
    const spot = new BigNumber(p.reserve_base).dividedBy(p.reserve_quote)
    return gas.multipliedBy(gasPrice).dividedBy(spot).integerValue(BigNumber.ROUND_CEIL)
}

// 1M BZE : 10k USDC pool → 1 BZE ≈ 0.01 USDC, 0.3 % swap fee
const pool = {
    base: NATIVE,
    quote: USDC,
    fee: '0.003',
    reserve_base: '1000000000000',
    reserve_quote: '10000000000',
} as LiquidityPoolSDKType

// The chain's validator_min_gas_fee (0.01 ubze/gas on mainnet) with the env defaults useTx
// applies for the gas margin and the foreign fee slippage (constants/chain.ts).
const CHAIN_GAS_PRICE = 0.01
const env = {
    gasPrice: CHAIN_GAS_PRICE,
    gasMultiplier: 1.2,
    foreignFeeSlippage: 1.1,
    minNativeLiquidity: MIN_LIQUIDITY,
    nativeDenom: NATIVE,
}

describe('GAS_ESTIMATES', () => {
    it('has a positive base for every kind', () => {
        (Object.keys(GAS_ESTIMATES) as TxKind[]).forEach(kind => {
            expect(GAS_ESTIMATES[kind].base).toBeGreaterThan(0)
            if (GAS_ESTIMATES[kind].perItem !== undefined) {
                expect(GAS_ESTIMATES[kind].perItem).toBeGreaterThan(0)
            }
        })
    })

    // Highest gas_used measured on bzetestnet-3 (v8.3.0-rc1, 2026-11-25): every estimate must cover it.
    it('covers the gas measured on v8.3.0-rc1 for the order book and swaps', () => {
        const gas = (kind: TxKind, count?: number) => estimateGasUsed({ kind, count }).toNumber()
        expect(gas('create-order')).toBeGreaterThanOrEqual(207_574)   // maker
        expect(gas('create-order')).toBeGreaterThanOrEqual(196_898)   // taker, 1 fill
        expect(gas('cancel-order')).toBeGreaterThanOrEqual(96_486)
        expect(gas('fill-orders', 1)).toBeGreaterThanOrEqual(196_302)
        expect(gas('fill-orders', 3)).toBeGreaterThanOrEqual(405_072)
        expect(gas('fill-orders', 5)).toBeGreaterThanOrEqual(633_842)
        expect(gas('fill-orders', 10)).toBeGreaterThanOrEqual(1_293_267)
        expect(gas('swap', 1)).toBeGreaterThanOrEqual(182_853)
        expect(gas('swap', 2)).toBeGreaterThanOrEqual(226_326)
        expect(gas('swap', 3)).toBeGreaterThanOrEqual(318_000)        // known pre-upgrade 3-hop max
    })

    // Highest gas_used of the last 100 txs of each type on bzetestnet-3 (v8.3.0, 2026-12-13).
    it('covers the gas measured on bzetestnet-3 on 2026-12-13 and stays under 2x the testnet maximum', () => {
        const gas = (kind: TxKind, count?: number) => estimateGasUsed({ kind, count }).toNumber()
        const measured: Array<[TxKind, number]> = [
            ['send', 101_282], ['cancel-order', 96_486], ['add-liquidity', 169_519], ['remove-liquidity', 170_408],
            ['create-pool', 210_649], ['delegate', 185_696], ['undelegate', 222_239], ['redelegate', 281_827],
            ['fund-burner', 84_034], ['change-admin', 61_262], ['vote', 71_295], ['join-staking', 125_901],
            ['create-dao', 123_942], ['create-staking-reward', 136_206], ['update-staking-reward', 90_621],
        ]
        for (const [kind, max] of measured) {
            expect(gas(kind), kind).toBeGreaterThanOrEqual(max)
            expect(gas(kind), kind).toBeLessThanOrEqual(max * 2)
        }
        expect(gas('fill-orders', 3)).toBeGreaterThanOrEqual(518_907)
        expect(gas('fill-orders', 10)).toBeGreaterThanOrEqual(1_297_448)
        expect(gas('swap', 2)).toBeGreaterThanOrEqual(309_960)
        expect(gas('swap', 3)).toBeGreaterThanOrEqual(364_996)
    })

    it('covers the measured gas through estimateGasFee with the gas multiplier', () => {
        const maker = estimateGasFee({ ...env, spec: 'create-order', txFeeDenom: NATIVE })
        expect(maker.gas.toNumber()).toBeGreaterThanOrEqual(Math.ceil(207_574 * 1.2))
        const fill = estimateGasFee({ ...env, spec: { kind: 'fill-orders', count: 10 }, txFeeDenom: NATIVE })
        expect(fill.gas.toNumber()).toBeGreaterThanOrEqual(Math.ceil(1_293_267 * 1.2))
    })
})

describe('estimateGasUsed', () => {
    it('returns the base gas for a single message kind', () => {
        expect(estimateGasUsed('send').toNumber()).toBe(GAS_ESTIMATES.send.base)
        expect(estimateGasUsed({ kind: 'send' }).toNumber()).toBe(GAS_ESTIMATES.send.base)
    })

    it('sizes a cancel-unbonding tx by its message count', () => {
        expect(estimateGasUsed({ kind: 'cancel-unbonding-delegation' }).toNumber()).toBe(280_000)
        // 11 entries across 11 validators in one tx
        expect(estimateGasUsed({ kind: 'cancel-unbonding-delegation', count: 11 }).toNumber()).toBe(280_000 + 10 * 260_000)
    })

    it('estimates setting the rewards withdraw address', () => {
        expect(estimateGasUsed({ kind: 'set-withdraw-address' }).toNumber()).toBe(130_000)
    })

    it('estimates a governance vote', () => {
        expect(estimateGasUsed('vote').toNumber()).toBe(94_000)
    })

    it('adds perItem gas for every item after the first', () => {
        const { base, perItem } = GAS_ESTIMATES['fill-orders']
        expect(estimateGasUsed({ kind: 'fill-orders', count: 1 }).toNumber()).toBe(base)
        expect(estimateGasUsed({ kind: 'fill-orders', count: 4 }).toNumber()).toBe(base + perItem! * 3)
    })

    it('a multi-send adds perItem gas for every output after the first', () => {
        expect(estimateGasUsed({ kind: 'multi-send', count: 3 }).toNumber()).toBe(200_000 + 2 * 35_000)
    })

    it('ignores the count for kinds without perItem and treats bad counts as one', () => {
        expect(estimateGasUsed({ kind: 'send', count: 5 }).toNumber()).toBe(GAS_ESTIMATES.send.base)
        expect(estimateGasUsed({ kind: 'fill-orders', count: 0 }).toNumber()).toBe(GAS_ESTIMATES['fill-orders'].base)
        expect(estimateGasUsed({ kind: 'fill-orders', count: -2 }).toNumber()).toBe(GAS_ESTIMATES['fill-orders'].base)
    })

    it('sums the messages of a multi-message transaction', () => {
        const expected = GAS_ESTIMATES['create-denom'].base + GAS_ESTIMATES.mint.base + GAS_ESTIMATES['set-denom-metadata'].base
        expect(estimateGasUsed(['create-denom', 'mint', 'set-denom-metadata']).toNumber()).toBe(expected)
    })

    it('skips unknown kinds instead of throwing', () => {
        expect(estimateGasUsed('nope' as TxKind).toNumber()).toBe(0)
    })

    // The measured table was paid in ubze, so its module fees were captured without a swap; in
    // another token every captured module fee is swapped in the tx, which the simulation measures.
    it('adds the fee swap gas per captured module fee when the fee is paid in another token', () => {
        expect(estimateGasUsed('create-order', { foreignFee: true }).toNumber()).toBe(GAS_ESTIMATES['create-order'].base + FEE_SWAP_GAS)
        expect(estimateGasUsed('create-denom-reward-schedule', { foreignFee: true }).toNumber())
            .toBe(GAS_ESTIMATES['create-denom-reward-schedule'].base + 2 * FEE_SWAP_GAS)
        expect(estimateGasUsed({ kind: 'fill-orders', count: 3 }, { foreignFee: true }).toNumber())
            .toBe(GAS_ESTIMATES['fill-orders'].base + 2 * GAS_ESTIMATES['fill-orders'].perItem! + FEE_SWAP_GAS)
    })

    it('adds no fee swap gas in the native denom or for kinds without a module fee', () => {
        expect(estimateGasUsed('create-order').toNumber()).toBe(GAS_ESTIMATES['create-order'].base)
        expect(estimateGasUsed('create-order', { foreignFee: false }).toNumber()).toBe(GAS_ESTIMATES['create-order'].base)
        expect(estimateGasUsed('send', { foreignFee: true }).toNumber()).toBe(GAS_ESTIMATES.send.base)
    })

    it('marks every kind whose message captures a module fee', () => {
        const swapping = (Object.keys(GAS_ESTIMATES) as TxKind[]).filter(kind => GAS_ESTIMATES[kind].feeSwaps).sort()
        expect(swapping).toEqual([
            'create-dao', 'create-denom', 'create-denom-reward', 'create-denom-reward-schedule', 'create-market', 'create-order',
            'create-pool', 'create-staking-reward', 'create-trading-reward', 'distribute-denom-rewards', 'fill-orders', 'swap',
        ])
    })
})

describe('addSurchargeSplitGas', () => {
    it('is 30,000 gas', () => {
        expect(SURCHARGE_SPLIT_GAS).toBe(30_000)
    })

    it.each([0.5, '0.5', new BigNumber('0.000001'), 2])('adds it for a gas surcharge of %s', (surcharge) => {
        expect(addSurchargeSplitGas(82_773, surcharge).toNumber()).toBe(112_773)
    })

    it.each([0, '0', new BigNumber(0), undefined, -1, NaN, Infinity, 'abc'])('adds nothing for a gas surcharge of %s', (surcharge) => {
        expect(addSurchargeSplitGas(82_773, surcharge).toNumber()).toBe(82_773)
    })

    it('accepts the gas as a BigNumber or a string', () => {
        expect(addSurchargeSplitGas(new BigNumber(100), 1).toNumber()).toBe(30_100)
        expect(addSurchargeSplitGas('100', 1).toNumber()).toBe(30_100)
    })

    // The measured v8.3.0 bank send in a token with s = 0.5: simulated 82,773, used 108,090.
    it('lifts a small tx above what the chain uses once the margin is applied', () => {
        const gasLimit = computeNativeGasFee(addSurchargeSplitGas(82_773, 0.5), CHAIN_GAS_PRICE, 1.2).gas
        expect(gasLimit.toNumber()).toBe(Math.ceil((82_773 + 30_000) * 1.2))
        expect(gasLimit.gt(108_090)).toBe(true)
        expect(computeNativeGasFee(82_773, CHAIN_GAS_PRICE, 1.2).gas.lt(108_090)).toBe(true)
    })
})

describe('resolveGasPrice', () => {
    it('uses the chain param when it is in the native denom and positive', () => {
        expect(resolveGasPrice({ denom: NATIVE, amount: '0.05' }, NATIVE, 0.02)).toBe(0.05)
    })

    it('falls back for a missing param, another denom, zero or garbage', () => {
        expect(resolveGasPrice(undefined, NATIVE, 0.02)).toBe(0.02)
        expect(resolveGasPrice({ denom: USDC, amount: '0.05' }, NATIVE, 0.02)).toBe(0.02)
        expect(resolveGasPrice({ denom: NATIVE, amount: '0' }, NATIVE, 0.02)).toBe(0.02)
        expect(resolveGasPrice({ denom: NATIVE, amount: 'abc' }, NATIVE, 0.02)).toBe(0.02)
    })
})

describe('computeNativeGasFee', () => {
    it('rounds the gas limit up, then the fee up: fee = ceil(gas × price)', () => {
        // 3 gas × 1.5 = 4.5 → 5 gas; 5 × 0.3 = 1.5 → 2 ubze
        const fee = computeNativeGasFee(3, 0.3, 1.5)
        expect(fee.gas.toNumber()).toBe(5)
        expect(fee.amount.toNumber()).toBe(2)
    })

    // Regression: the fee was rounded half-up, one ubze short of the chain's ceil whenever
    // gas × price ended in .01–.49 — at the real 0.01 price, every gas limit ending in 01..49.
    it('never sends a fee below ceil(gas × 0.01): simulated 123410 gas → 185115 gas → 1852 ubze', () => {
        const fee = computeNativeGasFee(123_410, CHAIN_GAS_PRICE, 1.5)
        expect(fee.gas.toNumber()).toBe(185_115)
        expect(fee.amount.toNumber()).toBe(1852)
        expect(fee.amount.gte(chainNativeRequirement(fee.gas, CHAIN_GAS_PRICE))).toBe(true)
    })

    it('satisfies the chain rule for every gas limit remainder', () => {
        for (let gasUsed = 100_000; gasUsed < 100_100; gasUsed++) {
            const fee = computeNativeGasFee(gasUsed, CHAIN_GAS_PRICE, 1.5)
            expect(fee.gas.mod(1).isZero()).toBe(true)
            expect(fee.amount.gte(chainNativeRequirement(fee.gas, CHAIN_GAS_PRICE))).toBe(true)
        }
    })

    it('rounds a fractional gas limit up before pricing it', () => {
        // 123411 × 1.5 = 185116.5 → 185117 gas → 1851.17 → 1852 ubze
        const fee = computeNativeGasFee(123_411, CHAIN_GAS_PRICE, 1.5)
        expect(fee.gas.toNumber()).toBe(185_117)
        expect(fee.amount.toNumber()).toBe(1852)
    })
})

describe('computeForeignGasFee', () => {
    // ceil(123410 × 1.2)
    const nativeGas = new BigNumber(148_092)

    // The gas limit is the native one: the simulation already ran with the fee in this token, so a
    // second margin (the old non-native ×1.5) only overcharged.
    it('keeps the native gas limit and prices it at the spot ratio, with the slippage buffer', () => {
        const fee = computeForeignGasFee(nativeGas, CHAIN_GAS_PRICE, 1.1, pool, NATIVE)!
        expect(fee.gas.toNumber()).toBe(148_092)
        expect(fee.nativeAmount.toNumber()).toBe(1481)           // ceil(148092 × 0.01)
        // 1481 ubze at 0.01 USDC/BZE = 14.81 uusdc × 1.1 = 16.291 → 17
        expect(fee.amount.toNumber()).toBe(17)
    })

    // The chain requires ceil(gas × minGasPrice / spot × (1 + s)) (txfeecollector ante handler);
    // here gas 148092 × 0.01 = 1480.92 native, spot 0.01 uusdc per ubze → 14.8092 uusdc at s = 0.
    it.each([
        [0, 15],     // ceil(14.8092)
        [0.5, 23],   // ceil(14.8092 × 1.5 = 22.2138)
        [2, 45],     // ceil(14.8092 × 3 = 44.4276)
    ])('covers the chain fee with a gas surcharge of %s', (surcharge, chainRequired) => {
        const fee = computeForeignGasFee(nativeGas, CHAIN_GAS_PRICE, 1, pool, NATIVE, surcharge)!
        expect(fee.amount.toNumber()).toBeGreaterThanOrEqual(chainRequired)
        const withSlippage = computeForeignGasFee(nativeGas, CHAIN_GAS_PRICE, 1.1, pool, NATIVE, surcharge)!
        expect(withSlippage.amount.toNumber()).toBeGreaterThanOrEqual(chainRequired)
    })

    it('keeps the surcharge separate from the slippage buffer', () => {
        // 14.81 × (1 + 0.5) × 1.1 = 24.4365 → 25, not 14.81 × 1.6 = 23.696 → 24
        const fee = computeForeignGasFee(nativeGas, CHAIN_GAS_PRICE, 1.1, pool, NATIVE, 0.5)!
        expect(fee.amount.toNumber()).toBe(25)
    })

    it('is identical to the surcharge-free fee when the surcharge is 0 or omitted', () => {
        const plain = computeForeignGasFee(nativeGas, CHAIN_GAS_PRICE, 1.1, pool, NATIVE)!
        const zero = computeForeignGasFee(nativeGas, CHAIN_GAS_PRICE, 1.1, pool, NATIVE, new BigNumber(0))!
        expect(zero).toEqual(plain)
        expect(plain.amount.toNumber()).toBe(17)
    })

    it('is the native fee for that gas limit at spot, times the slippage buffer', () => {
        const native = computeNativeGasFee(123_410, CHAIN_GAS_PRICE, 1.2)
        const fee = computeForeignGasFee(native.gas, CHAIN_GAS_PRICE, 1.1, pool, NATIVE)!
        expect(fee.nativeAmount.eq(native.amount)).toBe(true)
        const spotAmount = native.amount.multipliedBy(pool.reserve_quote).dividedBy(pool.reserve_base)
        expect(fee.amount.eq(spotAmount.multipliedBy(1.1).integerValue(BigNumber.ROUND_CEIL))).toBe(true)
    })

    // Regression: the foreign amount was once converted from the *pre-multiplier* native fee, so it
    // fell short of the chain's requirement for the gas limit actually sent.
    it('covers ceil(gasLimit × 0.01 / spot) for the gas limit it returns', () => {
        const fee = computeForeignGasFee(nativeGas, CHAIN_GAS_PRICE, 1.1, pool, NATIVE)!
        expect(fee.amount.gte(chainForeignRequirement(fee.gas, CHAIN_GAS_PRICE, pool))).toBe(true)
        // Without the buffer the raw spot conversion still meets the rule.
        const noBuffer = computeForeignGasFee(nativeGas, CHAIN_GAS_PRICE, 1, pool, NATIVE)!
        expect(noBuffer.amount.gte(chainForeignRequirement(noBuffer.gas, CHAIN_GAS_PRICE, pool))).toBe(true)
    })

    it('works when the native denom is the pool quote', () => {
        const flipped = { ...pool, base: USDC, quote: NATIVE, reserve_base: pool.reserve_quote, reserve_quote: pool.reserve_base } as LiquidityPoolSDKType
        const fee = computeForeignGasFee(nativeGas, CHAIN_GAS_PRICE, 1.1, flipped, NATIVE)!
        expect(fee.amount.toNumber()).toBe(17)
    })

    it('is at least one unit of the foreign token', () => {
        const fee = computeForeignGasFee(new BigNumber(10), CHAIN_GAS_PRICE, 1.1, pool, NATIVE)!
        expect(fee.amount.toNumber()).toBe(1)
    })

    it('is undefined for a pool that cannot price the fee', () => {
        const empty = { ...pool, reserve_base: '0', reserve_quote: '0' } as LiquidityPoolSDKType
        expect(computeForeignGasFee(nativeGas, CHAIN_GAS_PRICE, 1.1, empty, NATIVE)).toBeUndefined()
    })
})

describe('estimateGasFee', () => {
    it('mirrors useTx.simulateFee for a native fee: ceil(ceil(gas × multiplier) × price)', () => {
        const result = estimateGasFee({ ...env, spec: 'send', txFeeDenom: NATIVE })
        const expected = computeNativeGasFee(GAS_ESTIMATES.send.base, CHAIN_GAS_PRICE, 1.2)
        expect(result.gas.toNumber()).toBe(175_200)               // ceil(146000 × 1.2)
        expect(result.isNative).toBe(true)
        expect(result.denom).toBe(NATIVE)
        expect(result.gas.eq(expected.gas)).toBe(true)
        expect(result.amount.eq(expected.amount)).toBe(true)
        expect(result.nativeAmount.eq(result.amount)).toBe(true)
    })

    it('rounds the gas limit up and the native amount up like useTx', () => {
        // 3 gas × 1.5 = 4.5 → 5 gas; 5 × 0.3 = 1.5 → 2 ubze
        const result = estimateGasFee({ ...env, spec: 'send', txFeeDenom: NATIVE, gasMultiplier: 1.5, gasPrice: 0.3 })
        expect(result.gas.mod(1).isZero()).toBe(true)
        expect(result.amount.mod(1).isZero()).toBe(true)
        expect(result.amount.gte(chainNativeRequirement(result.gas, 0.3))).toBe(true)
    })

    it('converts through the pool with slippage, at the same gas limit as the native fee', () => {
        const result = estimateGasFee({ ...env, spec: 'send', txFeeDenom: USDC, pool })
        const native = estimateGasFee({ ...env, spec: 'send', txFeeDenom: NATIVE })
        const expected = computeForeignGasFee(native.gas, CHAIN_GAS_PRICE, 1.1, pool, NATIVE)!
        expect(result.gas.eq(native.gas)).toBe(true)
        expect(result.nativeAmount.eq(native.amount)).toBe(true)
        expect(result.amount.toNumber()).toBe(20)                 // 1752 ubze → 17.52 uusdc × 1.1 = 19.272 → 20
        expect(result.isNative).toBe(false)
        expect(result.denom).toBe(USDC)
        expect(result.gas.eq(expected.gas)).toBe(true)
        expect(result.nativeAmount.eq(expected.nativeAmount)).toBe(true)
        expect(result.amount.eq(expected.amount)).toBe(true)
        expect(result.amount.mod(1).isZero()).toBe(true)
    })

    it.each([0, 0.5, 2])('covers the chain fee with a gas surcharge of %s', (surcharge) => {
        const result = estimateGasFee({ ...env, spec: 'send', txFeeDenom: USDC, pool, gasSurcharge: surcharge })
        expect(result.amount.gte(chainForeignRequirement(result.gas, CHAIN_GAS_PRICE * (1 + surcharge), pool))).toBe(true)
    })

    it('adds 30,000 gas before the margin in a token with a gas surcharge, and prices the fee on that limit', () => {
        const result = estimateGasFee({ ...env, spec: 'send', txFeeDenom: USDC, pool, gasSurcharge: 0.5 })
        expect(result.gas.toNumber()).toBe(211_200)               // ceil((146000 + 30000) × 1.2)
        expect(result.nativeAmount.toNumber()).toBe(2112)
        expect(result.amount.toNumber()).toBe(35)                 // 21.12 uusdc × 1.5 × 1.1 = 34.848 → 35
        expect(result.isNative).toBe(false)
    })

    it('adds the surcharge gas on top of the module fee swap, with one margin', () => {
        const result = estimateGasFee({ ...env, spec: 'create-order', txFeeDenom: USDC, pool, gasSurcharge: new BigNumber(2) })
        // ceil((290000 + 100000 + 30000) × 1.2)
        expect(result.gas.toNumber()).toBe(504_000)
    })

    it('adds no gas in a token without a gas surcharge', () => {
        const native = estimateGasFee({ ...env, spec: 'send', txFeeDenom: NATIVE })
        for (const gasSurcharge of [undefined, 0, '0', new BigNumber(0)]) {
            const result = estimateGasFee({ ...env, spec: 'send', txFeeDenom: USDC, pool, gasSurcharge })
            expect(result.gas.eq(native.gas)).toBe(true)
        }
    })

    it('adds no surcharge gas when the fee falls back to the native denom', () => {
        const noPool = estimateGasFee({ ...env, spec: 'send', txFeeDenom: USDC, gasSurcharge: 0.5 })
        const shallow = estimateGasFee({ ...env, spec: 'send', txFeeDenom: USDC, pool, minNativeLiquidity: pool.reserve_base, gasSurcharge: 0.5 })
        for (const result of [noPool, shallow]) {
            expect(result.isNative).toBe(true)
            expect(result.gas.toNumber()).toBe(175_200)            // ceil(146000 × 1.2)
        }
    })

    it('leaves a native fee alone whatever the surcharge', () => {
        const plain = estimateGasFee({ ...env, spec: 'send', txFeeDenom: NATIVE })
        const result = estimateGasFee({ ...env, spec: 'send', txFeeDenom: NATIVE, gasSurcharge: 2 })
        expect(result.amount.eq(plain.amount)).toBe(true)
        expect(result.gas.eq(plain.gas)).toBe(true)
    })

    it('adds the module fee swap to the gas limit in another token, with one margin', () => {
        const result = estimateGasFee({ ...env, spec: 'create-order', txFeeDenom: USDC, pool })
        // ceil((290000 + 100000) × 1.2)
        expect(result.gas.toNumber()).toBe(Math.ceil((GAS_ESTIMATES['create-order'].base + FEE_SWAP_GAS) * 1.2))
        expect(result.gas.toNumber()).toBe(468_000)
        expect(result.nativeAmount.toNumber()).toBe(4680)
        const native = estimateGasFee({ ...env, spec: 'create-order', txFeeDenom: NATIVE })
        expect(native.gas.toNumber()).toBe(348_000)               // ceil(290000 × 1.2), no swap in ubze
    })

    it('is exactly what useTx would send, and satisfies ceil(gasLimit × 0.01 / spot)', () => {
        const result = estimateGasFee({ ...env, spec: 'ibc-transfer', txFeeDenom: USDC, pool })
        expect(result.amount.gte(chainForeignRequirement(result.gas, CHAIN_GAS_PRICE, pool))).toBe(true)
        // The native fee the estimate reports is the one the returned gas limit needs.
        expect(result.nativeAmount.gte(chainNativeRequirement(result.gas, CHAIN_GAS_PRICE))).toBe(true)
    })

    it('falls back to the native fee without a pool, with a shallow pool, a foreign pool or when the token is BZE', () => {
        expect(estimateGasFee({ ...env, spec: 'send', txFeeDenom: USDC }).isNative).toBe(true)
        expect(estimateGasFee({ ...env, spec: 'send', txFeeDenom: USDC, pool, minNativeLiquidity: pool.reserve_base }).isNative).toBe(true)
        expect(estimateGasFee({ ...env, spec: 'send', txFeeDenom: 'uatom', pool }).isNative).toBe(true)
        expect(estimateGasFee({ ...env, spec: 'send', txFeeDenom: NATIVE, pool }).isNative).toBe(true)
        expect(estimateGasFee({ ...env, spec: 'send', txFeeDenom: '', pool }).isNative).toBe(true)
    })

    it('scales with the item count', () => {
        const one = estimateGasFee({ ...env, spec: { kind: 'withdraw-delegator-reward', count: 1 }, txFeeDenom: NATIVE })
        const five = estimateGasFee({ ...env, spec: { kind: 'withdraw-delegator-reward', count: 5 }, txFeeDenom: NATIVE })
        expect(five.amount.gt(one.amount)).toBe(true)
    })
})

describe('maxSpendableAmount', () => {
    const gasFee = { denom: NATIVE, amount: new BigNumber(4500) }

    it('leaves the gas fee behind when the denom is the fee denom', () => {
        expect(maxSpendableAmount('1000000', NATIVE, gasFee).toString()).toBe('995500')
    })

    it('fills the full balance for any other denom', () => {
        expect(maxSpendableAmount('1000000', USDC, gasFee).toString()).toBe('1000000')
    })

    it('fills the full balance when no gas fee is known', () => {
        expect(maxSpendableAmount('1000000', NATIVE).toString()).toBe('1000000')
    })

    it('floors at zero when the balance does not cover the gas', () => {
        expect(maxSpendableAmount('4500', NATIVE, gasFee).toString()).toBe('0')
        expect(maxSpendableAmount('100', NATIVE, gasFee).toString()).toBe('0')
    })

    it('is zero for empty, negative or NaN balances', () => {
        expect(maxSpendableAmount('0', NATIVE, gasFee).toString()).toBe('0')
        expect(maxSpendableAmount('-5', USDC, gasFee).toString()).toBe('0')
        expect(maxSpendableAmount('abc', USDC, gasFee).toString()).toBe('0')
    })

    // 0.1 BZE taker fee, paid in BZE (the fee token, or the fallback when it is short).
    const takerFee = { denom: NATIVE, amount: '100000' }

    it('also leaves the module fee behind when it is paid in the same denom', () => {
        expect(maxSpendableAmount('1000000', NATIVE, gasFee, takerFee).toString()).toBe('895500')
    })

    it('leaves a module fee paid in another denom alone', () => {
        expect(maxSpendableAmount('1000000', USDC, gasFee, takerFee).toString()).toBe('1000000')
        expect(maxSpendableAmount('1000000', USDC, gasFee, { denom: USDC, amount: '300' }).toString()).toBe('999700')
    })

    it('floors at zero when the balance does not cover gas plus module fee', () => {
        expect(maxSpendableAmount('100000', NATIVE, gasFee, takerFee).toString()).toBe('0')
    })

    it('fills an amount canAffordTx accepts with the same gas and module fee', () => {
        // Regression: MAX on the fee coin used to keep only the gas back, so the swap / order
        // form refused its own MAX ("Not enough BZE left for the network fee").
        const balance = '1000000'
        const max = maxSpendableAmount(balance, NATIVE, gasFee, takerFee)
        const result = canAffordTx({
            spend: { denom: NATIVE, amount: max },
            gasFee,
            moduleFee: takerFee,
            balanceOf: () => balance,
        })
        expect(result.canAfford).toBe(true)
        expect(canAffordTx({
            spend: { denom: NATIVE, amount: max.plus(1) },
            gasFee,
            moduleFee: takerFee,
            balanceOf: () => balance,
        }).canAfford).toBe(false)
    })
})

describe('canAffordTx', () => {
    const gasFee = { denom: NATIVE, amount: new BigNumber(4500) }
    const balances: Record<string, string> = { [NATIVE]: '1000000', [USDC]: '2000' }
    const balanceOf = (denom: string) => balances[denom] ?? '0'

    it('is affordable when every denom covers spend + gas + module fee', () => {
        const result = canAffordTx({ spend: { denom: NATIVE, amount: '900000' }, gasFee, moduleFee: { denom: NATIVE, amount: '50000' }, balanceOf })
        expect(result.canAfford).toBe(true)
        expect(result.shortfalls).toEqual([])
        expect(result.shortOnFees).toBe(false)
    })

    it('accepts spending exactly balance − gas', () => {
        expect(canAffordTx({ spend: { denom: NATIVE, amount: '995500' }, gasFee, balanceOf }).canAfford).toBe(true)
    })

    it('flags a spend that fits the balance but leaves no room for gas', () => {
        const result = canAffordTx({ spend: { denom: NATIVE, amount: '1000000' }, gasFee, balanceOf })
        expect(result.canAfford).toBe(false)
        expect(result.shortOnFees).toBe(true)
        expect(result.shortfalls[0].denom).toBe(NATIVE)
        expect(result.shortfalls[0].missing.toString()).toBe('4500')
    })

    it('does not count gas against a different denom', () => {
        expect(canAffordTx({ spend: { denom: USDC, amount: '2000' }, gasFee, balanceOf }).canAfford).toBe(true)
    })

    it('reports a plain insufficient balance (not fee-only) when the spend alone is too big', () => {
        const result = canAffordTx({ spend: { denom: USDC, amount: '5000' }, gasFee, balanceOf })
        expect(result.canAfford).toBe(false)
        expect(result.shortOnFees).toBe(false)
        expect(result.shortfalls[0]).toMatchObject({ denom: USDC })
        expect(result.shortfalls[0].missing.toString()).toBe('3000')
    })

    it('checks the gas fee alone when nothing else is spent', () => {
        expect(canAffordTx({ gasFee, balanceOf }).canAfford).toBe(true)
        expect(canAffordTx({ gasFee, balanceOf: () => '10' }).canAfford).toBe(false)
    })

    it('adds a module fee charged in the preferred token to that token', () => {
        const result = canAffordTx({
            spend: { denom: NATIVE, amount: '100' },
            gasFee: { denom: USDC, amount: '500' },
            moduleFee: { denom: USDC, amount: '1600' },
            balanceOf,
        })
        expect(result.canAfford).toBe(false)
        expect(result.shortfalls[0]).toMatchObject({ denom: USDC })
        expect(result.shortfalls[0].required.toString()).toBe('2100')
    })

    it('sums several spends of the same denom and orders shortfalls by size', () => {
        const result = canAffordTx({
            spend: [{ denom: NATIVE, amount: '600000' }, { denom: NATIVE, amount: '600000' }, { denom: USDC, amount: '2500' }],
            gasFee,
            balanceOf,
        })
        expect(result.canAfford).toBe(false)
        expect(result.shortfalls.map(s => s.denom)).toEqual([NATIVE, USDC])
    })

    it('ignores empty, zero and NaN coins', () => {
        const result = canAffordTx({ spend: [{ denom: '', amount: '5' }, { denom: NATIVE, amount: '0' }, { denom: USDC, amount: 'x' }], gasFee, balanceOf })
        expect(result.canAfford).toBe(true)
    })
    // A swap pays its output before capturing the taker fee, so the output can pay the fee.
    describe('with coins received before the module fee', () => {
        it('lets the output pay the module fee', () => {
            // Regression: selling USDC into BZE with no BZE left for the taker fee was refused,
            // although the chain takes the fee from the BZE output.
            const sell = { spend: { denom: USDC, amount: '2000' }, gasFee: { denom: USDC, amount: '0' }, moduleFee: { denom: NATIVE, amount: '100000' } }
            const empty = (denom: string) => denom === USDC ? '2000' : '0'
            expect(canAffordTx({ ...sell, balanceOf: empty }).canAfford).toBe(false)
            expect(canAffordTx({ ...sell, receive: { denom: NATIVE, amount: '100000' }, balanceOf: empty }).canAfford).toBe(true)
            const short = canAffordTx({ ...sell, receive: { denom: NATIVE, amount: '99999' }, balanceOf: empty })
            expect(short.canAfford).toBe(false)
            expect(short.shortfalls[0].missing.toString()).toBe('1')
        })

        it('never lets the output pay the spend or the gas', () => {
            const result = canAffordTx({ spend: { denom: NATIVE, amount: '1000000' }, gasFee, receive: { denom: NATIVE, amount: '999999999' }, balanceOf })
            expect(result.canAfford).toBe(false)
            expect(result.shortOnFees).toBe(true)
            expect(result.shortfalls[0].missing.toString()).toBe('4500')
        })
    })
})

describe('fallbackTxSpec', () => {
    // Type URLs written out, not taken from bzejs, so a wrong constant in the table shows up here.
    const msg = (typeUrl: string, value: unknown = {}) => ({ typeUrl, value })

    it('maps the common messages to their kinds', () => {
        const cases: Array<[string, TxKind]> = [
            ['/cosmos.bank.v1beta1.MsgSend', 'send'],
            ['/ibc.applications.transfer.v1.MsgTransfer', 'ibc-transfer'],
            ['/bze.tradebin.MsgCreateOrder', 'create-order'],
            ['/bze.tradebin.MsgFillOrders', 'fill-orders'],
            ['/bze.tradebin.MsgCancelOrder', 'cancel-order'],
            ['/bze.tradebin.MsgMultiSwap', 'swap'],
            ['/bze.tradebin.MsgAddLiquidity', 'add-liquidity'],
            ['/bze.tradebin.MsgRemoveLiquidity', 'remove-liquidity'],
            ['/cosmos.staking.v1beta1.MsgDelegate', 'delegate'],
            ['/cosmos.staking.v1beta1.MsgUndelegate', 'undelegate'],
            ['/cosmos.staking.v1beta1.MsgBeginRedelegate', 'redelegate'],
            ['/cosmos.distribution.v1beta1.MsgWithdrawDelegatorReward', 'withdraw-delegator-reward'],
            ['/cosmos.distribution.v1beta1.MsgSetWithdrawAddress', 'set-withdraw-address'],
            ['/cosmos.gov.v1.MsgVote', 'vote'],
            ['/bze.rewards.MsgJoinStaking', 'join-staking'],
            ['/bze.rewards.MsgExitStaking', 'exit-staking'],
            ['/bze.rewards.MsgClaimStakingRewards', 'claim-staking-reward'],
        ]
        cases.forEach(([typeUrl, kind]) => {
            expect(fallbackTxSpec([msg(typeUrl)])).toEqual([{ kind, count: 1 }])
        })
    })

    it('is undefined for an empty list or when any message is missing from the table', () => {
        expect(fallbackTxSpec([])).toBeUndefined()
        expect(fallbackTxSpec([msg('/bze.burner.MsgFundBurner')])).toBeUndefined()
        expect(fallbackTxSpec([msg('/cosmos.bank.v1beta1.MsgSend'), msg('/bze.rewards.MsgExitDenomReward')])).toBeUndefined()
        expect(fallbackTxSpec([msg('toString')])).toBeUndefined()
    })

    it('leaves multi-send out: its gas depends on the number of destinations', () => {
        expect(fallbackTxSpec([msg('/cosmos.bank.v1beta1.MsgMultiSend', { inputs: [{}], outputs: [{}, {}, {}] })])).toBeUndefined()
    })

    it('counts the entries of a fill and the hops of a swap', () => {
        expect(fallbackTxSpec([msg('/bze.tradebin.MsgFillOrders', { orders: [{}, {}, {}, {}] })])).toEqual([{ kind: 'fill-orders', count: 4 }])
        expect(fallbackTxSpec([msg('/bze.tradebin.MsgMultiSwap', { routes: ['1', '2', '3'] })])).toEqual([{ kind: 'swap', count: 3 }])
    })

    it('counts 1 item when the value has none', () => {
        expect(fallbackTxSpec([{ typeUrl: '/bze.tradebin.MsgFillOrders' }])).toEqual([{ kind: 'fill-orders', count: 1 }])
        expect(fallbackTxSpec([msg('/bze.tradebin.MsgMultiSwap', { routes: [] })])).toEqual([{ kind: 'swap', count: 1 }])
        expect(fallbackTxSpec([msg('/bze.tradebin.MsgMultiSwap', { routes: 'pool' })])).toEqual([{ kind: 'swap', count: 1 }])
    })

    it('groups reward claims of one kind into one spec counting the messages, and keeps the rest per message', () => {
        const withdraw = msg('/cosmos.distribution.v1beta1.MsgWithdrawDelegatorReward')
        const claim = msg('/bze.rewards.MsgClaimStakingRewards')
        const send = msg('/cosmos.bank.v1beta1.MsgSend')

        expect(fallbackTxSpec([withdraw, claim, withdraw, send, claim, send])).toEqual([
            { kind: 'withdraw-delegator-reward', count: 2 },
            { kind: 'claim-staking-reward', count: 2 },
            { kind: 'send', count: 1 },
            { kind: 'send', count: 1 },
        ])
    })

    it('prices exit-staking above the chain\'s extra 1M gas, and anything else at 2,000,000', () => {
        const spec = fallbackTxSpec([msg('/bze.rewards.MsgExitStaking')])
        expect(spec).toBeDefined()
        expect(estimateGasUsed(spec ?? []).toNumber()).toBeGreaterThanOrEqual(1_200_000)
        expect(FALLBACK_DEFAULT_GAS).toBe(2_000_000)
        expect(FALLBACK_DEFAULT_GAS).toBeGreaterThanOrEqual(GAS_ESTIMATES['exit-denom-reward'].base)
    })
})
