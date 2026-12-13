import {describe, expect, it} from 'vitest';
import {claimedRewardsFromTx, claimedRewardsText} from './claimed-rewards';

const event = (type: string, attrs: Record<string, string>) => ({
    type,
    attributes: Object.entries(attrs).map(([key, value]) => ({key, value, index: true})),
});

const display = {
    ticker: (denom: string) => ({ubze: 'BZE', uatom: 'ATOM'}[denom] ?? denom),
    decimals: () => 6,
};

describe('claimedRewardsFromTx', () => {
    it('sums the withdraw_rewards events per denom, one event per validator', () => {
        const res = {
            txhash: 'ABC',
            events: [
                event('withdraw_rewards', {amount: '1500000ubze', validator: 'bzevaloper1a', delegator: 'bze1me'}),
                event('withdraw_rewards', {amount: '2500000ubze,300000uatom', validator: 'bzevaloper1b', delegator: 'bze1me'}),
                event('withdraw_rewards', {amount: '', validator: 'bzevaloper1c', delegator: 'bze1me'}),
                event('withdraw_commission', {amount: '9000000ubze'}),
                event('transfer', {amount: '4000000ubze'}),
            ],
        };
        const coins = claimedRewardsFromTx(res);
        expect(coins?.map(c => [c.denom, c.amount.toString()])).toEqual([['ubze', '4000000'], ['uatom', '300000']]);
        expect(claimedRewardsText(coins!, display)).toBe('4 BZE, 0.3 ATOM');
    });

    it('returns null when the tx has no events', () => {
        expect(claimedRewardsFromTx({txhash: 'ABC'})).toBeNull();
        expect(claimedRewardsFromTx({txhash: 'ABC', events: []})).toBeNull();
    });

    it('returns null when every withdraw_rewards amount is empty', () => {
        expect(claimedRewardsFromTx({events: [event('withdraw_rewards', {amount: ''})]})).toBeNull();
    });

    it('returns null when an amount cannot be read', () => {
        expect(claimedRewardsFromTx({events: [event('withdraw_rewards', {amount: 'not-a-coin'})]})).toBeNull();
    });
});
