// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react'
import {ChakraProvider, defaultSystem} from '@chakra-ui/react'
import {toBech32} from '@interchainjs/encoding'
import {DaoNameField, type DaoNameSearch, type DaoNameSearchAnswer, type FoundDao} from './dao-name-field'

const ADDRESS = toBech32('bze', new Uint8Array(20).fill(9))
const hive: FoundDao = {id: '4', name: 'Hive Council', address: ADDRESS, governed: 'Governed by stakers'}

const client = (over: Partial<DaoNameSearch> = {}): DaoNameSearch => ({
    search: vi.fn(async () => ({state: 'ok', items: [hive]}) as DaoNameSearchAnswer),
    byAddress: vi.fn(async () => null),
    ...over,
})

const mount = (search: DaoNameSearch, onChange = vi.fn()) => {
    render(<ChakraProvider value={defaultSystem}><DaoNameField value="" onChange={onChange} search={search}/></ChakraProvider>)
    return onChange
}
const type = (text: string) => fireEvent.change(screen.getByTestId('admin-field'), {target: {value: text}})
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(400) })

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('DaoNameField', () => {
    it('waits for the typing to pause, then searches once, and the form keeps no admin until one is picked', async () => {
        const search = client()
        const onChange = mount(search)
        type('Hi'); type('Hiv'); type('Hive')
        expect(search.search).not.toHaveBeenCalled()
        await settle()
        expect(search.search).toHaveBeenCalledTimes(1)
        expect(search.search).toHaveBeenCalledWith('Hive')
        expect(onChange).toHaveBeenLastCalledWith('')
        fireEvent.click(screen.getByTestId('admin-result-4'))
        expect(onChange).toHaveBeenLastCalledWith(ADDRESS)
    })

    it('does not search a single letter', async () => {
        const search = client()
        mount(search)
        type('H')
        await settle()
        expect(search.search).not.toHaveBeenCalled()
    })

    it('treats a name that has digits and a "1" as a name, and a bze1 address as an address', async () => {
        const search = client()
        const onChange = mount(search)
        type('team1000')
        await settle()
        expect(search.search).toHaveBeenCalledWith('team1000')
        type(ADDRESS)
        await settle()
        expect(search.search).toHaveBeenCalledTimes(1)
        expect(onChange).toHaveBeenLastCalledWith(ADDRESS)
    })

    it('says so when nothing matches, and when the search is unavailable', async () => {
        mount(client({search: vi.fn(async () => ({state: 'ok', items: []}) as DaoNameSearchAnswer)}))
        type('zzz')
        await settle()
        expect(screen.getByTestId('admin-no-results')).toBeTruthy()
        cleanup()
        mount(client({search: vi.fn(async () => ({state: 'unavailable'}) as DaoNameSearchAnswer)}))
        type('zzz')
        await settle()
        expect(screen.getByTestId('admin-search-down')).toBeTruthy()
    })

    it('drops a slow answer to an earlier search when a newer one was asked', async () => {
        let release!: (a: DaoNameSearchAnswer) => void
        const slow = new Promise<DaoNameSearchAnswer>((resolve) => { release = resolve })
        const second: FoundDao = {...hive, id: '5', name: 'Hornet'}
        const search = client({
            search: vi.fn()
                .mockReturnValueOnce(slow)
                .mockResolvedValueOnce({state: 'ok', items: [second]}),
        })
        mount(search)
        type('Hive')
        await settle()
        type('Hornet')
        await settle()
        expect(screen.getByTestId('admin-result-5')).toBeTruthy()
        await act(async () => { release({state: 'ok', items: [hive]}) })
        expect(screen.queryByTestId('admin-result-4')).toBeNull()
        expect(screen.getByTestId('admin-result-5')).toBeTruthy()
    })

    it('shows the picked DAO by name when the value is its address', async () => {
        render(<ChakraProvider value={defaultSystem}><DaoNameField value={ADDRESS} onChange={vi.fn()} search={client({byAddress: vi.fn(async () => hive)})}/></ChakraProvider>)
        await act(async () => { await vi.advanceTimersByTimeAsync(10) })
        expect(screen.getByTestId('admin-picked-name').textContent).toBe('Hive Council')
        expect(screen.getByTestId('admin-dao-line').textContent).toBe('Hive Council is a DAO: its voters would run this one.')
    })

    it('words the line under a picked DAO as the host asks, or leaves it out', async () => {
        const search = client({byAddress: vi.fn(async () => hive)})
        const {rerender} = render(<ChakraProvider value={defaultSystem}><DaoNameField value={ADDRESS} onChange={vi.fn()} search={search} pickedNote={(d) => `${d.name} picked`}/></ChakraProvider>)
        await act(async () => { await vi.advanceTimersByTimeAsync(10) })
        expect(screen.getByTestId('admin-dao-line').textContent).toBe('Hive Council picked')
        rerender(<ChakraProvider value={defaultSystem}><DaoNameField value={ADDRESS} onChange={vi.fn()} search={search} pickedNote={null}/></ChakraProvider>)
        expect(screen.getByTestId('admin-picked-name').textContent).toBe('Hive Council')
        expect(screen.queryByTestId('admin-dao-line')).toBeNull()
    })
})
