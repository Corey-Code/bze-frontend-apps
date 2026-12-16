import {useState} from "react";
import {describe, expect, it, vi} from "vitest";
import {fireEvent, render, screen, within} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import type {CoinOption} from "@bze/bze-ui-kit";
import {ctxWith, OTHER} from "@/test/composer-fixtures";
import {payEntry} from "@/lib/actions/pay";
import type {ActionContext, ActionFields} from "@/lib/actions/types";
import {ACTION_FORMS} from "./action-forms";

const PayForm = ACTION_FORMS.pay;
const LP = "ulp_7";

const known: CoinOption[] = [
    {denom: "ubze", ticker: "BZE", name: "BeeZee", type: "Native", logo: "https://example.test/bze.png"},
    {denom: "factory/bze1x/ulmn", ticker: "ULMN", name: "Lumen", type: "Factory"},
    {denom: LP, ticker: "LP 7", name: "BZE / ULMN pool", type: "LP"},
    {denom: "factory/bze1x/unheld", ticker: "NOPE", name: "Not held", type: "Factory"},
];

const treasury = [
    {denom: "ubze", amount: "250000000"},
    {denom: "factory/bze1x/ulmn", amount: "42"},
    {denom: LP, amount: "9000000"},
];

const decimals = (denom: string) => (denom === "ubze" || denom === LP ? 6 : denom === "factory/bze1x/uwei" ? 18 : null);
const ticker = (denom: string) => ({ubze: "BZE", [LP]: "LP 7"}[denom] ?? "ULMN");

const Harness = ({ctx, initial, onFields}: {ctx: ActionContext; initial: ActionFields; onFields?: (f: ActionFields) => void}) => {
    const [fields, setFields] = useState(initial);
    return (
        <ChakraProvider value={defaultSystem}>
            <PayForm fields={fields} onChange={(next) => { setFields(next); onFields?.(next); }} ctx={ctx} error={payEntry.validate(fields, ctx)} renderActions={() => null} />
        </ChakraProvider>
    );
};

const renderPay = (over: Partial<ActionContext> = {}, initial: ActionFields = {denom: "ubze", amount: "", to: OTHER}) => {
    const onFields = vi.fn();
    const ctx = ctxWith({treasury, knownCoins: known, decimalsOf: decimals, ticker, ...over});
    render(<Harness ctx={ctx} initial={initial} onFields={onFields} />);
    return {onFields, last: () => onFields.mock.lastCall?.[0] as ActionFields};
};

const open = () => fireEvent.click(screen.getByTestId("pay-denom"));
const optionDenoms = () => within(screen.getByTestId("pay-denom-list")).getAllByRole("option").map((o) => o.getAttribute("data-testid")?.replace("pay-denom-option-", ""));

describe("the pay form's coin field", () => {
    it("lists the treasury's coins only, the one held most first", () => {
        renderPay({treasury: [{denom: "factory/bze1x/ulmn", amount: "42"}, {denom: "ubze", amount: "250000000"}, {denom: LP, amount: "9000000"}]});
        open();
        // BZE 250 and LP 9 in display units; ULMN has unknown decimals, so its 42 base units sort between them
        expect(optionDenoms()).toEqual(["ubze", "factory/bze1x/ulmn", LP]);
        expect(screen.queryByTestId("pay-denom-option-factory/bze1x/unheld")).toBeNull();
    });

    it("shows the treasury's amount of each coin and no pinned group", () => {
        renderPay();
        open();
        const list = screen.getByTestId("pay-denom-list");
        expect(within(screen.getByTestId("pay-denom-option-ubze")).getByTestId("coin-balance")).toHaveTextContent("250");
        expect(within(screen.getByTestId("pay-denom-option-factory/bze1x/ulmn")).getByTestId("coin-balance")).toHaveTextContent("42");
        expect(within(list).queryByText("Suggested")).toBeNull();
        expect(within(list).queryByRole("separator")).toBeNull();
    });

    it("marks an LP share the treasury holds with the LP pill", () => {
        renderPay();
        open();
        expect(within(screen.getByTestId(`pay-denom-option-${LP}`)).getByText("LP")).toBeTruthy();
        expect(within(screen.getByTestId("pay-denom-option-ubze")).queryByText("LP")).toBeNull();
    });

    it("draws the coin's name next to its ticker", () => {
        renderPay();
        open();
        expect(within(screen.getByTestId("pay-denom-option-ubze")).getByText("BeeZee")).toBeTruthy();
    });

    it("picks the coin, and the Treasury holds line follows it", () => {
        const {last} = renderPay();
        expect(screen.getByTestId("pay-held")).toHaveTextContent("Treasury holds 250 BZE.");
        open();
        fireEvent.click(screen.getByTestId("pay-denom-option-factory/bze1x/ulmn"));
        expect(last().denom).toBe("factory/bze1x/ulmn");
        expect(screen.getByTestId("pay-held")).toHaveTextContent("Treasury holds 42 ULMN.");
    });
});

describe("the pay form's Max button", () => {
    it("fills the treasury's full amount of the chosen coin, and again after another pick", () => {
        const {last} = renderPay();
        fireEvent.click(screen.getByTestId("pay-max"));
        expect(last().amount).toBe("250");
        expect((screen.getByTestId("pay-amount") as HTMLInputElement).value).toBe("250");

        open();
        fireEvent.click(screen.getByTestId(`pay-denom-option-${LP}`));
        fireEvent.click(screen.getByTestId("pay-max"));
        expect(last().amount).toBe("9");
    });

    it("writes the base amount of a coin whose decimals the app does not know", () => {
        const {last} = renderPay({}, {denom: "factory/bze1x/ulmn", amount: "", to: OTHER});
        fireEvent.click(screen.getByTestId("pay-max"));
        expect(last().amount).toBe("42");
    });
});

describe("the pay form's Max button on extreme amounts", () => {
    it("writes a plain number for a dust balance of an 18-decimal coin", () => {
        const {last} = renderPay({treasury: [{denom: "factory/bze1x/uwei", amount: "50000000000"}]}, {denom: "factory/bze1x/uwei", amount: "", to: OTHER});
        fireEvent.click(screen.getByTestId("pay-max"));
        expect(last().amount).toBe("0.00000005");
        expect(screen.getByTestId("pay-held")).toHaveTextContent("Treasury holds 0.00000005");
    });

    it("writes a plain number for a base amount of 1e21 or more", () => {
        const {last} = renderPay({treasury: [{denom: "factory/bze1x/ulmn", amount: "1000000000000000000000"}]}, {denom: "factory/bze1x/ulmn", amount: "", to: OTHER});
        fireEvent.click(screen.getByTestId("pay-max"));
        expect(last().amount).toBe("1000000000000000000000");
    });
});

describe("the pay form's unreadable and empty treasury", () => {
    it("says the treasury could not be read, and offers nothing to pick or fill", () => {
        renderPay({treasury: null}, {denom: "", amount: "", to: ""});
        expect(screen.getByText(/so its tokens cannot be listed/i)).toBeTruthy();
        expect(screen.getByTestId("pay-denom")).toBeDisabled();
        expect(screen.getByTestId("pay-denom")).toHaveTextContent("Unavailable");
        expect(screen.getByTestId("pay-max")).toBeDisabled();
        expect(screen.queryByTestId("pay-held")).toBeNull();
    });

    it("on a phone Amount and To share one column that can shrink below a full address", () => {
        renderPay({}, {denom: "ubze", amount: "250", to: OTHER});
        const grid = screen.getByTestId("pay-grid");
        expect(grid).toHaveStyle({display: "grid", gridTemplateColumns: "minmax(0, 1fr)"});
        expect(grid).toContainElement(screen.getByTestId("pay-to"));
        expect(grid).toContainElement(screen.getByTestId("pay-amount"));
    });

    it("an empty treasury shows 'No tokens' and a disabled field", () => {
        renderPay({treasury: []}, {denom: "", amount: "", to: ""});
        expect(screen.getByTestId("pay-denom")).toBeDisabled();
        expect(screen.getByTestId("pay-denom")).toHaveTextContent("No tokens");
        expect(screen.getByTestId("pay-max")).toBeDisabled();
    });
});
