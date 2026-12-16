import {useState} from "react";
import {describe, expect, it, vi} from "vitest";
import {fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import {ctxWith, DAO, OTHER, STAKE_DAO, SUB_DAO, THIRD, WALLET} from "@/test/composer-fixtures";
import type {ActionContext, ActionDraft} from "@/lib/actions/types";
import {composeAction} from "@/lib/actions/compose-action";
import {findAction} from "@/lib/actions/registry";
import {truncateAddress} from "@bze/bze-ui-kit";
import type {StaleNomination} from "@/lib/propose/relations";
import {TOKEN_ICONS} from "@/components/proposal/what-it-does";
import {ActionsList, type ListWording} from "./actions-list";

vi.mock("@bze/bze-ui-kit", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@bze/bze-ui-kit")>()),
    useToast: () => ({toast: vi.fn()}),
}));

const formatCoin = (c: {denom: string; amount: string}) => `${c.amount} ${c.denom}`;

/** The composer's list (`staged`): the drafts live in state, what they compose to is read back. */
const Harness = ({ctx, onDrafts = () => {}, stale, start = [], onEditing, wording, maxActions = 16}: {ctx: ActionContext; onDrafts?: (drafts: ActionDraft[]) => void; stale?: StaleNomination[]; start?: ActionDraft[]; onEditing?: (open: boolean) => void; wording?: ListWording; maxActions?: number}) => {
    const [drafts, setDrafts] = useState<ActionDraft[]>(start);
    return (
        <ChakraProvider value={defaultSystem}>
            <ActionsList
                staged
                wallet={WALLET}
                drafts={drafts}
                composed={drafts.map((d) => composeAction(d, ctx, findAction))}
                ctx={ctx}
                maxActions={maxActions}
                wording={wording}
                formatCoin={formatCoin}
                onChange={(next) => { setDrafts(next); onDrafts(next); }}
                staleNominations={stale}
                onEditing={onEditing}
            />
        </ChakraProvider>
    );
};

const openPicker = async () => {
    fireEvent.click(screen.getByTestId("add-action"));
    return screen.findByTestId("action-picker");
};
/** The picker closes once an entry is picked; wait until its dialog is gone, so a later picker is not mistaken for it. */
const pickerGone = () => waitFor(() => expect(screen.queryByTestId("action-picker")).toBeNull());
const choose = async (testId: string) => {
    const picker = await openPicker();
    fireEvent.click(within(picker).getByTestId(testId));
    await pickerGone();
};
const type = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), {target: {value}});

describe("the staged list: a form card first, the list only on Add to proposal", () => {
    it("adds a payment once it is complete, as a numbered card read back from the message", async () => {
        let drafts: ActionDraft[] = [];
        render(<Harness ctx={ctxWith()} onDrafts={(d) => { drafts = d; }} />);
        await choose("add-pay");
        const editor = screen.getByTestId("action-editor");
        expect(editor).toHaveTextContent("Pay from the treasury");
        expect(editor).toHaveTextContent("Paid from the DAO's address");
        expect(editor).not.toHaveTextContent(/Msg|cosmos\.bank/);
        type("pay-amount", "1.5");
        type("pay-to", OTHER);
        // nothing is in the list until it is added
        expect(drafts).toEqual([]);
        expect(screen.queryByTestId("action-row")).toBeNull();

        fireEvent.click(screen.getByTestId("action-commit"));
        expect(drafts).toHaveLength(1);
        expect(screen.queryByTestId("action-editor")).toBeNull();
        const row = screen.getByTestId("action-row");
        expect(row).toHaveTextContent(/^1/);
        expect(within(row).getByTestId("action-card-title")).toHaveTextContent("Pay from the treasury");
        expect(within(row).getByTestId("action-preview")).toHaveTextContent(`1500000 ubze to ${truncateAddress(OTHER)}`);
    });

    it("Cancel leaves the list as it was", async () => {
        let drafts: ActionDraft[] = [];
        render(<Harness ctx={ctxWith()} onDrafts={(d) => { drafts = d; }} />);
        await choose("add-pay");
        type("pay-amount", "2");
        fireEvent.click(screen.getByTestId("action-cancel"));
        expect(drafts).toEqual([]);
        expect(screen.queryByTestId("action-editor")).toBeNull();
        expect(screen.getByTestId("add-action")).toBeTruthy();
    });

    it("an invalid action is not added: the attempt shows why", async () => {
        let drafts: ActionDraft[] = [];
        render(<Harness ctx={ctxWith()} onDrafts={(d) => { drafts = d; }} />);
        await choose("add-pay");
        // untouched, no error is shown yet
        expect(screen.queryByTestId("action-error")).toBeNull();
        fireEvent.click(screen.getByTestId("action-commit"));
        expect(drafts).toEqual([]);
        expect(screen.getByTestId("action-error")).toBeTruthy();
        expect(screen.getByTestId("action-editor")).toBeTruthy();
    });

    it("Edit reopens the form on the card's place; Cancel keeps the old action, Save changes replaces it", async () => {
        let drafts: ActionDraft[] = [];
        const start: ActionDraft[] = [{key: "a1", type: "pay", fields: {denom: "ubze", amount: "1", to: OTHER}}];
        render(<Harness ctx={ctxWith()} start={start} onDrafts={(d) => { drafts = d; }} />);
        fireEvent.click(screen.getByTestId("action-edit"));
        type("pay-amount", "3");
        fireEvent.click(screen.getByTestId("action-cancel"));
        expect(screen.getByTestId("action-preview")).toHaveTextContent("1000000 ubze");

        fireEvent.click(screen.getByTestId("action-edit"));
        type("pay-amount", "3");
        expect(screen.getByTestId("action-commit")).toHaveTextContent("Save changes");
        fireEvent.click(screen.getByTestId("action-commit"));
        expect(drafts).toEqual([{key: "a1", type: "pay", fields: {denom: "ubze", amount: "3", to: OTHER}}]);
        expect(screen.getByTestId("action-preview")).toHaveTextContent("3000000 ubze");
    });

    it("Move up swaps an action with the one before it; the first cannot move", () => {
        let drafts: ActionDraft[] = [];
        const start: ActionDraft[] = [
            {key: "a1", type: "pay", fields: {denom: "ubze", amount: "1", to: OTHER}},
            {key: "a2", type: "pay", fields: {denom: "ubze", amount: "2", to: THIRD}},
        ];
        render(<Harness ctx={ctxWith()} start={start} onDrafts={(d) => { drafts = d; }} />);
        const ups = screen.getAllByTestId("action-move-up");
        expect(ups[0]).toBeDisabled();
        fireEvent.click(ups[1]);
        expect(drafts.map((d) => d.key)).toEqual(["a2", "a1"]);
    });

    it("while a form card is open the other cards cannot move, open or go, and the page is told", async () => {
        const onEditing = vi.fn();
        const start: ActionDraft[] = [
            {key: "a1", type: "pay", fields: {denom: "ubze", amount: "1", to: OTHER}},
            {key: "a2", type: "pay", fields: {denom: "ubze", amount: "2", to: THIRD}},
            {key: "a3", type: "pay", fields: {denom: "ubze", amount: "3", to: THIRD}},
        ];
        render(<Harness ctx={ctxWith()} start={start} onEditing={onEditing} />);
        fireEvent.click(screen.getAllByTestId("action-edit")[1]);
        expect(onEditing).toHaveBeenLastCalledWith(true);
        const rows = screen.getAllByTestId("action-row");
        expect(rows).toHaveLength(2);
        for (const row of rows) {
            expect(within(row).getByTestId("action-move-up")).toBeDisabled();
            expect(within(row).getByTestId("action-edit")).toBeDisabled();
            expect(within(row).getByTestId("action-remove")).toBeDisabled();
        }
        fireEvent.click(screen.getByTestId("action-cancel"));
        expect(onEditing).toHaveBeenLastCalledWith(false);
        expect(screen.getAllByTestId("action-edit")[0]).not.toBeDisabled();
    });

    it("removing the middle card keeps the other two in order", () => {
        let drafts: ActionDraft[] = [];
        const start: ActionDraft[] = [
            {key: "a1", type: "pay", fields: {denom: "ubze", amount: "1", to: OTHER}},
            {key: "a2", type: "pay", fields: {denom: "ubze", amount: "2", to: THIRD}},
            {key: "a3", type: "pay", fields: {denom: "ubze", amount: "3", to: THIRD}},
        ];
        render(<Harness ctx={ctxWith()} start={start} onDrafts={(d) => { drafts = d; }} />);
        fireEvent.click(screen.getAllByTestId("action-remove")[1]);
        expect(drafts.map((d) => d.key)).toEqual(["a1", "a3"]);
        const previews = screen.getAllByTestId("action-preview");
        expect(previews).toHaveLength(2);
        expect(previews[0]).toHaveTextContent("1000000 ubze");
        expect(previews[1]).toHaveTextContent("3000000 ubze");
        expect(screen.getAllByTestId("action-row").map((r) => r.textContent?.charAt(0))).toEqual(["1", "2"]);
    });

    it("a card whose action went invalid says why", () => {
        const start: ActionDraft[] = [{key: "a1", type: "pay", fields: {denom: "ubze", amount: "1", to: "nobody"}}];
        render(<Harness ctx={ctxWith()} start={start} />);
        expect(within(screen.getByTestId("action-row")).getByTestId("action-error")).toBeTruthy();
    });

    it("names the wallet (you) on a members card", () => {
        const start: ActionDraft[] = [{key: "a1", type: "update-members", fields: {add: "", remove: WALLET}}];
        render(<Harness ctx={ctxWith()} start={start} />);
        expect(screen.getByTestId("action-preview")).toHaveTextContent(`Remove ${truncateAddress(WALLET)} (you)`);
    });

    it("titles the list Actions, with no caption", () => {
        render(<Harness ctx={ctxWith()} />);
        expect(screen.getByTestId("actions-header")).toHaveTextContent(/^Actions$/);
        expect(screen.getByTestId("actions-editor")).not.toHaveTextContent("What it does if it passes");
        expect(screen.getByTestId("actions-editor")).not.toHaveTextContent("in this order");
    });

    it("an empty list says nothing runs, above Add an action; it goes once an action is added", () => {
        const empty = render(<Harness ctx={ctxWith()} />);
        const line = screen.getByTestId("no-actions");
        expect(line).toHaveTextContent(/^No actions: if it passes, nothing runs\. Add an action to make it do something\.$/);
        expect(line.compareDocumentPosition(screen.getByTestId("add-action")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(screen.getByTestId("actions-editor")).not.toHaveTextContent(/text.only/i);
        empty.unmount();

        render(<Harness ctx={ctxWith()} start={[{key: "a1", type: "pay", fields: {denom: "ubze", amount: "1", to: OTHER}}]} />);
        expect(screen.queryByTestId("no-actions")).toBeNull();
    });
});

describe("the staged list's wording", () => {
    const wording: ListWording = {header: false, hint: "Runs the moment you sign.", full: (max) => `At most ${max} at once.`, commit: "Add to the batch"};

    it("the composer's words by default", async () => {
        const empty = render(<Harness ctx={ctxWith()} />);
        expect(screen.getByTestId("actions-header")).toHaveTextContent(/^Actions$/);
        expect(screen.queryByTestId("actions-hint")).toBeNull();
        const picker = await openPicker();
        fireEvent.click(within(picker).getByTestId("add-pay"));
        expect(screen.getByTestId("action-commit")).toHaveTextContent(/^Add to proposal$/);
        empty.unmount();

        render(<Harness ctx={ctxWith()} maxActions={1} start={[{key: "a1", type: "pay", fields: {denom: "ubze", amount: "1", to: OTHER}}]} />);
        expect(screen.getByTestId("actions-full")).toHaveTextContent("A proposal can run at most 1 actions.");
    });

    it("a SubDAO's inner list: its empty line and its commit label, by default and from wording", async () => {
        const plain = render(<Harness ctx={ctxWith({subDaos: [SUB_DAO]})} />);
        await choose("manage-sub-dao-7");
        expect(screen.getByTestId("no-inner-actions")).toHaveTextContent("No actions yet: add what Garden club does, in order.");
        fireEvent.click(within(screen.getByTestId("nested-actions")).getByTestId("add-action"));
        fireEvent.click(within(await screen.findByTestId("action-picker")).getByTestId("add-pay"));
        expect(within(screen.getByTestId("nested-actions")).getByTestId("action-commit")).toHaveTextContent(/^Add to the list$/);
        plain.unmount();
        await pickerGone();

        render(<Harness ctx={ctxWith({subDaos: [SUB_DAO]})} wording={{nestedEmpty: (name) => `${name} does nothing yet.`, nestedCommit: "Add for it"}} />);
        await choose("manage-sub-dao-7");
        expect(screen.getByTestId("no-inner-actions")).toHaveTextContent(/^Garden club does nothing yet\.$/);
        fireEvent.click(within(screen.getByTestId("nested-actions")).getByTestId("add-action"));
        fireEvent.click(within(await screen.findByTestId("action-picker")).getByTestId("add-pay"));
        expect(within(screen.getByTestId("nested-actions")).getByTestId("action-commit")).toHaveTextContent(/^Add for it$/);
    });

    it("a custom wording replaces the header, hint, full note and commit label, and has no empty-list line", async () => {
        const one = render(<Harness ctx={ctxWith()} wording={wording} />);
        expect(screen.queryByTestId("actions-header")).toBeNull();
        expect(screen.queryByTestId("no-actions")).toBeNull();
        expect(screen.getByTestId("actions-hint")).toHaveTextContent(/^Runs the moment you sign\.$/);
        const picker = await openPicker();
        fireEvent.click(within(picker).getByTestId("add-pay"));
        expect(screen.getByTestId("action-commit")).toHaveTextContent(/^Add to the batch$/);
        one.unmount();

        render(<Harness ctx={ctxWith()} wording={wording} maxActions={1} start={[{key: "a1", type: "pay", fields: {denom: "ubze", amount: "1", to: OTHER}}]} />);
        expect(screen.getByTestId("actions-full")).toHaveTextContent(/^At most 1 at once\.$/);
    });

    it("hint null leaves the hint out", () => {
        render(<Harness ctx={ctxWith()} wording={{hint: null}} />);
        expect(screen.queryByTestId("actions-hint")).toBeNull();
        expect(screen.getByTestId("actions-header")).toBeTruthy();
    });
});

describe("one name per action: the registry's label in the picker, the form heading and the card", () => {
    const pending = ctxWith({dao: {...DAO, pending_admin: OTHER}});
    const cases: [string, ActionContext, string, string | null][] = [
        ["update-metadata", pending, "Edit DAO", null],
        ["update-members", pending, "Change the members", "Member lists only"],
        ["update-electorate", ctxWith({dao: STAKE_DAO}), "Change who votes", "Stakers DAOs only"],
        ["nominate-admin", pending, "Change admin", "Only while it governs itself"],
        ["withdraw-nomination", pending, "Withdraw the pending admin nomination", null],
        ["update-rules", pending, "Change the voting rules", "Replaces all the rules"],
    ];

    it.each(cases)("%s", async (id, ctx, name, tag) => {
        expect(findAction(id)?.label).toBe(name);
        const {unmount} = render(<Harness ctx={ctx} />);
        const picker = await openPicker();
        expect(within(picker).getByTestId(`add-${id}`)).toHaveTextContent(new RegExp(`^${name}`));
        fireEvent.click(within(picker).getByTestId(`add-${id}`));
        await pickerGone();
        const editor = screen.getByTestId("action-editor");
        expect(within(editor).getByRole("heading", {level: 2})).toHaveTextContent(new RegExp(`^${name}$`));
        if (tag) expect(editor).toHaveTextContent(tag);
        // plain words only: the message's type name stays in the review's JSON
        expect(editor).not.toHaveTextContent(/Msg/);
        unmount();

        render(<Harness ctx={ctx} start={[{key: "a1", type: id, fields: findAction(id)?.initialFields(ctx) ?? {}}]} />);
        expect(screen.getByTestId("action-card-title")).toHaveTextContent(new RegExp(`^${name}$`));
    });
});

describe("the picker dialog", () => {
    it("says which DAO, its type and who governs it", async () => {
        render(<Harness ctx={ctxWith()} />);
        const picker = await openPicker();
        expect(within(picker).getByTestId("picker-subtitle")).toHaveTextContent("Founders · Member list · governs itself");
        expect(within(picker).getByTestId("add-pay")).toHaveTextContent("Send tokens the DAO holds to an address.");
        expect(within(picker).getByTestId("add-custom")).toHaveTextContent("Any chain message, written as JSON, signed by the DAO.");
    });

    it("has no Text only entry: an empty list already is a text proposal", async () => {
        render(<Harness ctx={ctxWith()} />);
        const picker = await openPicker();
        expect(within(picker).queryByTestId("add-text-only")).toBeNull();
        expect(picker).not.toHaveTextContent(/text only/i);
    });

    it("hides Withdraw while nothing is pending, and Change admin has no line under it", async () => {
        render(<Harness ctx={ctxWith()} />);
        const picker = await openPicker();
        expect(within(picker).queryByTestId("withdraw-nothing-pending")).toBeNull();
        expect(within(picker).queryByTestId("add-withdraw-nomination")).toBeNull();
        expect(within(picker).getByTestId("add-nominate-admin")).toHaveTextContent(/^Change admin$/);
        expect(picker).not.toHaveTextContent("Only while the DAO governs itself.");
    });

    it("offers Withdraw itself while a nomination is pending", async () => {
        render(<Harness ctx={ctxWith({dao: {...DAO, pending_admin: OTHER}})} />);
        const picker = await openPicker();
        expect(within(picker).getByTestId("add-withdraw-nomination")).not.toBeDisabled();
        expect(within(picker).queryByTestId("withdraw-nothing-pending")).toBeNull();
    });

    it("a stale nomination is greyed out with a Stale pill and cannot be picked", async () => {
        const pollen: StaleNomination = {dao: {id: "11", name: "Pollen Fund", address: THIRD}, parent: {id: "3", name: "Meadow DAO"}, changed: {id: "3", name: "Meadow DAO"}};
        render(<Harness ctx={ctxWith({incoming: []})} stale={[pollen]} />);
        const picker = await openPicker();
        const stale = within(picker).getByTestId("stale-nomination-11");
        expect(stale).toBeDisabled();
        expect(within(stale).getByTestId("stale-pill")).toHaveTextContent("Stale");
        expect(within(stale).getByTestId("stale-nomination-text")).toHaveTextContent("Out of date: Meadow DAO, which runs Pollen Fund, changed its admin. Meadow DAO has to nominate again.");
    });

    it("one Accept entry per nomination adds its card at once: nothing to fill in, and no Edit", async () => {
        let drafts: ActionDraft[] = [];
        const incoming = [{id: "9", name: "Wax Works", address: OTHER}, {id: "11", name: "Pollen Fund", address: THIRD}];
        render(<Harness ctx={ctxWith({incoming})} onDrafts={(d) => { drafts = d; }} />);
        const picker = await openPicker();
        expect(within(picker).getByTestId("add-accept-nomination-9")).toHaveTextContent("Accept: become the admin of Wax Works");
        expect(within(picker).getByTestId("add-accept-nomination-11")).toHaveTextContent("Accept: become the admin of Pollen Fund");
        fireEvent.click(within(picker).getByTestId("add-accept-nomination-9"));
        await pickerGone();
        expect(screen.queryByTestId("action-editor")).toBeNull();
        expect(drafts).toEqual([expect.objectContaining({type: "accept-nomination", fields: {daoId: "9"}})]);
        const row = screen.getByTestId("action-row");
        expect(within(row).getByTestId("action-card-title")).toHaveTextContent("Become the admin of Wax Works");
        expect(within(row).getByTestId("action-preview")).toHaveTextContent("Founders's proposals will act for Wax Works, its treasury included.");
        expect(within(row).queryByTestId("action-edit")).toBeNull();
        expect(within(row).getByTestId("action-remove")).toBeInTheDocument();
        expect(within(row).queryByTestId("action-warning")).toBeNull();
    });

    it("one row per SubDAO opens a Manage card with its ways to manage it", async () => {
        let drafts: ActionDraft[] = [];
        render(<Harness ctx={ctxWith({subDaos: [SUB_DAO]})} onDrafts={(d) => { drafts = d; }} />);
        await choose("manage-sub-dao-7");
        const editor = screen.getByTestId("action-editor");
        expect(editor).toHaveTextContent("Manage Garden club");
        expect(editor).toHaveTextContent("Founders is its admin");
        expect(screen.getByTestId("sub-way-execute")).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByTestId("sub-way-nominate")).toHaveAttribute("aria-pressed", "false");
        expect(screen.getByTestId("sub-way-voters")).toBeTruthy();
        // no pending nomination on the SubDAO: nothing to withdraw
        expect(screen.queryByTestId("sub-way-withdraw")).toBeNull();
        // the SubDAO is chosen by the row: no select for it
        expect(screen.queryByTestId("sub-execute-dao")).toBeNull();

        fireEvent.click(screen.getByTestId("sub-way-voters"));
        expect(screen.getByTestId("sub-way-voters")).toHaveAttribute("aria-pressed", "true");
        expect(screen.queryByTestId("sub-admin-mode")).toBeNull();
        fireEvent.click(screen.getByTestId("action-commit"));
        expect(drafts[0]).toMatchObject({type: "sub-dao-admin", fields: {daoId: "7", mode: "voters"}});
        expect(screen.getByTestId("action-card-title")).toHaveTextContent("Manage Garden club (SubDAO)");
    });

    it("offers Withdraw its nomination only while the SubDAO has a pending nomination", async () => {
        const pending = {...SUB_DAO, dao: {...SUB_DAO.dao, pending_admin: THIRD}};
        let drafts: ActionDraft[] = [];
        render(<Harness ctx={ctxWith({subDaos: [pending]})} onDrafts={(d) => { drafts = d; }} />);
        await choose("manage-sub-dao-7");
        const withdraw = screen.getByTestId("sub-way-withdraw");
        expect(withdraw).toHaveTextContent("Withdraw its nomination");
        fireEvent.click(withdraw);
        expect(withdraw).toHaveAttribute("aria-pressed", "true");
        fireEvent.click(screen.getByTestId("action-commit"));
        expect(drafts[0]).toMatchObject({type: "sub-dao-admin", fields: {daoId: "7", mode: "withdraw"}});
    });

    it("runs actions as a SubDAO: the inner list is staged too and pays from the SubDAO's treasury", async () => {
        let drafts: ActionDraft[] = [];
        render(<Harness ctx={ctxWith({subDaos: [SUB_DAO]})} onDrafts={(d) => { drafts = d; }} />);
        await choose("manage-sub-dao-7");
        const nested = screen.getByTestId("nested-actions");
        fireEvent.click(within(nested).getByTestId("add-action"));
        const picker = await screen.findByTestId("action-picker");
        fireEvent.click(within(picker).getByTestId("add-pay"));
        // the Manage card waits while its inner form card is open
        const outerCommit = () => screen.getAllByTestId("action-commit").at(-1)!;
        expect(outerCommit()).toBeDisabled();
        expect(screen.getByTestId("action-commit-blocked")).toHaveTextContent("Add or cancel the open action above first.");
        expect(screen.getByTestId("pay-held")).toHaveTextContent("Treasury holds 90 BZE.");
        type("pay-amount", "1.5");
        type("pay-to", OTHER);
        fireEvent.click(within(screen.getByTestId("nested-actions")).getByTestId("action-commit"));
        expect(within(screen.getByTestId("nested-actions")).getByTestId("action-card-title")).toHaveTextContent("As Garden club: pay from its treasury");

        // the outer card is added last, and reads back the inner actions
        const commits = screen.getAllByTestId("action-commit");
        fireEvent.click(commits[commits.length - 1]);
        expect(drafts[0].type).toBe("sub-dao-execute");
        expect(JSON.parse(drafts[0].fields.inner)).toEqual([{type: "pay", fields: {denom: "ubze", amount: "1.5", to: OTHER}}]);
        expect(screen.getByTestId("action-preview")).toHaveTextContent("1 action as Garden club");
        expect(screen.getByTestId("action-inner")).toHaveTextContent(`1500000 ubze to ${truncateAddress(OTHER)}`);
    });
});

describe("Clear all", () => {
    const pay = (key: string, amount: string): ActionDraft => ({key, type: "pay", fields: {denom: "ubze", amount, to: OTHER}});

    it("is not there while the list is empty", () => {
        render(<Harness ctx={ctxWith()} />);
        expect(screen.getByTestId("actions-header")).toHaveTextContent(/^Actions$/);
        expect(screen.queryByTestId("actions-clear-all")).toBeNull();
    });

    it("removes a single action at once, without asking", () => {
        let drafts: ActionDraft[] = [pay("a1", "1")];
        render(<Harness ctx={ctxWith()} start={drafts} onDrafts={(d) => { drafts = d; }} />);
        fireEvent.click(screen.getByTestId("actions-clear-all"));
        expect(screen.queryByTestId("clear-all-confirm")).toBeNull();
        expect(drafts).toEqual([]);
        expect(screen.queryByTestId("action-row")).toBeNull();
        expect(screen.getByTestId("no-actions")).toBeTruthy();
        expect(screen.queryByTestId("actions-clear-all")).toBeNull();
    });

    it("asks first with two or more: Keep them leaves the list, Clear all empties it", async () => {
        let drafts: ActionDraft[] = [pay("a1", "1"), pay("a2", "2")];
        render(<Harness ctx={ctxWith()} start={drafts} onDrafts={(d) => { drafts = d; }} />);
        fireEvent.click(screen.getByTestId("actions-clear-all"));
        const confirm = await screen.findByTestId("clear-all-confirm");
        expect(confirm).toHaveTextContent("Remove all 2 actions?");
        fireEvent.click(within(confirm).getByTestId("clear-all-keep"));
        await waitFor(() => expect(screen.queryByTestId("clear-all-confirm")).toBeNull());
        expect(screen.getAllByTestId("action-row")).toHaveLength(2);

        fireEvent.click(screen.getByTestId("actions-clear-all"));
        fireEvent.click(within(await screen.findByTestId("clear-all-confirm")).getByTestId("clear-all-confirm-button"));
        await waitFor(() => expect(screen.queryByTestId("clear-all-confirm")).toBeNull());
        expect(drafts).toEqual([]);
        expect(screen.queryByTestId("action-row")).toBeNull();
    });

    it("is hidden while a form card is open", async () => {
        render(<Harness ctx={ctxWith()} start={[pay("a1", "1")]} />);
        fireEvent.click(screen.getByTestId("action-edit"));
        expect(screen.queryByTestId("actions-clear-all")).toBeNull();
        fireEvent.click(screen.getByTestId("action-cancel"));
        expect(screen.getByTestId("actions-clear-all")).toBeTruthy();
    });

    it("is not offered in a list without the proposal header (the admin console)", () => {
        render(<Harness ctx={ctxWith()} wording={{header: false}} start={[pay("a1", "1"), pay("a2", "2")]} />);
        expect(screen.queryByTestId("actions-clear-all")).toBeNull();
    });
});

describe("a token message typed as a custom message", () => {
    it("its card reads it back in words, with the JSON under it", () => {
        const honey = `factory/${DAO.address}/honey`;
        const json = JSON.stringify({"@type": "/bze.tokenfactory.MsgMint", creator: DAO.address, coins: `5000${honey}`});
        render(<Harness ctx={ctxWith()} start={[{key: "a1", type: "custom", fields: {json}}]} />);
        const row = screen.getByTestId("action-row");
        expect(within(row).getByTestId("action-card-title")).toHaveTextContent(`Mint 5000 ${honey} to ${DAO.name}`);
        expect(within(row).getByTestId("action-card-title")).not.toHaveTextContent("Custom message");
        expect(within(row).getByTestId("action-json")).toHaveTextContent(json);
    });

    it("its card has the proposal page's icon, not the custom message's", () => {
        const honey = `factory/${DAO.address}/honey`;
        const mint = JSON.stringify({"@type": "/bze.tokenfactory.MsgMint", creator: DAO.address, coins: `5${honey}`});
        const send = JSON.stringify({"@type": "/cosmos.bank.v1beta1.MsgSend", from_address: DAO.address, to_address: OTHER, amount: [{denom: "ubze", amount: "1"}]});
        const {container: token} = render(<Harness ctx={ctxWith()} start={[{key: "a1", type: "custom", fields: {json: mint}}]} />);
        const tokenIcon = within(token).getByTestId("action-row").querySelector("svg")?.innerHTML;
        const {container: other} = render(<Harness ctx={ctxWith()} start={[{key: "a1", type: "custom", fields: {json: send}}]} />);
        const customIcon = within(other).getByTestId("action-row").querySelector("svg")?.innerHTML;
        const {container: page} = render(<ChakraProvider value={defaultSystem}>{TOKEN_ICONS.token_mint}</ChakraProvider>);
        expect(tokenIcon).toBe(page.querySelector("svg")?.innerHTML);
        expect(tokenIcon).not.toBe(customIcon);
    });

    it("a custom message that is not a token message keeps the custom card title", () => {
        const json = JSON.stringify({"@type": "/cosmos.bank.v1beta1.MsgSend", from_address: DAO.address, to_address: OTHER, amount: [{denom: "ubze", amount: "1"}]});
        render(<Harness ctx={ctxWith()} start={[{key: "a1", type: "custom", fields: {json}}]} />);
        expect(screen.getByTestId("action-card-title")).toHaveTextContent(/Custom message/);
    });
});
