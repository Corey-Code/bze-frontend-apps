import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ReactNode } from "react";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import type { Asset } from "@bze/bze-ui-kit";

// The order submit path of the trading page: which message goes out for a typed price against the
// book, and what the form looks like after the tx. Both book sides are fed from the mocks, in the
// order the chain returns them (sells lowest price first, buys highest price first), and each
// query returns a fresh copy because the page reverses the sell list it receives.
const { mocks, MARKET, MARKET_ID } = vi.hoisted(() => {
    const BASE = "factory/bze1creator/utok";
    return {
        mocks: {
            tx: vi.fn(), buy: [] as unknown[], sell: [] as unknown[], error: vi.fn(),
            // trading fees and per-denom balances; a denom missing from balances holds plenty
            fees: {} as Record<string, { denom: string; amount: string }>,
            balances: {} as Record<string, string>,
            // when set, the book queries never answer (the book stays unloaded)
            bookPending: false,
        },
        MARKET: { base: BASE, quote: "ubze" },
        MARKET_ID: `${BASE}/ubze`,
    };
});

vi.mock("@interchain-kit/react", () => ({
    useChain: () => ({ address: "bze1owner" }),
}));

vi.mock("@/hooks/useNavigation", () => ({
    useNavigationWithParams: () => ({ idParam: MARKET_ID, toExchangePage: vi.fn() }),
}));

vi.mock("@/components/ui/trading/chart", () => ({ LightweightChart: () => null }));

vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    const asset = (denom: string, ticker: string): Asset => ({
        type: "Factory", denom, decimals: 6, name: ticker, ticker, logo: "", stable: false, verified: true, supply: 1000n,
    });
    const assets: Record<string, Asset> = { [MARKET.base]: asset(MARKET.base, "TOK"), ubze: asset("ubze", "BZE") };
    const gasFee = { denom: "ubze", amount: new BigNumber(0), displayAmount: new BigNumber(0), ticker: "BZE", isNative: true, isLoading: false };
    return {
        ...actual,
        useMarket: () => ({ market: MARKET, marketId: MARKET_ID, marketData: undefined, isLoading: false }),
        // The markets have loaded, so the page shows the market, not the not-found card.
        useAssetsContext: () => ({ isLoadingData: false, isLoading: false }),
        useAsset: (denom: string) => ({ asset: assets[denom], isLoading: false }),
        useBalance: (denom: string) => ({ balance: { denom, amount: new BigNumber(0) } }),
        useBalances: () => ({ getBalanceByDenom: (denom: string) => ({ denom, amount: new BigNumber(mocks.balances[denom] ?? "1000000000000") }) }),
        useAssetPrice: () => ({ totalUsdValue: () => new BigNumber(0), hasPrice: false }),
        useBZETx: () => ({ tx: mocks.tx }),
        useTradingFees: () => ({ fees: mocks.fees, isLoading: false }),
        useToast: () => ({ toast: { error: mocks.error, success: vi.fn(), info: vi.fn(), clickableSuccess: vi.fn() } }),
        useConnectionType: () => ({ connectionType: undefined }),
        useMaxSpendable: () => ({ inputValue: "0", displayAmount: new BigNumber(0), amount: new BigNumber(0), gasFee, isLoading: false }),
        useGasFeeEstimator: () => ({ estimate: () => gasFee }),
        useFeeEstimate: (fee?: { denom: string; amount: string }) => ({ isPreferredSelected: false, isLoading: false, resolvedFee: fee }),
        usePausedMessages: () => ({ paused: [], isPaused: false }),
        useHaltedDenoms: () => ({
            haltedDenoms: new Set<string>(),
            isDenomHalted: () => false,
            isMarketHalted: () => false,
            isPoolHalted: () => false,
            isLoading: false,
        }),
        getMarketBuyOrders: () => mocks.bookPending ? new Promise(() => {}) : Promise.resolve({ list: [...mocks.buy] }),
        getMarketSellOrders: async () => ({ list: [...mocks.sell] }),
        getMarketHistory: async () => ({ list: [] }),
        getAddressHistory: async () => [],
        getAddressFullMarketOrders: async () => [],
        getTradingViewIntervals: async () => [],
        FeeEstimateRow: () => null,
    };
});

import TradingPage from "./page";

const sellLevel = (price: string, amount = "1000000") => ({ market_id: MARKET_ID, order_type: "sell", amount, price });
const buyLevel = (price: string, amount = "1000000") => ({ market_id: MARKET_ID, order_type: "buy", amount, price });

type Msg = { typeUrl: string; value: { orderType: string; price?: string; amount?: string; orders?: { price: string; amount: string }[] } };
type TxOptions = { onSuccess?: (r: unknown) => void };

const fill = (form: HTMLElement, label: string, value: string) =>
    fireEvent.change(within(form).getByLabelText(label), { target: { value } });

function renderPage() {
    return render(<TradingPage />, {
        wrapper: ({ children }: { children: ReactNode }) => (
            <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>
        ),
    });
}

// Types a price and an amount into one form once the book has loaded, and submits it.
async function submit(side: "Buy" | "Sell", price: string, amount: string) {
    const form = await screen.findByRole("group", { name: `${side} TOK` });
    await waitFor(() => expect(within(form).getByRole("button", { name: `${side} TOK` })).toBeEnabled());
    fill(form, "Price", price);
    fill(form, "Amount", amount);
    fireEvent.click(within(form).getByRole("button", { name: `${side} TOK` }));

    return form;
}

const sentMessages = (): Msg[] => mocks.tx.mock.calls[0][0];

// a tx the chain accepted: onSuccess runs with a response that has no order events
const succeed = () => mocks.tx.mockImplementation(async (_msgs: unknown, options?: TxOptions) => {
    options?.onSuccess?.({ txhash: "H", height: 1, code: 0, events: [{ type: "transfer", attributes: [] }] });
    return true;
});

beforeEach(() => {
    mocks.tx.mockReset();
    mocks.tx.mockResolvedValue(true);
    mocks.error.mockReset();
    mocks.buy = [];
    mocks.sell = [];
    mocks.fees = {};
    mocks.balances = {};
    mocks.bookPending = false;
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ tx_response: { events: [] } }) })));
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("limit order against one price level", () => {
    it("fills the single matched level with one MsgFillOrders and places no leftover", async () => {
        mocks.sell = [sellLevel("1"), sellLevel("2")];
        renderPage();

        await submit("Buy", "1.5", "3");

        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        const msgs = sentMessages();
        expect(msgs).toHaveLength(1);
        expect(msgs[0].typeUrl).toBe("/bze.tradebin.MsgFillOrders");
        expect(msgs[0].value.orderType).toBe("sell");
        // capped at the level's amount: the other 2 TOK are not placed at 1.5 nor at 1
        expect(msgs[0].value.orders).toEqual([{ price: "1", amount: "1000000" }]);
        expect(msgs.some(m => m.typeUrl === "/bze.tradebin.MsgCreateOrder")).toBe(false);
    });

    it("fills only the typed amount when it is below the level's amount", async () => {
        mocks.sell = [sellLevel("1"), sellLevel("2")];
        renderPage();

        await submit("Buy", "1.5", "0.5");

        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        const msgs = sentMessages();
        expect(msgs).toHaveLength(1);
        expect(msgs[0].typeUrl).toBe("/bze.tradebin.MsgFillOrders");
        expect(msgs[0].value.orders).toEqual([{ price: "1", amount: "500000" }]);
    });

    it("keeps a single MsgCreateOrder at the typed price when nothing matches", async () => {
        mocks.sell = [sellLevel("2")];
        renderPage();

        await submit("Buy", "1", "2");

        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        const msgs = sentMessages();
        expect(msgs).toHaveLength(1);
        expect(msgs[0].typeUrl).toBe("/bze.tradebin.MsgCreateOrder");
        expect(msgs[0].value).toMatchObject({ orderType: "buy", price: "1", amount: "2000000" });
    });
});

describe("limit order on a book with a single price level", () => {
    it("buys from the only sell level instead of refusing the price", async () => {
        mocks.sell = [sellLevel("1")];
        renderPage();

        await submit("Buy", "2", "0.5");

        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        expect(mocks.error).not.toHaveBeenCalled();
        const msgs = sentMessages();
        expect(msgs).toHaveLength(1);
        expect(msgs[0].typeUrl).toBe("/bze.tradebin.MsgFillOrders");
        expect(msgs[0].value.orders).toEqual([{ price: "1", amount: "500000" }]);
    });

    it("sells to the only buy level instead of refusing the price", async () => {
        mocks.buy = [buyLevel("2")];
        renderPage();

        await submit("Sell", "1", "0.5");

        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        expect(mocks.error).not.toHaveBeenCalled();
        const msgs = sentMessages();
        expect(msgs).toHaveLength(1);
        expect(msgs[0].typeUrl).toBe("/bze.tradebin.MsgFillOrders");
        expect(msgs[0].value.orderType).toBe("buy");
        expect(msgs[0].value.orders).toEqual([{ price: "2", amount: "500000" }]);
    });
});

// At exactly the best opposite price the form sends a MsgCreateOrder (the chain fills that level
// and rests the leftover); only a price beyond it sends MsgFillOrders. The chain charges a create
// the taker fee when an opposite order rests at its price, so the balance check must use it too.
describe("limit order at exactly the best opposite price", () => {
    const HINT = "Your order first fills the orders already at this price. Anything left stays on the book as your order.";
    const fees = { takerFee: { denom: "ubze", amount: "1000000" }, makerFee: { denom: "ubze", amount: "1" } };

    it("a buy at the best ask is one MsgCreateOrder at that price for the full amount, with the hint", async () => {
        mocks.sell = [sellLevel("1"), sellLevel("2")];
        renderPage();

        const form = await submit("Buy", "1", "3");

        expect(within(form).getByText(HINT)).toBeInTheDocument();
        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        const msgs = sentMessages();
        expect(msgs).toHaveLength(1);
        expect(msgs[0].typeUrl).toBe("/bze.tradebin.MsgCreateOrder");
        expect(msgs[0].value).toMatchObject({ orderType: "buy", price: "1", amount: "3000000" });
    });

    it("a sell at the best bid is one MsgCreateOrder at that price for the full amount, with the hint", async () => {
        mocks.buy = [buyLevel("2"), buyLevel("1")];
        renderPage();

        const form = await submit("Sell", "2", "3");

        expect(within(form).getByText(HINT)).toBeInTheDocument();
        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        const msgs = sentMessages();
        expect(msgs).toHaveLength(1);
        expect(msgs[0].typeUrl).toBe("/bze.tradebin.MsgCreateOrder");
        expect(msgs[0].value).toMatchObject({ orderType: "sell", price: "2", amount: "3000000" });
    });

    it("a price short of the best level shows no hint", async () => {
        mocks.sell = [sellLevel("2")];
        renderPage();

        const form = await submit("Buy", "1", "3");

        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        expect(within(form).queryByText(HINT)).toBeNull();
    });

    it("a buy at the best ask is checked against the taker fee", async () => {
        mocks.sell = [sellLevel("1")];
        mocks.fees = fees;
        // 2 BZE spent: enough for the maker fee on top, not for the taker fee
        mocks.balances = { ubze: "2500000" };
        renderPage();

        await submit("Buy", "1", "2");

        await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("Not enough BZE left for the network and trading fees"));
        expect(mocks.tx).not.toHaveBeenCalled();
    });

    it("a sell at the best bid is checked against the taker fee", async () => {
        mocks.buy = [buyLevel("1")];
        mocks.fees = fees;
        mocks.balances = { ubze: "500000" };
        renderPage();

        await submit("Sell", "1", "2");

        await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("Not enough BZE left for the network and trading fees"));
        expect(mocks.tx).not.toHaveBeenCalled();
    });

    it("checks against the taker fee while the book has not loaded", async () => {
        mocks.bookPending = true;
        mocks.fees = fees;
        mocks.balances = { ubze: "2500000" };
        renderPage();

        await submit("Buy", "1", "2");

        await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("Not enough BZE left for the network and trading fees"));
        expect(mocks.tx).not.toHaveBeenCalled();
    });

    it("a price short of the best level is checked against the maker fee", async () => {
        mocks.sell = [sellLevel("2")];
        mocks.fees = fees;
        mocks.balances = { ubze: "2500000" };
        renderPage();

        await submit("Buy", "1", "2");

        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        expect(mocks.error).not.toHaveBeenCalled();
        expect(sentMessages()[0].typeUrl).toBe("/bze.tradebin.MsgCreateOrder");
    });

    it("a price beyond the best level fills it with MsgFillOrders", async () => {
        mocks.buy = [buyLevel("2"), buyLevel("1")];
        renderPage();

        const form = await submit("Sell", "1.5", "0.5");

        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        expect(sentMessages()[0].typeUrl).toBe("/bze.tradebin.MsgFillOrders");
        expect(sentMessages()[0].value.orders).toEqual([{ price: "2", amount: "500000" }]);
        expect(within(form).queryByText(HINT)).toBeNull();
    });
});

// The chain fills MsgFillOrders entries in the order they are sent and does not check that the
// best price comes first, so the form must send them best first.
describe("fill order of the matched price levels", () => {
    it("a buy fills the lowest sell price first", async () => {
        mocks.sell = [sellLevel("1"), sellLevel("2"), sellLevel("3")];
        renderPage();

        await submit("Buy", "2.5", "3");

        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        expect(sentMessages()[0].value.orders).toEqual([
            { price: "1", amount: "1000000" },
            { price: "2", amount: "1000000" },
        ]);
    });

    it("a sell fills the highest buy price first", async () => {
        mocks.buy = [buyLevel("3"), buyLevel("2"), buyLevel("1")];
        renderPage();

        await submit("Sell", "1.5", "3");

        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        expect(sentMessages()[0].value.orderType).toBe("buy");
        expect(sentMessages()[0].value.orders).toEqual([
            { price: "3", amount: "1000000" },
            { price: "2", amount: "1000000" },
        ]);
    });
});

describe("order form after the tx", () => {
    it("clears amount and total and keeps the price after a successful order, leaving the other form alone", async () => {
        mocks.sell = [sellLevel("1"), sellLevel("2")];
        succeed();
        renderPage();

        const sell = await screen.findByRole("group", { name: "Sell TOK" });
        fill(sell, "Price", "7");
        fill(sell, "Amount", "4");
        const buy = await submit("Buy", "1.5", "3");

        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(within(buy).getByLabelText("Amount")).toHaveValue(""));
        expect(within(buy).getByLabelText("Total")).toHaveValue("");
        expect(within(buy).getByLabelText("Price")).toHaveValue("1.5");

        expect(within(sell).getByLabelText("Price")).toHaveValue("7");
        expect(within(sell).getByLabelText("Amount")).toHaveValue("4");
        expect(within(sell).getByLabelText("Total")).toHaveValue("28");
    });

    it("keeps the form as it is when the tx fails", async () => {
        mocks.sell = [sellLevel("1"), sellLevel("2")];
        mocks.tx.mockResolvedValue(false);
        renderPage();

        const buy = await submit("Buy", "1.5", "3");

        await waitFor(() => expect(mocks.tx).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(within(buy).getByRole("button", { name: "Buy TOK" })).toBeEnabled());
        expect(within(buy).getByLabelText("Price")).toHaveValue("1.5");
        expect(within(buy).getByLabelText("Amount")).toHaveValue("3");
        expect(within(buy).getByLabelText("Total")).toHaveValue("4.5");
    });

    it("recomputes the match hint from the book reloaded after a successful order", async () => {
        mocks.sell = [sellLevel("1"), sellLevel("2"), sellLevel("3")];
        renderPage();

        const buy = await screen.findByRole("group", { name: "Buy TOK" });
        await waitFor(() => expect(within(buy).getByRole("button", { name: "Buy TOK" })).toBeEnabled());
        fill(buy, "Price", "2.5");
        fill(buy, "Amount", "3");
        expect(await within(buy).findByText("Match orders with price from 1 to 2")).toBeInTheDocument();

        // a sell that matches nothing succeeds; by then the book has moved
        mocks.tx.mockImplementation(async (_msgs: unknown, options?: TxOptions) => {
            mocks.sell = [sellLevel("2", "500000"), sellLevel("2.4"), sellLevel("3")];
            options?.onSuccess?.({ txhash: "H", height: 1, code: 0, events: [{ type: "transfer", attributes: [] }] });
            return true;
        });
        await submit("Sell", "10", "1");

        // the buy form was not touched, yet its hint follows the reloaded book
        expect(await within(buy).findByText("Match orders with price from 2 to 2.4")).toBeInTheDocument();
        expect(within(buy).queryByText("Match orders with price from 1 to 2")).toBeNull();
    });
});
