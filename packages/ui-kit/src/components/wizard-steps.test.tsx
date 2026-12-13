// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from 'vitest'
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {ChakraProvider, defaultSystem} from '@chakra-ui/react'
import {DaoVotersChoice, WizardChoiceCard, WizardStep} from './wizard-steps'

afterEach(cleanup)

const wrap = (ui: React.ReactElement) => render(<ChakraProvider value={defaultSystem}>{ui}</ChakraProvider>)

describe('WizardStep', () => {
    it('an open step says "Step n of N", or just "Step n" while the total is unknown', () => {
        const {rerender} = wrap(<WizardStep number={1} title="Type" question="Who votes?" state="active"/>)
        expect(screen.getByRole('region').textContent).toContain('Step 1 · Type')
        expect(screen.getByRole('region').textContent).not.toContain('Step 1 of')
        rerender(<ChakraProvider value={defaultSystem}><WizardStep number={1} total={7} title="Type" question="Who votes?" state="active"/></ChakraProvider>)
        expect(screen.getByRole('region').textContent).toContain('Step 1 of 7 · Type')
    })

    it('a done step shows its answer and Edit; a todo step shows its number', () => {
        const onEdit = vi.fn()
        wrap(<><WizardStep number={1} title="Name" state="done" summary="Hive" onEdit={onEdit}/><WizardStep number={2} title="Rules" state="todo"/></>)
        expect(screen.getByRole('region', {name: 'Name'}).getAttribute('data-state')).toBe('done')
        fireEvent.click(screen.getByRole('button', {name: 'Edit Name'}))
        expect(onEdit).toHaveBeenCalledOnce()
        expect(screen.getByRole('region', {name: 'Rules'}).getAttribute('data-state')).toBe('todo')
        expect(screen.getByText('2')).toBeTruthy()
    })

    it('Back is never shown on step 1', () => {
        const onBack = vi.fn()
        const {rerender} = wrap(<WizardStep number={1} title="A" state="active" onBack={onBack} action={{label: 'Continue', onClick: vi.fn()}}/>)
        expect(screen.queryByRole('button', {name: 'Back'})).toBeNull()
        rerender(<ChakraProvider value={defaultSystem}><WizardStep number={2} title="A" state="active" onBack={onBack} action={{label: 'Continue', onClick: vi.fn()}}/></ChakraProvider>)
        fireEvent.click(screen.getByRole('button', {name: 'Back'}))
        expect(onBack).toHaveBeenCalledOnce()
    })
})

describe('DaoVotersChoice', () => {
    it('lists Stakers then a member list, nothing picked, and says the choice is final', () => {
        const onChange = vi.fn()
        wrap(<DaoVotersChoice onChange={onChange}/>)
        const cards = screen.getAllByRole('radio')
        expect(cards.map(c => c.textContent)).toEqual([expect.stringMatching(/^Stakers/), expect.stringMatching(/^A member list/)])
        expect(cards.every(c => c.getAttribute('aria-checked') === 'false')).toBe(true)
        expect(screen.getByText("This can't change later.")).toBeTruthy()
        fireEvent.click(cards[1])
        expect(onChange).toHaveBeenCalledWith('members')
    })

    it('marks the picked one', () => {
        wrap(<DaoVotersChoice value="stakers" onChange={vi.fn()}/>)
        expect(screen.getByTestId('type-stake').getAttribute('aria-checked')).toBe('true')
        expect(screen.getByTestId('type-static').getAttribute('aria-checked')).toBe('false')
    })
})

describe('WizardChoiceCard', () => {
    it('shows a badge next to the title and picks on click', () => {
        const onSelect = vi.fn()
        wrap(<WizardChoiceCard testId="c" selected={false} title="Nobody" badge="Most DAOs" text="Every change goes through a vote." onSelect={onSelect}/>)
        expect(screen.getByTestId('c').textContent).toBe('NobodyMost DAOsEvery change goes through a vote.')
        fireEvent.click(screen.getByTestId('c'))
        expect(onSelect).toHaveBeenCalledTimes(1)
    })

    it('a disabled card cannot be picked and says why in its note', () => {
        const onSelect = vi.fn()
        wrap(<WizardChoiceCard testId="c" selected={false} disabled note="Needs a member." title="Nobody" text="A vote." onSelect={onSelect}/>)
        expect((screen.getByTestId('c') as HTMLButtonElement).disabled).toBe(true)
        expect(screen.getByTestId('c').textContent).toContain('Needs a member.')
        fireEvent.click(screen.getByTestId('c'))
        expect(onSelect).not.toHaveBeenCalled()
    })
})
