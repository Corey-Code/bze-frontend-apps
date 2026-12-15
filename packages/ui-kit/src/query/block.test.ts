import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The RPC endpoint comes from the saved settings; each test picks it.
const { settingsMock, getBlockByHeightMock, storage } = vi.hoisted(() => ({
    settingsMock: vi.fn(),
    getBlockByHeightMock: vi.fn(),
    storage: new Map<string, string>(),
}))

vi.mock('../storage/settings', () => ({ getSettings: settingsMock }))
// The node is bzejs' LCD client and the cache is localStorage, both replaced so each test controls them.
vi.mock('./client', () => ({
    getRestClient: async () => ({ cosmos: { base: { tendermint: { v1beta1: { getBlockByHeight: getBlockByHeightMock } } } } }),
}))
vi.mock('../storage/storage', () => ({
    getFromLocalStorage: (key: string) => storage.get(key) ?? null,
    setInLocalStorage: (key: string, data: string) => { storage.set(key, data); return true },
}))

import BigNumber from 'bignumber.js'
import { getBlockDetailsByHeight, getBlockResults, getBlockTimeByHeight } from './block'
import { getExplorerBaseURL } from '../constants/chain'

const RESULTS = { jsonrpc: '2.0', id: -1, result: { height: '4084167', finalize_block_events: [] } }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('getBlockResults', () => {
    let fetchMock: ReturnType<typeof vi.fn>

    beforeEach(() => {
        settingsMock.mockReturnValue({ endpoints: { restEndpoint: '', rpcEndpoint: 'wss://testnet-rpc.getbze.com' } })
        fetchMock = vi.fn(async () => json(RESULTS))
        vi.stubGlobal('fetch', fetchMock)
    })

    afterEach(() => vi.unstubAllGlobals())

    it('reads the block over HTTPS with a plain GET (no header, so no CORS preflight)', async () => {
        expect(await getBlockResults(4084167)).toEqual(RESULTS)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(fetchMock.mock.calls[0]).toEqual(['https://testnet-rpc.getbze.com/block_results?height=4084167'])
    })

    it.each([
        ['wss://testnet-rpc.getbze.com/', 'https://testnet-rpc.getbze.com/block_results?height=7'],
        ['ws://localhost:26657/', 'http://localhost:26657/block_results?height=7'],
        ['https://testnet-rpc.getbze.com//', 'https://testnet-rpc.getbze.com/block_results?height=7'],
    ])('builds one path from the endpoint %s saved by the settings panel', async (endpoint, url) => {
        settingsMock.mockReturnValue({ endpoints: { restEndpoint: '', rpcEndpoint: endpoint } })

        await getBlockResults(7)
        expect(fetchMock.mock.calls[0][0]).toBe(url)
    })

    it('answers undefined for a block the node has not committed yet', async () => {
        fetchMock.mockResolvedValue(json({
            jsonrpc: '2.0', id: -1,
            error: { code: -32603, message: 'Internal error', data: 'height 99999999 must be less than or equal to the current blockchain height 4084229' },
        }, 500))

        expect(await getBlockResults(99999999)).toBeUndefined()
    })

    it('throws on any other error answer, so it never reads as "not drawn yet"', async () => {
        fetchMock.mockResolvedValue(new Response('<html>502 Bad Gateway</html>', { status: 502 }))
        await expect(getBlockResults(4084167)).rejects.toThrow('HTTP 502')

        fetchMock.mockResolvedValue(json({
            jsonrpc: '2.0', id: -1,
            error: { code: -32603, message: 'Internal error', data: 'height 2 is not available, lowest height is 4000000' },
        }, 500))
        await expect(getBlockResults(2)).rejects.toThrow('lowest height is 4000000')
    })

    it('passes a failed request on', async () => {
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

        await expect(getBlockResults(4084167)).rejects.toThrow('Failed to fetch')
    })
})

describe('getBlockTimeByHeight', () => {
    const NODE_TIME = new Date('2025-05-01T10:00:00Z')
    const SCAN_TIME = '2023-06-02T08:30:00.123Z'
    // The LCD client hands over the node's JSON as it is: the time is an ISO string.
    const nodeBlock = { block_id: { hash: 'h' }, block: { header: { time: '2025-05-01T10:00:00Z' } } }
    // What bzejs' LCD client (axios) throws when the node answers with an error.
    const nodeError = (status: number, message: string) => Object.assign(new Error(`Request failed with status code ${status}`), {
        response: { status, data: { code: 2, message, details: [] } },
    })
    const pruned = () => nodeError(500, 'height 100 is not available, lowest height is 3064001')
    const scanURL = (height: number) => `${getExplorerBaseURL()}/api/v1/blocks/${height}`
    let fetchMock: ReturnType<typeof vi.fn>

    beforeEach(() => {
        storage.clear()
        getBlockByHeightMock.mockReset()
        fetchMock = vi.fn()
        vi.stubGlobal('fetch', fetchMock)
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.spyOn(console, 'warn').mockImplementation(() => {})
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    it('reads the time from the node and never asks Scan when the node has the block', async () => {
        getBlockByHeightMock.mockResolvedValue(nodeBlock)

        expect(await getBlockTimeByHeight(BigNumber(5000000))).toEqual(NODE_TIME)
        expect(getBlockByHeightMock).toHaveBeenCalledExactlyOnceWith({ height: BigInt(5000000) })
        expect(fetchMock).not.toHaveBeenCalled()

        // Cached: the second read asks nobody.
        expect(await getBlockTimeByHeight(BigNumber(5000000))).toEqual(NODE_TIME)
        expect(getBlockByHeightMock).toHaveBeenCalledTimes(1)
        expect(await getBlockDetailsByHeight(BigNumber(5000000))).toEqual(nodeBlock)
    })

    it('falls back to Scan when the node pruned the block, and caches that time', async () => {
        getBlockByHeightMock.mockRejectedValue(pruned())
        fetchMock.mockResolvedValue(json({ height: 100, time: SCAN_TIME }))

        expect(await getBlockTimeByHeight(BigNumber(100))).toEqual(new Date(SCAN_TIME))
        expect(fetchMock).toHaveBeenCalledExactlyOnceWith(scanURL(100))

        expect(await getBlockTimeByHeight(BigNumber(100))).toEqual(new Date(SCAN_TIME))
        expect(getBlockByHeightMock).toHaveBeenCalledTimes(1)
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('marks a height missing when the node pruned it and Scan answers 404, and asks nobody again', async () => {
        getBlockByHeightMock.mockRejectedValue(pruned())
        fetchMock.mockResolvedValue(json({ error: { code: 'not_found', message: 'block 100 is not indexed' } }, 404))

        expect(await getBlockTimeByHeight(BigNumber(100))).toBeUndefined()
        expect(await getBlockTimeByHeight(BigNumber(100))).toBeUndefined()
        expect(getBlockByHeightMock).toHaveBeenCalledTimes(1)
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('asks again after a network error on Scan', async () => {
        getBlockByHeightMock.mockRejectedValue(pruned())
        fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))

        expect(await getBlockTimeByHeight(BigNumber(100))).toBeUndefined()

        fetchMock.mockResolvedValue(json({ time: SCAN_TIME }))
        expect(await getBlockTimeByHeight(BigNumber(100))).toEqual(new Date(SCAN_TIME))
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('asks again after a Scan server error', async () => {
        getBlockByHeightMock.mockRejectedValue(pruned())
        fetchMock.mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))

        expect(await getBlockTimeByHeight(BigNumber(100))).toBeUndefined()

        fetchMock.mockResolvedValue(json({ time: SCAN_TIME }))
        expect(await getBlockTimeByHeight(BigNumber(100))).toEqual(new Date(SCAN_TIME))
    })

    it('asks again when the node could not be reached, even if Scan answered 404', async () => {
        getBlockByHeightMock.mockRejectedValueOnce(new TypeError('Network Error'))
        fetchMock.mockResolvedValue(json({ error: { code: 'not_found' } }, 404))

        expect(await getBlockTimeByHeight(BigNumber(100))).toBeUndefined()

        getBlockByHeightMock.mockResolvedValue(nodeBlock)
        expect(await getBlockTimeByHeight(BigNumber(100))).toEqual(NODE_TIME)
    })

    it('asks again after any other node error, even if Scan answered 404', async () => {
        getBlockByHeightMock.mockRejectedValueOnce(nodeError(500, 'internal error'))
        fetchMock.mockResolvedValue(json({ error: { code: 'not_found' } }, 404))

        expect(await getBlockTimeByHeight(BigNumber(100))).toBeUndefined()

        getBlockByHeightMock.mockResolvedValue(nodeBlock)
        expect(await getBlockTimeByHeight(BigNumber(100))).toEqual(NODE_TIME)
        expect(getBlockByHeightMock).toHaveBeenCalledTimes(2)
    })

    it('asks again for a height the chain has not reached yet', async () => {
        getBlockByHeightMock.mockRejectedValueOnce(nodeError(400, 'requested block height is bigger then the chain length'))
        fetchMock.mockResolvedValue(json({ error: { code: 'not_found' } }, 404))

        expect(await getBlockTimeByHeight(BigNumber(99999999))).toBeUndefined()

        getBlockByHeightMock.mockResolvedValue(nodeBlock)
        expect(await getBlockTimeByHeight(BigNumber(99999999))).toEqual(NODE_TIME)
    })

    describe('the built-in times', () => {
        const BUILT_IN = new Date('2023-12-07T14:30:55.034845214Z')

        // mainnet unless a test says otherwise, whatever the shell running the suite has set
        beforeEach(() => vi.stubEnv('NEXT_PUBLIC_CHAIN_IS_TESTNET', ''))
        afterEach(() => vi.unstubAllEnvs())

        it('answers a built-in height on mainnet without asking the node or Scan', async () => {
            getBlockByHeightMock.mockRejectedValue(pruned())

            expect(await getBlockTimeByHeight(BigNumber(9334084))).toEqual(BUILT_IN)
            expect(getBlockByHeightMock).not.toHaveBeenCalled()
            expect(fetchMock).not.toHaveBeenCalled()
            expect(console.error).not.toHaveBeenCalled()
        })

        it('the built-in time wins on mainnet even when the node still has the block: it is not asked', async () => {
            getBlockByHeightMock.mockResolvedValue({ block_id: { hash: 'h' }, block: { header: { time: '2023-12-07T14:30:55.034845214Z' } } })

            expect(await getBlockTimeByHeight(BigNumber(9334084))).toEqual(BUILT_IN)
            expect(getBlockByHeightMock).not.toHaveBeenCalled()
        })

        it('on a testnet the node is asked first: its own block at that height wins', async () => {
            vi.stubEnv('NEXT_PUBLIC_CHAIN_IS_TESTNET', 'true')
            getBlockByHeightMock.mockResolvedValue(nodeBlock)

            expect(await getBlockTimeByHeight(BigNumber(9334084))).toEqual(NODE_TIME)
            expect(getBlockByHeightMock).toHaveBeenCalledExactlyOnceWith({ height: BigInt(9334084) })
            expect(fetchMock).not.toHaveBeenCalled()
        })

        it('on a testnet the built-in time still stands in for a block the node lost, without asking Scan', async () => {
            vi.stubEnv('NEXT_PUBLIC_CHAIN_IS_TESTNET', 'true')
            getBlockByHeightMock.mockRejectedValue(pruned())

            expect(await getBlockTimeByHeight(BigNumber(9334084))).toEqual(BUILT_IN)
            expect(getBlockByHeightMock).toHaveBeenCalledTimes(1)
            expect(fetchMock).not.toHaveBeenCalled()
        })
    })
})
