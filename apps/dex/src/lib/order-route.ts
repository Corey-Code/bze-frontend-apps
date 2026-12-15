import BigNumber from "bignumber.js";
import {uPriceToMsgPrice} from "@bze/bze-ui-kit";

export interface BookLevel {
    price: string;
    amount: string;
}

/** The order book as the market page holds it: buys highest price first, sells highest price first. */
export interface OrderBookSides<T extends BookLevel> {
    buyOrders: T[];
    sellOrders: T[];
}

export type TradingFeeKind = 'maker' | 'taker';

export type OrderRoute<T extends BookLevel> =
    /** Nothing better than the best opposite level: one MsgCreateOrder at the typed price. */
    | { kind: 'create'; fee: TradingFeeKind; fillsAtPrice: boolean }
    /** The price crosses the best opposite level: one MsgFillOrders with these levels, best first. */
    | { kind: 'fill'; orders: T[]; fee: 'taker' };

export const FILLS_AT_PRICE_HINT = "Your order first fills the orders already at this price. Anything left stays on the book as your order.";

/** The opposite side of the book, best price first: the lowest sell for a buy, the highest buy for a sell. */
const oppositeBestFirst = <T extends BookLevel>(book: OrderBookSides<T>, isBuy: boolean): T[] =>
    isBuy ? [...book.sellOrders].reverse() : book.buyOrders;

/**
 * Whether the opposite side rests an order at exactly the price the create message carries. The
 * chain charges the taker fee on a MsgCreateOrder when such an order exists, the maker fee
 * otherwise. Its lookup key normalises the price to a fixed 18-decimal number, so the lookup is
 * numeric ("10" and "10.000" are the same level): the numeric compare here matches the chain.
 */
export const hasOppositeLevelAtPrice = <T extends BookLevel>(book: OrderBookSides<T>, isBuy: boolean, uPrice: BigNumber): boolean => {
    if (uPrice.isNaN() || uPrice.lte(0)) return false;
    const msgPrice = new BigNumber(uPriceToMsgPrice(uPrice));

    return (isBuy ? book.sellOrders : book.buyOrders).some(level => msgPrice.eq(level.price));
}

/**
 * The opposite levels a limit order would fill with MsgFillOrders, best price first, with the last
 * one capped at the amount left. Empty when the price does not cross the best opposite level.
 */
export const matchingLevels = <T extends BookLevel>(book: OrderBookSides<T>, isBuy: boolean, uPrice: BigNumber, uAmount: BigNumber): T[] => {
    if (uPrice.isNaN() || uPrice.lte(0) || uAmount.isNaN() || uAmount.lte(0)) {
        return [];
    }

    const toCheck = oppositeBestFirst(book, isBuy);
    if (toCheck.length === 0) {
        return [];
    }

    // A price at exactly the best opposite level (or short of it) is a MsgCreateOrder, never a
    // fill: the chain matches the create against that level and rests the leftover at that price
    // (charging the taker fee, see hasOppositeLevelAtPrice). One reason is concurrency: the book
    // can change before the tx lands, and a create still lands at the typed price whatever
    // happened to that level, while a fill names levels that may be gone by then. Only a price
    // beyond the best level crosses into further levels, and that goes out as MsgFillOrders.
    const firstOrderPrice = new BigNumber(toCheck[0].price);
    if ((isBuy && firstOrderPrice.gte(uPrice)) || (!isBuy && firstOrderPrice.lte(uPrice))) {
        return [];
    }

    const beyondPrice = (levelPrice: string) => isBuy ? uPrice.lt(levelPrice) : uPrice.gt(levelPrice);
    const result: T[] = [];
    let left = uAmount;
    for (const level of toCheck) {
        if (beyondPrice(level.price) || left.lte(0)) {
            break;
        }

        const levelCopy = {...level};
        if (left.lt(level.amount)) {
            levelCopy.amount = left.toString();
        }

        result.push(levelCopy);
        left = left.minus(levelCopy.amount);
    }

    return result;
}

/**
 * How a limit order goes out and which trading fee the chain charges for it: a fill is always a
 * taker; a create is a taker when an opposite order rests at exactly its price (it fills those
 * first), a maker otherwise.
 */
export const routeOrder = <T extends BookLevel>(book: OrderBookSides<T>, isBuy: boolean, uPrice: BigNumber, uAmount: BigNumber): OrderRoute<T> => {
    const orders = matchingLevels(book, isBuy, uPrice, uAmount);
    if (orders.length > 0) {
        return {kind: 'fill', orders, fee: 'taker'};
    }

    const fillsAtPrice = hasOppositeLevelAtPrice(book, isBuy, uPrice);

    return {kind: 'create', fee: fillsAtPrice ? 'taker' : 'maker', fillsAtPrice};
}
