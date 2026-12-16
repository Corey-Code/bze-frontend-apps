import {describe, expect, it} from "vitest";
import BigNumber from "bignumber.js";
import {hasOppositeLevelAtPrice, matchingLevels, routeOrder, type OrderBookSides} from "./order-route";

const level = (price: string, amount = "100") => ({price, amount});

// The book as the market page holds it: buys highest price first, sells highest price first
// (the best ask is the last sell).
const book: OrderBookSides<{price: string; amount: string}> = {
    buyOrders: [level("9"), level("8"), level("7")],
    sellOrders: [level("12"), level("11"), level("10")],
};
const bn = (v: string) => new BigNumber(v);

describe("routeOrder: buy against the sells (best ask 10)", () => {
    it("below the best ask: a create paying the maker fee", () => {
        expect(routeOrder(book, true, bn("9.5"), bn("50"))).toEqual({kind: 'create', fee: 'maker', fillsAtPrice: false});
    });

    it("exactly the best ask: a create at that price paying the taker fee", () => {
        expect(routeOrder(book, true, bn("10"), bn("50"))).toEqual({kind: 'create', fee: 'taker', fillsAtPrice: true});
        // more than the level holds: still one create, the leftover rests at 10
        expect(routeOrder(book, true, bn("10"), bn("500"))).toEqual({kind: 'create', fee: 'taker', fillsAtPrice: true});
    });

    it("beyond the best ask: fills the levels up to the price, best first", () => {
        expect(routeOrder(book, true, bn("11"), bn("150"))).toEqual({
            kind: 'fill',
            fee: 'taker',
            orders: [level("10"), level("11", "50")],
        });
        expect(routeOrder(book, true, bn("10.5"), bn("500"))).toEqual({kind: 'fill', fee: 'taker', orders: [level("10")]});
    });
});

describe("routeOrder: sell against the buys (best bid 9)", () => {
    it("above the best bid: a create paying the maker fee", () => {
        expect(routeOrder(book, false, bn("9.5"), bn("50"))).toEqual({kind: 'create', fee: 'maker', fillsAtPrice: false});
    });

    it("exactly the best bid: a create at that price paying the taker fee", () => {
        expect(routeOrder(book, false, bn("9"), bn("50"))).toEqual({kind: 'create', fee: 'taker', fillsAtPrice: true});
        expect(routeOrder(book, false, bn("9"), bn("500"))).toEqual({kind: 'create', fee: 'taker', fillsAtPrice: true});
    });

    it("beyond the best bid: fills the levels down to the price, best first", () => {
        expect(routeOrder(book, false, bn("8"), bn("150"))).toEqual({
            kind: 'fill',
            fee: 'taker',
            orders: [level("9"), level("8", "50")],
        });
    });
});

describe("routeOrder edge cases", () => {
    it("an empty opposite side is a maker create", () => {
        const empty = {buyOrders: [], sellOrders: []};
        expect(routeOrder(empty, true, bn("10"), bn("1"))).toEqual({kind: 'create', fee: 'maker', fillsAtPrice: false});
        expect(routeOrder(empty, false, bn("10"), bn("1"))).toEqual({kind: 'create', fee: 'maker', fillsAtPrice: false});
    });

    it("an invalid price or amount matches nothing", () => {
        expect(matchingLevels(book, true, bn("NaN"), bn("1"))).toEqual([]);
        expect(matchingLevels(book, true, bn("11"), bn("0"))).toEqual([]);
        expect(hasOppositeLevelAtPrice(book, true, bn("0"))).toBe(false);
    });

    it("compares the price the message carries, numerically", () => {
        const decimals = {buyOrders: [], sellOrders: [level("10.000")]};
        expect(hasOppositeLevelAtPrice(decimals, true, bn("10"))).toBe(true);
        // a different side's level at that price does not make it a taker
        expect(hasOppositeLevelAtPrice(decimals, false, bn("10"))).toBe(false);
    });
});
