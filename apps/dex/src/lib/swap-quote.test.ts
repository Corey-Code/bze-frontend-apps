import { describe, it, expect, vi } from "vitest";
import BigNumber from "bignumber.js";
import { createAmmRouter } from "@bze/bze-ui-kit";
import type { LiquidityPoolSDKType } from "@bze/bzejs/bze/tradebin/store";
import {
    exactOutputOvershoot,
    parseAmountInput,
    quoteExactInput,
    quoteExactOutput,
    quoteSwap,
    SWAP_MAX_HOPS,
    swapRates,
    type SwapRouter,
} from "./swap-quote";

function pool(id: string, base: string, quote: string, reserveBase: string, reserveQuote: string, fee = "0.003"): LiquidityPoolSDKType {
    return {
        id,
        base,
        quote,
        lp_denom: `ulp${id}`,
        creator: "bze1creator",
        fee,
        reserve_base: reserveBase,
        reserve_quote: reserveQuote,
        stable: false,
    };
}

// 5,000,000 BZE against 1,000 USDC: ~0.0002 USDC per BZE, so selling BZE for USDC has an
// input/output ratio of ~5,000 — far beyond the 10x bracket the old reverse search assumed.
const bzeUsdc = pool("1", "ubze", "uusdc", "5000000000000", "1000000000");
// A second hop for multi-hop quotes: 1,000 USDC against 100 ATOM.
const usdcAtom = pool("2", "uusdc", "uatom", "1000000000", "100000000");

/** The chain's single-hop output: fee and output truncated to whole micro units, like `swapTokens`. */
function constantProductOut(reserveIn: string, reserveOut: string, amountIn: BigNumber, fee = "0.003"): BigNumber {
    const feeAmount = amountIn.multipliedBy(fee).integerValue(BigNumber.ROUND_FLOOR);
    const inAfterFee = amountIn.minus(feeAmount);
    return inAfterFee.multipliedBy(reserveOut).dividedBy(new BigNumber(reserveIn).plus(inAfterFee)).integerValue(BigNumber.ROUND_FLOOR);
}

describe("parseAmountInput", () => {
    it("accepts positive numbers only", () => {
        expect(parseAmountInput("1000")?.toFixed()).toBe("1000");
        expect(parseAmountInput("0.5")?.toFixed()).toBe("0.5");
        expect(parseAmountInput("")).toBeNull();
        expect(parseAmountInput("0")).toBeNull();
        expect(parseAmountInput("-1")).toBeNull();
        expect(parseAmountInput("abc")).toBeNull();
        expect(parseAmountInput(".")).toBeNull();
    });
});

describe("quoteExactInput", () => {
    it("prices the sold amount through the pool", () => {
        const router = createAmmRouter([bzeUsdc]);
        const amountIn = new BigNumber("1000000000"); // 1000 BZE

        const quote = quoteExactInput(router, "ubze", "uusdc", amountIn);

        expect(quote).not.toBeNull();
        expect(quote!.amountIn).toBe(amountIn);
        // 1,000 BZE: fee 3,000,000, real 997,000,000, floor(997e6 * 1e9 / (5e12 + 997e6)) = 199,360.
        expect(quote!.amountOut.toFixed()).toBe("199360");
        expect(quote!.amountOut.toFixed()).toBe(constantProductOut(bzeUsdc.reserve_base, bzeUsdc.reserve_quote, amountIn).toFixed());
        expect(quote!.route.route).toEqual(["1"]);
    });

    it("is null when no pool connects the assets", () => {
        const router = createAmmRouter([bzeUsdc]);
        expect(quoteExactInput(router, "ubze", "uatom", new BigNumber(1000))).toBeNull();
    });
});

describe("quoteExactOutput", () => {
    it("finds the smallest whole-micro input that buys the target, even at a 5000:1 price ratio", () => {
        const router = createAmmRouter([bzeUsdc]);
        const target = new BigNumber("197332"); // 0.197332 USDC

        const quote = quoteExactOutput(router, "ubze", "uusdc", target);

        expect(quote).not.toBeNull();
        expect(quote!.amountIn.isInteger()).toBe(true);
        expect(quote!.amountOut.gte(target)).toBe(true);
        // One micro less no longer reaches the target: the input is minimal.
        const oneLess = quoteExactInput(router, "ubze", "uusdc", quote!.amountIn.minus(1));
        expect(oneLess!.amountOut.lt(target)).toBe(true);
        // Sanity: ~0.197 USDC costs on the order of 1000 BZE here.
        expect(quote!.amountIn.shiftedBy(-6).toNumber()).toBeGreaterThan(900);
        expect(quote!.amountIn.shiftedBy(-6).toNumber()).toBeLessThan(1100);
    });

    it("works in the cheap direction too, where the first guess already overshoots", () => {
        const router = createAmmRouter([bzeUsdc]);
        const target = new BigNumber("1000000000"); // 1000 BZE

        const quote = quoteExactOutput(router, "uusdc", "ubze", target);

        expect(quote).not.toBeNull();
        expect(quote!.amountOut.gte(target)).toBe(true);
        const oneLess = quoteExactInput(router, "uusdc", "ubze", quote!.amountIn.minus(1));
        expect(oneLess!.amountOut.lt(target)).toBe(true);
    });

    it("rounds a fractional micro target up, so the user never gets less than typed", () => {
        const router = createAmmRouter([bzeUsdc]);

        const quote = quoteExactOutput(router, "uusdc", "ubze", new BigNumber("1000000000.4"));

        expect(quote!.amountOut.gte("1000000001")).toBe(true);
    });

    it("bisects on whole-unit outputs, so the input bought is what the chain pays", () => {
        const router = createAmmRouter([bzeUsdc]);
        const target = new BigNumber("199360");

        const quote = quoteExactOutput(router, "ubze", "uusdc", target);

        expect(quote).not.toBeNull();
        expect(quote!.amountOut.isInteger()).toBe(true);
        expect(quote!.amountOut.toFixed()).toBe(constantProductOut(bzeUsdc.reserve_base, bzeUsdc.reserve_quote, quote!.amountIn).toFixed());
        expect(quote!.amountOut.gte(target)).toBe(true);
        expect(constantProductOut(bzeUsdc.reserve_base, bzeUsdc.reserve_quote, quote!.amountIn.minus(1)).lt(target)).toBe(true);
    });

    it("routes through several pools, growing past a first guess the chain would refuse", () => {
        const router = createAmmRouter([bzeUsdc, usdcAtom]);
        const target = new BigNumber("1000000"); // 1 ATOM

        // The first guess, 1 BZE, buys 199 uusdc whose second-hop fee truncates to 0: no route for
        // that input, which must not end the search.
        expect(router.findOptimalRoute("ubze", "uatom", target, SWAP_MAX_HOPS)).toBeNull();

        const quote = quoteExactOutput(router, "ubze", "uatom", target);

        expect(quote).not.toBeNull();
        expect(quote!.route.route).toEqual(["1", "2"]);
        expect(quote!.amountOut.isInteger()).toBe(true);
        expect(quote!.amountOut.gte(target)).toBe(true);
        const oneLess = quoteExactInput(router, "ubze", "uatom", quote!.amountIn.minus(1));
        expect(oneLess!.amountOut.lt(target)).toBe(true);
    });

    it("is null when the pools cannot deliver the target at any price", () => {
        const router = createAmmRouter([bzeUsdc]);
        // More USDC than the pool holds.
        expect(quoteExactOutput(router, "ubze", "uusdc", new BigNumber("2000000000"))).toBeNull();
    });

    it("is null for a missing route or a non-positive target", () => {
        const router = createAmmRouter([bzeUsdc]);
        expect(quoteExactOutput(router, "ubze", "uatom", new BigNumber(1000))).toBeNull();
        expect(quoteExactOutput(router, "ubze", "uusdc", new BigNumber(0))).toBeNull();
        expect(quoteExactOutput(router, "ubze", "uusdc", new BigNumber(-5))).toBeNull();
    });

    it("stops growing the bracket when the output stalls instead of looping", () => {
        // A router whose output never grows past 100, whatever the input.
        const findOptimalRoute = vi.fn((_f: string, _t: string, amountIn: BigNumber) => ({
            route: ["x"], path: ["a", "b"], pools: [], priceImpact: new BigNumber(0), totalFees: new BigNumber(0), feesPerHop: [],
            expectedOutput: BigNumber.min(amountIn, 100),
        }));
        const router: SwapRouter = { findOptimalRoute };

        expect(quoteExactOutput(router, "a", "b", new BigNumber(1000))).toBeNull();
        expect(findOptimalRoute.mock.calls.length).toBeLessThan(10);
        expect(findOptimalRoute).toHaveBeenCalledWith("a", "b", expect.anything(), SWAP_MAX_HOPS);
    });
});

describe("quoteSwap", () => {
    it("dispatches on the typed side", () => {
        const router = createAmmRouter([bzeUsdc]);
        const amount = new BigNumber("1000000000");

        const bySold = quoteSwap(router, { fromDenom: "ubze", toDenom: "uusdc", side: "from", amount });
        const byBought = quoteSwap(router, { fromDenom: "uusdc", toDenom: "ubze", side: "to", amount });

        expect(bySold!.amountIn).toBe(amount);
        expect(byBought!.amountOut.gte(amount)).toBe(true);
    });

    it("refuses the same asset on both sides and non-positive amounts", () => {
        const router = createAmmRouter([bzeUsdc]);
        expect(quoteSwap(router, { fromDenom: "ubze", toDenom: "ubze", side: "from", amount: new BigNumber(1) })).toBeNull();
        expect(quoteSwap(router, { fromDenom: "ubze", toDenom: "uusdc", side: "from", amount: new BigNumber(0) })).toBeNull();
        expect(quoteSwap(router, { fromDenom: "ubze", toDenom: "uusdc", side: "to", amount: new BigNumber(NaN) })).toBeNull();
    });
});

describe("quotes do not depend on what was quoted before", () => {
    // Mainnet's reserves when the form showed a 43 % price impact: the thin route through CTL
    // wins for small amounts and is far worse for large ones.
    const pools = [
        pool("deep", "uusdc", "ubze", "2713223193", "6548411597254", "0.001"),
        pool("thin-1", "uctl", "ubze", "2394257896228", "71632801980", "0.002"),
        pool("thin-2", "uctl", "uusdc", "535991826238", "6822671", "0.002"),
    ];
    const typedAmounts = ["0.01", "0.1", "1", "10", "100", "1000", "10000"];
    const requests = {
        "selling BZE": { fromDenom: "ubze", toDenom: "uusdc", side: "from" },
        "buying BZE": { fromDenom: "uusdc", toDenom: "ubze", side: "to" },
    } as const;
    const summary = (quote: ReturnType<typeof quoteSwap>) =>
        quote && { amountIn: quote.amountIn.toFixed(), amountOut: quote.amountOut.toFixed(), path: quote.route.path };

    describe.each(Object.entries(requests))("%s", (_name, request) => {
        it.each([
            ["typing digit by digit", typedAmounts],
            ["deleting digit by digit", [...typedAmounts].reverse()],
        ])("gives every amount the quote of a fresh form, %s", (_order, amounts) => {
            const router = createAmmRouter(pools);

            for (const typed of amounts) {
                const amount = new BigNumber(typed).shiftedBy(6);
                expect(summary(quoteSwap(router, { ...request, amount })))
                    .toEqual(summary(quoteSwap(createAmmRouter(pools), { ...request, amount })));
            }
        });
    });

    it("prices both directions of a flip alike, after a small quote on the same pools", () => {
        const router = createAmmRouter(pools);
        const bze = new BigNumber(10_000).shiftedBy(6);
        quoteSwap(router, { fromDenom: "ubze", toDenom: "uusdc", side: "from", amount: new BigNumber(1).shiftedBy(6) });

        const bought = quoteSwap(router, { fromDenom: "uusdc", toDenom: "ubze", side: "to", amount: bze })!;
        const sold = quoteSwap(router, { fromDenom: "ubze", toDenom: "uusdc", side: "from", amount: bze })!;

        // Buying back and forth only loses two pool fees and a little depth.
        expect(sold.amountOut.dividedBy(bought.amountIn).toNumber()).toBeGreaterThan(0.99);
        expect(sold.amountOut.toFixed()).toBe("4132881");
    });
});

describe("swapRates", () => {
    const quote = (amountIn: string, amountOut: string) =>
        ({ route: {} as never, amountIn: new BigNumber(amountIn), amountOut: new BigNumber(amountOut) });

    it("gives both prices in whole tokens, each the inverse of the other", () => {
        // 1,000 BZE (6 decimals) buys 2 ATOM (8 decimals).
        const rates = swapRates(quote("1000000000", "200000000"), 6, 8);

        expect(rates.perSold!.toFixed()).toBe("0.002");
        expect(rates.perBought!.toFixed()).toBe("500");
    });

    it("prices from the quote's micro amounts, so a derived sold amount is used as quoted", () => {
        const rates = swapRates(quote("3", "1000000"), 6, 6);

        expect(rates.perSold!.toFixed()).toBe(new BigNumber(1).dividedBy("0.000003").toFixed());
        expect(rates.perBought!.toFixed()).toBe("0.000003");
    });

    it("drops the price whose denominator is zero instead of dividing by it", () => {
        const noOutput = swapRates(quote("1000000", "0"), 6, 6);
        expect(noOutput.perSold!.toFixed()).toBe("0");
        expect(noOutput.perBought).toBeNull();

        const noInput = swapRates(quote("0", "1000000"), 6, 6);
        expect(noInput.perSold).toBeNull();
        expect(noInput.perBought!.toFixed()).toBe("0");
    });
});

/**
 * A router like the chain's on a 0.2 % pool: inputs under 500 micro truncate the fee to zero, so
 * there is no route for them; above that, each micro of input buys 77.875 micro (rounded down).
 */
function dustRouter(): SwapRouter {
    return {
        findOptimalRoute: vi.fn((_f: string, _t: string, amountIn: BigNumber) => amountIn.lt(500) ? null : {
            route: ["1"], path: ["uusdc", "uctl"], pools: [], priceImpact: new BigNumber(0), totalFees: new BigNumber(0), feesPerHop: [],
            expectedOutput: amountIn.multipliedBy("77.875").integerValue(BigNumber.ROUND_FLOOR),
        }),
    };
}

// 1,000 USDC against 77,875,000 CTL (~77.875 CTL per USDC), and a 1:1 USDC/MID pool, all at 0.2 %.
const usdcCtl = pool("10", "uusdc", "uctl", "1000000000", "77875000000000", "0.002");
const usdcMid = pool("11", "uusdc", "umid", "1000000000", "1000000000", "0.002");
const midCtl = pool("12", "umid", "uctl", "1000000000", "77875000000000", "0.002");

describe("quoteExactOutput below the smallest swap the chain accepts", () => {
    it("buys a tiny target with the smallest routable input, which buys far more than the target", () => {
        const quote = quoteExactOutput(dustRouter(), "uusdc", "uctl", new BigNumber(1000));

        expect(quote!.amountIn.toFixed()).toBe("500");
        expect(quote!.amountOut.toFixed()).toBe("38937");
        expect(exactOutputOvershoot(quote!, new BigNumber(1000))).toBe(true);
    });

    it("has no extra overshoot for a target above what the smallest swap buys", () => {
        const target = new BigNumber(100000);
        const quote = quoteExactOutput(dustRouter(), "uusdc", "uctl", target);

        // ceil(100000 / 77.875) = 1285 buys floor(100069.375) = 100069; 1284 buys only 99991.
        expect(quote!.amountIn.toFixed()).toBe("1285");
        expect(quote!.amountOut.gte(target)).toBe(true);
        expect(exactOutputOvershoot(quote!, target)).toBe(false);
    });

    it("still needs the smallest swap for a target just under what it buys, which is no overshoot", () => {
        const target = new BigNumber(38900);
        const quote = quoteExactOutput(dustRouter(), "uusdc", "uctl", target);

        expect(quote!.amountIn.toFixed()).toBe("500");
        expect(exactOutputOvershoot(quote!, target)).toBe(false);
    });

    it("needs the same smallest swap to buy exactly what it bought, so the form can take that amount", () => {
        const router = createAmmRouter([usdcCtl]);
        const first = quoteExactOutput(router, "uusdc", "uctl", new BigNumber(1000000))!;

        const again = quoteExactOutput(router, "uusdc", "uctl", first.amountOut)!;

        expect(again.amountIn.toFixed()).toBe(first.amountIn.toFixed());
        expect(again.amountOut.toFixed()).toBe(first.amountOut.toFixed());
        expect(exactOutputOvershoot(again, first.amountOut)).toBe(false);
    });

    it("does the same on the real router, with the fee floor of a 0.2 % pool", () => {
        const router = createAmmRouter([usdcCtl]);
        const target = new BigNumber(1000000); // 1 CTL

        const quote = quoteExactOutput(router, "uusdc", "uctl", target);

        expect(quote!.amountIn.toFixed()).toBe("500");
        expect(quote!.amountOut.gt(new BigNumber(38).shiftedBy(6))).toBe(true);
        expect(router.findOptimalRoute("uusdc", "uctl", new BigNumber(499), SWAP_MAX_HOPS)).toBeNull();
        expect(exactOutputOvershoot(quote!, target)).toBe(true);
    });

    it("overshoots on a multi-hop route whose second hop needs a larger input", () => {
        const router = createAmmRouter([usdcMid, midCtl]);
        const target = new BigNumber(1000000); // 1 CTL

        const quote = quoteExactOutput(router, "uusdc", "uctl", target);

        expect(quote!.route.route).toEqual(["11", "12"]);
        // 500 uusdc buys 498 umid, too little for the second hop's fee, so more is needed.
        expect(quote!.amountIn.gt(500)).toBe(true);
        expect(quoteExactInput(router, "uusdc", "uctl", quote!.amountIn.minus(1))).toBeNull();
        expect(quote!.amountOut.gt(new BigNumber(38).shiftedBy(6))).toBe(true);
        expect(exactOutputOvershoot(quote!, target)).toBe(true);
    });
});

describe("exactOutputOvershoot", () => {
    const quote = (amountIn: string, amountOut: string) =>
        ({ route: { pools: [] } as never, amountIn: new BigNumber(amountIn), amountOut: new BigNumber(amountOut) });

    it("is false for an exact match", () => {
        expect(exactOutputOvershoot(quote("1000", "77875"), new BigNumber(77875))).toBe(false);
    });

    it("is false for an excess within what one micro of input buys", () => {
        // ~78 out per micro in: an excess up to two steps plus a micro is rounding.
        expect(exactOutputOvershoot(quote("1000", "77875"), new BigNumber(77875 - 1))).toBe(false);
        expect(exactOutputOvershoot(quote("1000", "77875"), new BigNumber(77875 - 77))).toBe(false);
        expect(exactOutputOvershoot(quote("1000", "77875"), new BigNumber(77875 - 157))).toBe(false);
        // A fractional target is rounded up first, like the search does.
        expect(exactOutputOvershoot(quote("1000", "77875"), new BigNumber("77874.2"))).toBe(false);
    });

    it("is false on real quotes, including the 5000:1 direction where one input micro buys ~5000", () => {
        const router = createAmmRouter([bzeUsdc, usdcAtom]);
        const cases: [string, string, BigNumber][] = [
            ["uusdc", "ubze", new BigNumber(1000).shiftedBy(6)],
            ["ubze", "uusdc", new BigNumber(100000)],
            ["ubze", "uatom", new BigNumber(1000000)],
            ["uatom", "ubze", new BigNumber(100).shiftedBy(6)],
        ];
        for (const [from, to, target] of cases) {
            const q = quoteExactOutput(router, from, to, target)!;
            expect(q.amountOut.gt(target) || q.amountOut.eq(target)).toBe(true);
            expect(exactOutputOvershoot(q, target)).toBe(false);
        }
    });

    it("is false for the coarse steps of a multi-hop route through an asset worth more per micro than both ends", () => {
        // BZE -> USDC -> CTL: ~5,000 ubze make one uusdc, which buys ~77,875 uctl, so the output
        // moves in steps of ~77,875 uctl while the average rate is only ~15 uctl per ubze.
        const router = createAmmRouter([bzeUsdc, usdcCtl]);
        const target = new BigNumber(100).shiftedBy(6); // 100 CTL

        const q = quoteExactOutput(router, "ubze", "uctl", target)!;

        expect(q.route.route).toEqual(["1", "10"]);
        expect(q.amountOut.minus(target).gt(q.amountOut.dividedBy(q.amountIn).multipliedBy(2).plus(1))).toBe(true);
        expect(exactOutputOvershoot(q, target)).toBe(false);
    });

    it("is false on normal quotes through 5 % pools, the chain's highest fee, even on a coarse middle hop", () => {
        const bzeUsdcHigh = pool("21", "ubze", "uusdc", "5000000000000", "1000000000", "0.05");
        const usdcCtlHigh = pool("22", "uusdc", "uctl", "1000000000", "77875000000000", "0.05");
        const router = createAmmRouter([bzeUsdcHigh, usdcCtlHigh]);
        const cases: [string, string, BigNumber][] = [
            ["ubze", "uctl", new BigNumber(100).shiftedBy(6)],
            ["ubze", "uctl", new BigNumber(5).shiftedBy(6)],
            ["uusdc", "uctl", new BigNumber(100).shiftedBy(6)],
            ["uctl", "ubze", new BigNumber(1000).shiftedBy(6)],
        ];
        for (const [from, to, target] of cases) {
            const q = quoteExactOutput(router, from, to, target)!;
            expect(q.amountOut.gte(target)).toBe(true);
            expect(exactOutputOvershoot(q, target)).toBe(false);
        }
    });

    it("still catches the smallest swap of a 5 % pool buying far more than typed", () => {
        // At 5 % the fee truncates to zero under 20 micros: 20 uusdc buy ~1.48 CTL.
        const router = createAmmRouter([pool("22", "uusdc", "uctl", "1000000000", "77875000000000", "0.05")]);
        const target = new BigNumber(100000); // 0.1 CTL

        const q = quoteExactOutput(router, "uusdc", "uctl", target)!;

        expect(q.amountIn.toFixed()).toBe("20");
        expect(exactOutputOvershoot(q, target)).toBe(true);
    });

    it("is true when the smallest swap buys far more than the target", () => {
        expect(exactOutputOvershoot(quote("500", "38937"), new BigNumber(1000))).toBe(true);
        expect(exactOutputOvershoot(quote("500", "38940000"), new BigNumber(1000000))).toBe(true);
    });

    it("is false for a non-positive target or input", () => {
        expect(exactOutputOvershoot(quote("500", "38937"), new BigNumber(0))).toBe(false);
        expect(exactOutputOvershoot(quote("0", "38937"), new BigNumber(1))).toBe(false);
    });
});
