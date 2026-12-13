// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {ReactNode} from 'react';
import {cleanup, fireEvent, render, screen, waitFor, within} from '@testing-library/react';
import {ChakraProvider, defaultSystem} from '@chakra-ui/react';
import {WalletState} from '@interchain-kit/core';
import BigNumber from 'bignumber.js';

import type {AssetBalance} from '../../hooks/useBalances';

// The send form's collaborators are fed directly: the wallet, the signer (its `tx` is captured so the
// message the form sends can be checked), the toast and the gas engine (always affordable here).
const {tx} = vi.hoisted(() => ({tx: vi.fn()}));
const ADDRESS = 'bze1qyqszqgpqyqszqgpqyqszqgpqyqszqgp0hd4lt';
// A valid BeeZee account address (a mainnet validator's account).
const RECIPIENT = 'bze1prm55vzlp5u6excqdunwlm4tw254cq94fl9jwy';

vi.mock('@interchain-kit/react', () => ({
    useChain: () => ({status: WalletState.Connected, address: ADDRESS}),
}));
vi.mock('../../hooks/useTx', () => ({useSDKTx: () => ({tx})}));
vi.mock('../../hooks/useToast', () => ({useToast: () => ({toast: {error: vi.fn(), success: vi.fn()}})}));
vi.mock('../../hooks/useMaxSpendable', () => ({
    useMaxSpendable: () => ({inputValue: '0', isReserving: false, gasFee: {displayAmount: new BigNumber(0), ticker: 'BZE'}}),
}));
vi.mock('../../hooks/useCanAffordTx', () => ({useCanAffordTx: () => ({canAfford: true, message: ''})}));
vi.mock('./buy-form', () => ({BuyForm: () => null}));
vi.mock('./bridge-form', () => ({BridgeForm: () => null}));

import {WalletSendForm} from './wallet-sidebar';
import {shortNumberFormat} from '../../utils/formatter';

function balance(ticker: string, denom: string, amount: number, usd: number): AssetBalance {
    return {
        type: denom === 'ubze' ? 'native' : 'factory',
        denom,
        decimals: 6,
        name: `${ticker} Token`,
        ticker,
        logo: '',
        stable: false,
        verified: true,
        supply: 1_000_000n,
        amount: new BigNumber(amount).shiftedBy(6),
        USDValue: new BigNumber(usd),
    } as AssetBalance;
}

const BZE = balance('BZE', 'ubze', 10, 0);
const VDL = balance('VDL', 'factory/bze1creator/uvdl', 40, 12.5);

const wrapper = ({children}: {children: ReactNode}) => (
    <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>
);

const renderForm = () => render(<WalletSendForm balances={[BZE, VDL]} onClose={vi.fn()} selectedTicker="" />, {wrapper});
const trigger = () => screen.getByTestId('send-coin-picker');

/** Opens the coin picker, types `term` into its search and presses Enter. */
function pickBySearch(term: string) {
    fireEvent.click(trigger());
    const search = screen.getByTestId('send-coin-picker-search');
    fireEvent.change(search, {target: {value: term}});
    fireEvent.keyDown(search, {key: 'Enter'});
}

const {scrollIntoView} = Element.prototype;
beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    tx.mockReset();
    tx.mockResolvedValue(undefined);
});
afterEach(() => {
    cleanup();
    Element.prototype.scrollIntoView = scrollIntoView;
});

describe('Wallet send form coin picker', () => {
    it('lists every coin with its balance and, when it has one, its USD value', () => {
        renderForm();
        fireEvent.click(trigger());

        const vdl = screen.getByTestId(`send-coin-picker-option-${VDL.denom}`);
        expect(within(vdl).getByTestId('coin-balance').textContent).toBe(shortNumberFormat(new BigNumber(40)));
        expect(within(vdl).getByText(`≈ $${shortNumberFormat(new BigNumber(12.5))}`)).toBeTruthy();

        const bze = screen.getByTestId('send-coin-picker-option-ubze');
        expect(within(bze).getByTestId('coin-balance').textContent).toBe(shortNumberFormat(new BigNumber(10)));
        expect(within(bze).queryByText(/≈ \$/)).toBeNull();
    });

    it('picks the coin typed into the search on Enter', () => {
        renderForm();
        pickBySearch('VDL');

        expect(trigger().getAttribute('aria-label')).toBe('Coin: VDL, VDL Token');
        expect(screen.queryByTestId('send-coin-picker-search')).toBeNull();
        expect(screen.getByText('40 VDL')).toBeTruthy();
    });

    it('sends the same message as before: the picked denom, the amount in base units and the recipient', async () => {
        renderForm();
        pickBySearch('VDL');

        fireEvent.change(screen.getByPlaceholderText('Amount to send'), {target: {value: '2.5'}});
        fireEvent.change(screen.getByPlaceholderText('bze...2a1b'), {target: {value: RECIPIENT}});
        fireEvent.change(screen.getByPlaceholderText('Transaction memo'), {target: {value: 'thanks'}});
        fireEvent.click(screen.getByRole('button', {name: 'Send'}));

        await waitFor(() => expect(tx).toHaveBeenCalledTimes(1));
        expect(tx).toHaveBeenCalledWith(
            [{
                typeUrl: '/cosmos.bank.v1beta1.MsgSend',
                value: {fromAddress: ADDRESS, toAddress: RECIPIENT, amount: [{denom: VDL.denom, amount: '2500000'}]},
            }],
            {memo: 'thanks'},
        );
    });
});
