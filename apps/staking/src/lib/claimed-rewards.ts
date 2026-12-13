import BigNumber from 'bignumber.js';
import {getTxResponseEvents, parseCoins, prettyAmount, uAmountToBigNumberAmount} from '@bze/bze-ui-kit';

export interface ClaimedCoin {
    denom: string;
    /** Base units. */
    amount: BigNumber;
}

const attributeText = (value: unknown): string => {
    if (typeof value === 'string') return value;
    if (value instanceof Uint8Array) return new TextDecoder().decode(value);
    return '';
};

/**
 * What a claim paid out, read from the transaction's `withdraw_rewards` events (one per validator; their
 * `amount` is a coin list like "123ubze,5uatom", or empty when that validator had nothing). Validator
 * commission (`withdraw_commission`) is not counted. Null when nothing can be read.
 */
export function claimedRewardsFromTx(response: unknown): ClaimedCoin[] | null {
    const totals = new Map<string, BigNumber>();
    try {
        for (const event of getTxResponseEvents(response)) {
            if (event.type !== 'withdraw_rewards') continue;
            const attr = event.attributes.find(a => attributeText(a?.key) === 'amount');
            const text = attributeText(attr?.value).replace(/^"|"$/g, '');
            for (const coin of parseCoins(text)) {
                totals.set(coin.denom, (totals.get(coin.denom) ?? new BigNumber(0)).plus(coin.amount));
            }
        }
    } catch (e) {
        console.error('Failed to read the claimed rewards from the tx events', e);
        return null;
    }

    const coins = Array.from(totals, ([denom, amount]) => ({denom, amount})).filter(c => c.amount.gt(0));

    return coins.length > 0 ? coins : null;
}

/** How a denom is shown: its ticker and decimals. */
export interface DenomDisplay {
    ticker(denom: string): string;
    decimals(denom: string): number;
}

/** "12.5 BZE" or "12.5 BZE, 3 ATOM". */
export function claimedRewardsText(coins: ClaimedCoin[], display: DenomDisplay): string {
    return coins
        .map(c => `${prettyAmount(uAmountToBigNumberAmount(c.amount, display.decimals(c.denom)))} ${display.ticker(c.denom)}`)
        .join(', ');
}
