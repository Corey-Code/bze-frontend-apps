import {useState} from "react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import {ctxWith, DAO_ADDRESS, FOURTH, OTHER, STAKE_DAO, THIRD, WALLET} from "@/test/composer-fixtures";
import {membersEntry} from "@/lib/actions/members";
import {rulesEntry} from "@/lib/actions/rules";
import type {ActionContext, ActionFields} from "@/lib/actions/types";
import {MembersForm, RulesForm} from "./forms";

// DAO members: WALLET and OTHER

/** A form as the composer drives it: the fields live in state, and every change is reported. */
const Harness = ({form: Form, initial, ctx, onFields}: {
    form: typeof MembersForm;
    initial: ActionFields;
    ctx: ActionContext;
    onFields?: (fields: ActionFields) => void;
}) => {
    const [fields, setFields] = useState(initial);
    return (
        <ChakraProvider value={defaultSystem}>
            <Form
                fields={fields}
                onChange={(next) => { setFields(next); onFields?.(next); }}
                ctx={ctx}
                error={membersEntry.validate(fields, ctx)}
                renderActions={() => null}
            />
        </ChakraProvider>
    );
};

const renderMembers = (initial: ActionFields = {add: "", remove: ""}, ctx = ctxWith()) => {
    const onFields = vi.fn();
    const view = render(<Harness form={MembersForm} initial={initial} ctx={ctx} onFields={onFields} />);
    return {...view, onFields, last: () => onFields.mock.lastCall?.[0] as ActionFields};
};

const rows = () => screen.queryAllByTestId(/^member-row-\d+$/);
const typeAddress = (i: number, value: string) => fireEvent.change(screen.getByTestId(`member-row-address-${i}`), {target: {value}});
const pickKind = (i: number, value: "add" | "remove") => fireEvent.change(screen.getByTestId(`member-row-kind-${i}`), {target: {value}});
const kindOf = (i: number) => (screen.getByTestId(`member-row-kind-${i}`) as HTMLSelectElement).value;
const addressOf = (i: number) => (screen.getByTestId(`member-row-address-${i}`) as HTMLInputElement).value;

describe("the members form: one row per address", () => {
    it("starts with one empty Add row, mono with the bze1… placeholder", () => {
        renderMembers();
        expect(rows()).toHaveLength(1);
        expect(kindOf(0)).toBe("add");
        expect(addressOf(0)).toBe("");
        expect(screen.getByTestId("member-row-address-0").getAttribute("placeholder")).toBe("bze1…");
        expect(screen.queryByRole("textbox", {name: /^Add$|^Remove$/})).toBeNull();
    });

    it("adds a row with + Add another, and an empty row stays out of the lists", () => {
        const {last} = renderMembers();
        typeAddress(0, THIRD);
        fireEvent.click(screen.getByTestId("member-row-add"));
        expect(rows()).toHaveLength(2);
        expect(kindOf(1)).toBe("add");
        expect(last()).toEqual({add: THIRD, remove: ""});

        typeAddress(1, FOURTH);
        expect(last()).toEqual({add: `${THIRD}\n${FOURTH}`, remove: ""});
    });

    it("removes a row, and removing the last one leaves one empty Add row", () => {
        const {last} = renderMembers({add: `${THIRD}\n${FOURTH}`, remove: ""});
        expect(rows()).toHaveLength(2);
        fireEvent.click(screen.getByTestId("member-row-remove-0"));
        expect(rows()).toHaveLength(1);
        expect(addressOf(0)).toBe(FOURTH);
        expect(last()).toEqual({add: FOURTH, remove: ""});

        fireEvent.click(screen.getByTestId("member-row-remove-0"));
        expect(rows()).toHaveLength(1);
        expect(kindOf(0)).toBe("add");
        expect(addressOf(0)).toBe("");
        expect(last()).toEqual({add: "", remove: ""});
    });

    it("switching a row to Remove moves its address to the remove list", () => {
        const {last} = renderMembers();
        typeAddress(0, OTHER);
        pickKind(0, "remove");
        expect(last()).toEqual({add: "", remove: OTHER});
        expect(screen.queryByTestId("member-row-error-0")).toBeNull();
    });

    it.each([
        ["an invalid address", "add" as const, "cosmos1abc", "Not a valid BZE address."],
        ["Remove of someone who isn't a member", "remove" as const, THIRD, "Not a member."],
        ["Add of someone who already is", "add" as const, WALLET, "Already a member."],
        ["Add of the DAO itself", "add" as const, DAO_ADDRESS, "The DAO cannot be a member of itself."],
    ])("shows %s under that row", (_, kind, address, message) => {
        renderMembers();
        pickKind(0, kind);
        typeAddress(0, address);
        expect(screen.getByTestId("member-row-error-0").textContent).toBe(message);
        // the row says it: the same problem is not repeated under the form
        expect(screen.queryByTestId("action-error")).toBeNull();
    });

    it("shows the same address twice under the second row, whatever its kind", () => {
        renderMembers();
        typeAddress(0, THIRD);
        fireEvent.click(screen.getByTestId("member-row-add"));
        pickKind(1, "remove");
        typeAddress(1, THIRD.toUpperCase());
        expect(screen.queryByTestId("member-row-error-0")).toBeNull();
        expect(screen.getByTestId("member-row-error-1").textContent).toBe("This address is already in another row.");
    });

    it("keeps the form's other problems under the form", () => {
        renderMembers({add: "", remove: `${WALLET}\n${OTHER}`});
        expect(screen.getByTestId("action-error").textContent).toMatch(/at least one member/);
    });

    it("reads a restored draft back as rows, adds first", () => {
        const {onFields} = renderMembers({add: `${THIRD}, ${FOURTH}`, remove: OTHER});
        expect(rows()).toHaveLength(3);
        expect([kindOf(0), kindOf(1), kindOf(2)]).toEqual(["add", "add", "remove"]);
        expect([addressOf(0), addressOf(1), addressOf(2)]).toEqual([THIRD, FOURTH, OTHER]);
        expect(onFields).not.toHaveBeenCalled();
    });

    it("reads the Leave shortcut draft as one Remove row with the wallet", () => {
        renderMembers({add: "", remove: WALLET});
        expect(rows()).toHaveLength(1);
        expect(kindOf(0)).toBe("remove");
        expect(addressOf(0)).toBe(WALLET);
        expect(screen.queryByTestId("member-row-error-0")).toBeNull();
    });

    it("rows round-trip to the draft's two lists, which the action builds from", () => {
        const {last} = renderMembers({add: "", remove: WALLET});
        fireEvent.click(screen.getByTestId("member-row-add"));
        typeAddress(1, THIRD);
        expect(last()).toEqual({add: THIRD, remove: WALLET});
        expect(membersEntry.build(last(), ctxWith()).value).toMatchObject({add: [THIRD], remove: [WALLET]});
    });

    it("shows a short result line, the vote rules behind its tip", () => {
        renderMembers({add: THIRD, remove: ""});
        expect(screen.getByTestId("members-result").textContent).toBe("Result: 3 members (1–128)");
        const tip = screen.getByRole("button", {name: "About member changes"});
        expect(screen.queryByRole("status")).toBeNull();
        fireEvent.click(tip);
        const text = screen.getByRole("status").textContent ?? "";
        expect(text).toContain("votes on open proposals drop to 0");
        expect(text).toContain("vote only on proposals submitted after they join");
    });

    it("typing into row 2 while row 1 is empty keeps row 1, and row 2 stays second", () => {
        const {last} = renderMembers();
        fireEvent.click(screen.getByTestId("member-row-add"));
        typeAddress(1, THIRD);
        expect(rows()).toHaveLength(2);
        expect(addressOf(0)).toBe("");
        expect(addressOf(1)).toBe(THIRD);
        expect(last()).toEqual({add: THIRD, remove: ""});
        typeAddress(1, FOURTH);
        expect(rows()).toHaveLength(2);
        expect(addressOf(0)).toBe("");
        expect(addressOf(1)).toBe(FOURTH);
    });

    it("removing a middle row keeps the other rows, their values and their inputs", () => {
        renderMembers();
        typeAddress(0, THIRD);
        fireEvent.click(screen.getByTestId("member-row-add"));
        typeAddress(1, "half typed");
        fireEvent.click(screen.getByTestId("member-row-add"));
        pickKind(2, "remove");
        typeAddress(2, OTHER);
        const first = screen.getByTestId("member-row-address-0");
        const third = screen.getByTestId("member-row-address-2");

        fireEvent.click(screen.getByTestId("member-row-remove-1"));
        expect(rows()).toHaveLength(2);
        expect([addressOf(0), addressOf(1)]).toEqual([THIRD, OTHER]);
        expect([kindOf(0), kindOf(1)]).toEqual(["add", "remove"]);
        // each row keeps its own element: the third row's input moved up, it was not the second one refilled
        expect(screen.getByTestId("member-row-address-0")).toBe(first);
        expect(screen.getByTestId("member-row-address-1")).toBe(third);
    });

    it("renders the Remove-of-a-non-member and Add-of-a-member errors on their rows", () => {
        renderMembers({add: WALLET, remove: THIRD});
        expect(screen.getByTestId("member-row-error-0").textContent).toBe("Already a member.");
        expect(screen.getByTestId("member-row-error-1").textContent).toBe("Not a member.");
    });

    it("the count ignores an invalid Add row", () => {
        renderMembers();
        typeAddress(0, "bze1notanaddress");
        expect(screen.getByTestId("members-result").textContent).toBe("Result: 2 members (1–128)");
        fireEvent.click(screen.getByTestId("member-row-add"));
        typeAddress(1, THIRD);
        expect(screen.getByTestId("members-result").textContent).toBe("Result: 3 members (1–128)");
    });

    it("splits several pasted addresses into one row each, of the row's kind", () => {
        const {last} = renderMembers();
        fireEvent.click(screen.getByTestId("member-row-add"));
        pickKind(1, "remove");
        fireEvent.paste(screen.getByTestId("member-row-address-1"), {clipboardData: {getData: () => `${WALLET}\n${OTHER}, ${THIRD} `}});
        expect(rows()).toHaveLength(4);
        expect([kindOf(0), kindOf(1), kindOf(2), kindOf(3)]).toEqual(["add", "remove", "remove", "remove"]);
        expect([addressOf(0), addressOf(1), addressOf(2), addressOf(3)]).toEqual(["", WALLET, OTHER, THIRD]);
        expect(last()).toEqual({add: "", remove: `${WALLET}\n${OTHER}\n${THIRD}`});
    });

    it("a paste of one address is an ordinary paste", () => {
        const {onFields} = renderMembers();
        fireEvent.paste(screen.getByTestId("member-row-address-0"), {clipboardData: {getData: () => THIRD}});
        expect(rows()).toHaveLength(1);
        expect(onFields).not.toHaveBeenCalled();
    });

    it("says 1 member in the singular", () => {
        renderMembers({add: "", remove: WALLET});
        expect(screen.getByTestId("members-result").textContent).toBe("Result: 1 member (1–128)");
    });
});

describe("the change-the-rules form", () => {
    const {scrollTo, scrollIntoView} = Element.prototype;
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        Element.prototype.scrollTo = scrollTo;
        Element.prototype.scrollIntoView = scrollIntoView;
    });
    beforeEach(() => {
        // jsdom lacks what Chakra's Select (zag) touches
        Element.prototype.scrollTo = vi.fn();
        Element.prototype.scrollIntoView = vi.fn();
        vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    });
    const renderRules = (ctx = ctxWith()) => {
        const onFields = vi.fn();
        const view = render(<Harness form={RulesForm} initial={rulesEntry.initialFields(ctx)} ctx={ctx} onFields={onFields} />);
        return {...view, onFields, last: () => onFields.mock.lastCall?.[0] as ActionFields};
    };

    it("has no intro note and one short faint line on when the rules apply", () => {
        renderRules();
        expect(screen.queryByTestId("rules-note")).toBeNull();
        expect(document.body.textContent).not.toContain("Prefilled with today");
        expect(document.body.textContent).not.toContain("Proposals already open keep the rules");
        expect(screen.getByTestId("rules-applies").textContent).toBe("Applies to proposals submitted after this one passes.");
        expect(screen.queryByTestId("rules-sentence")).toBeNull();
    });

    it("its explanations open on click and name the term", () => {
        renderRules();
        const [tip] = screen.getAllByRole("button", {name: "About Turnout"});
        fireEvent.click(tip);
        expect(screen.getByRole("status").textContent).toBe("Quorum: the share of all members that must vote.");
    });

    it("starts on Current rules, the first preset, with nothing marked as edited", () => {
        renderRules();
        const cards = within(screen.getByRole("radiogroup", {name: "Rules preset"})).getAllByRole("radio");
        // a member list has no token: no Token community preset
        expect(cards.map((c) => c.querySelector("strong")?.textContent)).toEqual(["Current rules", "Small council", "Simple majority"]);
        expect(screen.getByTestId("preset-current").getAttribute("aria-checked")).toBe("true");
        expect(screen.queryByTestId("rules-edited")).toBeNull();
        expect((screen.getAllByLabelText("Turnout")[0] as HTMLInputElement).value).toBe("40");
    });

    it("an edit is compared with today's rules, and Reset to current brings them back", () => {
        const {last} = renderRules();
        fireEvent.change(screen.getAllByLabelText("Turnout")[0], {target: {value: "45"}});
        expect(last()).toMatchObject({preset: "current", quorumPct: "45"});
        expect(screen.getByTestId("rules-edited").textContent).toContain("Changed from the current rules · 1 field");
        expect(screen.getByTestId("rules-quorumPct").textContent).toContain("Edited · was 40 %");
        fireEvent.click(screen.getByRole("button", {name: "Reset to current"}));
        expect(last()).toEqual(rulesEntry.initialFields(ctxWith()));
        expect(screen.queryByTestId("rules-edited")).toBeNull();
    });

    it("a preset fills every field, and the marks still show what it changes from today's rules", () => {
        const {last} = renderRules();
        fireEvent.click(screen.getByTestId("preset-simple-majority"));
        expect(last()).toMatchObject({preset: "simple-majority", votingDays: "7", allowExpedite: "false"});
        expect(screen.getByTestId("rules-edited").textContent).toMatch(/^Changed from the current rules · \d+ fields/);
        expect(screen.getByTestId("rules-votingDays").textContent).toContain("Edited · was 3 days");
    });

    it("offers the app's coins with BZE pinned first, when the context has them", () => {
        const coins = [
            {denom: "factory/bze1x/ulmn", ticker: "ULMN", name: "Lumen", type: "Factory"},
            {denom: "ibc/atom", ticker: "ATOM", name: "Cosmos Hub", type: "IBC"},
            {denom: "ubze", ticker: "BZE", name: "BeeZee", type: "Native"},
        ];
        renderRules(ctxWith({coins}));
        fireEvent.click(screen.getByTestId("rules-cost-coin"));
        const listed = within(screen.getByTestId("rules-cost-coin-list")).getAllByRole("option").map((o) => o.querySelector("strong")?.textContent);
        expect(listed).toEqual(["BZE", "ATOM", "ULMN"]);
    });

    describe("a Stakers DAO", () => {
        const HONEY = "factory/bze1x/honey";
        const stakeCtx = (supply: string | undefined) => ctxWith({
            dao: STAKE_DAO,
            sources: [{kind: "sr", id: "000000000017", stakingDenom: HONEY, lock: 7, staked: "1000", own: "0"}],
            supplyOf: (d) => (d === HONEY ? supply : undefined),
        });

        it("is offered the Token community preset too", () => {
            renderRules(stakeCtx("20000000"));
            const cards = within(screen.getByRole("radiogroup", {name: "Rules preset"})).getAllByRole("radio");
            expect(cards.map((c) => c.querySelector("strong")?.textContent)).toEqual(["Current rules", "Small council", "Simple majority", "Token community"]);
        });

        it("a supply that loads after the card was picked fills the deposit, and the card is not edited", async () => {
            const onFields = vi.fn();
            const tree = (ctx: ActionContext) => <Harness form={RulesForm} initial={rulesEntry.initialFields(ctx)} ctx={ctx} onFields={onFields} />;
            const view = render(tree(stakeCtx(undefined)));
            fireEvent.click(screen.getByTestId("preset-token-community"));
            expect(onFields.mock.lastCall?.[0]).toMatchObject({preset: "token-community", depositAmount: "", depositDenom: ""});
            view.rerender(tree(stakeCtx("20000000")));
            await waitFor(() => expect(onFields.mock.lastCall?.[0]).toMatchObject({preset: "token-community", depositAmount: "1000", depositDenom: HONEY}));
            expect(screen.queryByTestId("preset-edited")).toBeNull();
        });

        it("the Token community deposit is in the staked token and follows its supply", () => {
            const {last} = renderRules(stakeCtx("20000000"));
            fireEvent.click(screen.getByTestId("preset-token-community"));
            expect(last()).toMatchObject({preset: "token-community", depositAmount: "1000", depositDenom: HONEY});
            cleanup();
            const bigger = renderRules(stakeCtx("640000000"));
            fireEvent.click(screen.getByTestId("preset-token-community"));
            expect(bigger.last()).toMatchObject({preset: "token-community", depositAmount: "30000", depositDenom: HONEY});
        });
    });

    it("an amount is read in the exponent of the coin picked, and an unknown coin is refused", () => {
        const WHOLE = "factory/bze1x/whole";
        const coins = [
            {denom: "ubze", ticker: "BZE", name: "BeeZee", type: "Native"},
            {denom: WHOLE, ticker: "WHOLE", name: "Whole", type: "Factory"},
            {denom: "factory/bze1x/ulmn", ticker: "ULMN", name: "Lumen", type: "Factory"},
        ];
        const ctx = ctxWith({
            coins,
            decimalsOf: (d) => (d === "ubze" ? 6 : d === WHOLE ? 0 : null),
            ticker: (d) => coins.find((c) => c.denom === d)?.ticker ?? d,
        });
        const {last} = renderRules(ctx);
        fireEvent.change(screen.getByLabelText("Proposal cost amount"), {target: {value: "1.5"}});
        expect(screen.getByTestId("rules-cost").querySelector("[data-testid=rules-field-error]")).toBeNull();
        expect(rulesEntry.validate(last(), ctx)).toBeUndefined();

        fireEvent.click(screen.getByTestId("rules-cost-coin"));
        fireEvent.click(screen.getByTestId(`rules-cost-coin-option-${WHOLE}`));
        expect(last()).toMatchObject({costAmount: "1.5", costDenom: WHOLE});
        expect(screen.getByTestId("rules-cost").textContent).toContain("WHOLE has no decimals.");
        expect(rulesEntry.validate(last(), ctx)).toMatch(/at most 0 decimals/);

        fireEvent.click(screen.getByTestId("rules-cost-coin"));
        fireEvent.click(screen.getByTestId("rules-cost-coin-option-factory/bze1x/ulmn"));
        expect(screen.getByTestId("rules-cost").textContent).toContain("This coin's details haven't loaded yet.");
        expect(rulesEntry.validate(last(), ctx)).toBe("This coin's details haven't loaded yet.");
    });
});
