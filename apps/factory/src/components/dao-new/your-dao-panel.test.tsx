import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { ChakraProvider, defaultSystem } from '@chakra-ui/react'
import BigNumber from 'bignumber.js'

// The real "You will pay" panel; only the fee engine (useFeePayment) and the ui-kit asset hooks are fed.
const { payment, feePaymentArgs } = vi.hoisted(() => ({
    payment: { current: {} as Record<string, unknown> },
    feePaymentArgs: { current: [] as unknown[] },
}))

vi.mock('@interchain-kit/react', () => ({ useChain: () => ({ address: 'bze1me' }) }))
vi.mock('@/hooks/useFeePayment', () => ({
    useFeePayment: (...args: unknown[]) => {
        feePaymentArgs.current = args
        return payment.current
    },
}))
vi.mock('@bze/bze-ui-kit', async (importActual) => {
    const actual = await importActual<typeof import('@bze/bze-ui-kit')>()
    return {
        ...actual,
        useAsset: (denom: string) => ({ asset: denom === 'ubze' ? { denom, ticker: 'BZE', decimals: 6, logo: '' } : undefined, isLoading: false }),
        useAssetPrice: () => ({ hasPrice: false, uAmountUsdValue: () => new BigNumber(0) }),
        useBalance: () => ({ balance: { denom: 'ubze', amount: new BigNumber('120000000000') }, isLoading: false }),
        TokenLogo: () => <span />,
    }
})

import { YourDaoPanel } from './your-dao-panel'

const FEE = { denom: 'ubze', amount: '50000000000' }
const pay = (overrides: Record<string, unknown> = {}) => ({
    isLoading: false,
    isAltSelected: false,
    altBalanceDisplay: new BigNumber(0),
    method: 'native',
    canPayFee: true,
    gasFee: { denom: 'ubze', amount: new BigNumber(400000), displayAmount: new BigNumber('0.4'), ticker: 'BZE', isLoading: false },
    ...overrides,
})

const renderPanel = (props: React.ComponentProps<typeof YourDaoPanel>) => render(<ChakraProvider value={defaultSystem}><YourDaoPanel {...props} /></ChakraProvider>)

beforeEach(() => {
    payment.current = pay()
    feePaymentArgs.current = []
})

describe('YourDaoPanel', () => {
    it('lists the host answers, then the flow answers, with names only', () => {
        renderPanel({ leading: [{ label: 'Token', value: 'CTR stakers' }], panel: { rows: [{ label: 'Name', value: 'Hive Council' }, { label: 'Admin', value: 'Hive Council' }] } })
        const rows = screen.getAllByTestId('your-dao-row').map(r => r.textContent)
        expect(rows).toEqual(['TokenCTR stakers', 'NameHive Council', 'AdminHive Council'])
        expect(screen.queryByTestId('your-dao-pay')).not.toBeInTheDocument()
    })

    it('shows what the wallet pays in the Factory pay panel: creation fee, network fee, total and the balance line', () => {
        renderPanel({ leading: [], panel: { rows: [], pay: { fee: '50,000 BZE', holds: '120,000 BZE', enough: true, feeCoin: FEE } } })
        const box = within(screen.getByTestId('your-dao-pay'))
        expect(box.getByRole('region', { name: 'You will pay' })).toBeInTheDocument()
        expect(box.getByText('Creation fee')).toBeInTheDocument()
        expect(box.getByText('Network fee')).toBeInTheDocument()
        expect(box.getByText('up to 0.4 BZE')).toBeInTheDocument()
        expect(box.getByTestId('pay-total')).toHaveTextContent('up to 50,000.4 BZE')
        expect(box.getByText('You hold enough BZE')).toBeInTheDocument()
        // the balance check is the raw fee coin plus the gas of a create-dao tx
        expect(feePaymentArgs.current.slice(0, 2)).toEqual([FEE, 'create-dao'])
    })

    it('says how much BZE is missing with the one Factory sentence, and shows a hint before anything is answered', () => {
        payment.current = pay({ method: 'insufficient', canPayFee: false, shortMessage: 'Not enough BZE: 35,071.653 BZE short.' })
        renderPanel({ leading: [], panel: { rows: [], pay: { fee: '50,000 BZE', holds: '14,928.347 BZE', enough: false, feeCoin: FEE } } })
        expect(screen.getByText('Not enough BZE: 35,071.653 BZE short.')).toBeInTheDocument()
        expect(screen.queryByText('not enough')).not.toBeInTheDocument()
        expect(screen.getByText('Your answers appear here as you go.')).toBeInTheDocument()
    })

    it('without a creation fee says so and checks no fee balance', () => {
        renderPanel({ leading: [], panel: { rows: [], pay: { fee: 'No creation fee', holds: '120,000 BZE', enough: null } } })
        const box = within(screen.getByTestId('your-dao-pay'))
        expect(box.getByText('No creation fee')).toBeInTheDocument()
        expect(box.queryByText(/You hold enough/)).not.toBeInTheDocument()
        expect(feePaymentArgs.current[0]).toBeUndefined()
    })
})
