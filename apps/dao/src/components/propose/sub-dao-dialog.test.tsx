import {useEffect, useState} from "react";
import {describe, expect, it, vi} from "vitest";
import {fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import type {CreateDaoArgs, CreateDaoDraft, CreateDaoFlowProps} from "@bze/bze-ui-kit";
import {ctxWith, DAO_ADDRESS, OTHER, SUB_DAO} from "@/test/composer-fixtures";
import type {ActionContext, ActionDraft} from "@/lib/actions/types";
import {composeAction} from "@/lib/actions/compose-action";
import {findAction} from "@/lib/actions/registry";
import {ActionsList} from "./actions-list";

// The wizard itself is ui-kit's (tested there); here a stand-in reports drafts and hands back what it built.
const flow = vi.hoisted(() => ({last: null as null | CreateDaoFlowProps}));

const ARGS: CreateDaoArgs = {
    creator: "bze1qqq3kg3fxqmnu32v2ddxz6r0we7cfzujuzps7g",
    admin: "bze1qqq3kg3fxqmnu32v2ddxz6r0we7cfzujuzps7g",
    type: "DAO_TYPE_STAKE",
    name: "Bounty Board",
    description: "",
    config: {
        min_quorum: "0.400000000000000000", threshold: "0.500000000000000000", voting_period: "604800s", allow_expedite: false,
        expedited_period: "86400s", expedite_quorum: "0.400000000000000000", expedite_threshold: "0.500000000000000000", open_submission: false,
        proposal_cost: null, proposal_deposit: null, deposit_refund_policy: "ALWAYS", cost_destination: "BURN", kept_deposit_destination: "TREASURY",
    },
    members: [],
    electorate: {sr_ids: [], dr_denom: ""},
};
const DRAFT = {type: "DAO_TYPE_STAKE", name: "Bounty Board", description: "", membersText: "", electorate: {sr_ids: [], dr_denom: ""}, adminChoice: "me", adminAddress: "", presetId: "simple-majority", rules: {}, votersLater: true} as unknown as CreateDaoDraft;

vi.mock("@bze/bze-ui-kit", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@bze/bze-ui-kit")>();
    const Stub = (props: CreateDaoFlowProps) => {
        useEffect(() => {
            flow.last = props;
        });
        const {onDraftChange} = props;
        useEffect(() => { onDraftChange?.(props.draft ?? {...DRAFT, name: ""}); }, [onDraftChange, props.draft]);
        return (
            <div data-testid="flow-stub" data-start={props.subDao?.startAt ?? ""}>
                <button type="button" onClick={() => onDraftChange?.({...DRAFT, name: "Typed"})}>type a name</button>
                <button type="button" onClick={() => props.subDao?.onAdd({msg: actual.buildCreateDaoMsg(ARGS), args: ARGS, draft: DRAFT})}>{props.subDao?.addLabel}</button>
            </div>
        );
    };
    return {...actual, useToast: () => ({toast: vi.fn()}), CreateDaoFlow: Stub};
});

const formatCoin = (c: {denom: string; amount: string}) => `${c.amount} ${c.denom}`;

const Harness = ({ctx, start = [], onDrafts = () => {}}: {ctx: ActionContext; start?: ActionDraft[]; onDrafts?: (d: ActionDraft[]) => void}) => {
    const [drafts, setDrafts] = useState<ActionDraft[]>(start);
    return (
        <ChakraProvider value={defaultSystem}>
            <ActionsList
                staged
                wallet={OTHER}
                drafts={drafts}
                composed={drafts.map((d) => composeAction(d, ctx, findAction))}
                ctx={ctx}
                maxActions={16}
                formatCoin={formatCoin}
                onChange={(next) => { setDrafts(next); onDrafts(next); }}
            />
        </ChakraProvider>
    );
};

const openPicker = async () => {
    fireEvent.click(screen.getByTestId("add-action"));
    return screen.findByTestId("action-picker");
};
const pickCreate = async () => {
    const picker = await openPicker();
    fireEvent.click(within(picker).getByTestId("add-create-sub-dao"));
    return screen.findByTestId("sub-dao-dialog");
};

describe("the SubDAOs group of the picker", () => {
    it("lists Create a SubDAO first, then one Manage row per SubDAO; Other DAOs is hidden without a nomination", async () => {
        render(<Harness ctx={ctxWith({subDaos: [SUB_DAO]})} />);
        const picker = await openPicker();
        const group = within(picker).getByTestId("picker-group-subdaos");
        const rows = [...group.querySelectorAll("button[data-testid]")].map((b) => b.getAttribute("data-testid"));
        expect(rows).toEqual(["add-create-sub-dao", "manage-sub-dao-7"]);
        expect(within(group).getByTestId("add-create-sub-dao")).toHaveTextContent("Create a SubDAO");
        expect(within(group).getByTestId("add-create-sub-dao")).toHaveTextContent("A new DAO that Founders runs.");
        expect(within(picker).queryByTestId("picker-group-other-daos")).toBeNull();
        // between This DAO and Other DAOs
        const groups = [...picker.querySelectorAll("[data-testid^=picker-group-]")].map((g) => g.getAttribute("data-testid"));
        expect(groups).toEqual(["picker-group-basics", "picker-group-this-dao", "picker-group-subdaos"]);
    });

    it("keeps only the Accept entries in Other DAOs", async () => {
        render(<Harness ctx={ctxWith({subDaos: [SUB_DAO], incoming: [{id: "9", name: "Wax Works", address: OTHER}]})} />);
        const picker = await openPicker();
        const other = within(picker).getByTestId("picker-group-other-daos");
        expect(within(other).getByTestId("add-accept-nomination-9")).toBeTruthy();
        expect(within(other).queryByTestId("manage-sub-dao-7")).toBeNull();
        expect(within(other).queryByTestId("add-create-sub-dao")).toBeNull();
    });
});

describe("Create a SubDAO in the composer", () => {
    it("opens the wizard in a dialog and adds the action only from its last button", async () => {
        let drafts: ActionDraft[] = [];
        render(<Harness ctx={ctxWith()} onDrafts={(d) => { drafts = d; }} />);
        const dialog = await pickCreate();
        expect(dialog).toHaveTextContent("Create a SubDAO");
        expect(screen.getByTestId("sub-dao-dialog-subtitle")).toHaveTextContent("Added to this proposal. Created when it passes.");
        expect(flow.last?.subDao).toMatchObject({parent: {name: "Founders", address: DAO_ADDRESS}, addLabel: "Add to proposal"});
        expect(flow.last?.subDao?.startAt).toBeUndefined();
        expect(screen.queryByTestId("action-editor")).toBeNull();
        expect(drafts).toEqual([]);

        fireEvent.click(screen.getByRole("button", {name: "Add to proposal"}));
        await waitFor(() => expect(screen.queryByTestId("sub-dao-dialog")).toBeNull());
        expect(drafts).toHaveLength(1);
        expect(drafts[0].type).toBe("create-sub-dao");
        expect(JSON.parse(drafts[0].fields.args)).toEqual(ARGS);

        const row = screen.getByTestId("action-row");
        expect(within(row).getByTestId("action-card-title")).toHaveTextContent("Create a SubDAO");
        expect(within(row).getByTestId("action-preview")).toHaveTextContent("Bounty Board · Stakers · no voters yet · Simple majority");
        expect(within(row).getByTestId("sub-dao-run-by")).toHaveTextContent("Run by Founders · 50,000 BZE fee from the treasury");
        expect(within(row).queryByTestId("action-error")).toBeNull();
    });

    it("Edit reopens the wizard on Review with the saved draft, and saves in place", async () => {
        let drafts: ActionDraft[] = [];
        const start: ActionDraft[] = [{key: "s1", type: "create-sub-dao", fields: {args: JSON.stringify(ARGS), draft: JSON.stringify(DRAFT)}}];
        render(<Harness ctx={ctxWith()} start={start} onDrafts={(d) => { drafts = d; }} />);
        fireEvent.click(screen.getByTestId("action-edit"));
        await screen.findByTestId("sub-dao-dialog");
        expect(screen.getByTestId("flow-stub").getAttribute("data-start")).toBe("review");
        expect(flow.last?.draft).toMatchObject({name: "Bounty Board", votersLater: true});
        fireEvent.click(screen.getByRole("button", {name: "Save changes"}));
        await waitFor(() => expect(screen.queryByTestId("sub-dao-dialog")).toBeNull());
        expect(drafts).toHaveLength(1);
        expect(drafts[0].key).toBe("s1");
    });

    it("closes at once while nothing changed, and asks first once something did", async () => {
        let drafts: ActionDraft[] = [];
        render(<Harness ctx={ctxWith()} onDrafts={(d) => { drafts = d; }} />);
        await pickCreate();
        fireEvent.click(screen.getByTestId("sub-dao-dialog-close"));
        await waitFor(() => expect(screen.queryByTestId("sub-dao-dialog")).toBeNull());

        await pickCreate();
        fireEvent.click(screen.getByRole("button", {name: "type a name"}));
        fireEvent.click(screen.getByTestId("sub-dao-dialog-close"));
        const ask = await screen.findByTestId("sub-dao-discard");
        expect(ask).toHaveTextContent("Discard this SubDAO?");
        fireEvent.click(within(ask).getByTestId("sub-dao-keep"));
        expect(screen.queryByTestId("sub-dao-discard")).toBeNull();
        expect(screen.getByTestId("sub-dao-dialog")).toBeTruthy();

        fireEvent.click(screen.getByTestId("sub-dao-dialog-close"));
        fireEvent.click(await screen.findByTestId("sub-dao-discard-confirm"));
        await waitFor(() => expect(screen.queryByTestId("sub-dao-dialog")).toBeNull());
        expect(drafts).toEqual([]);
    });

    it("hands the wizard what the rest of the list already pays from the treasury", async () => {
        const start: ActionDraft[] = [{key: "p1", type: "pay", fields: {denom: "ubze", amount: "1.5", to: OTHER}}];
        render(<Harness ctx={ctxWith()} start={start} />);
        await pickCreate();
        expect(flow.last?.subDao?.otherSpend).toEqual([{denom: "ubze", amount: "1500000"}]);
        expect(flow.last?.subDao?.treasury).toEqual(ctxWith().treasury);
    });

    it("in the admin console: runs now, and the card says the DAO runs it, not you", async () => {
        const ctx = ctxWith({runsNow: true, treasury: [{denom: "ubze", amount: "90000000000"}]});
        render(<Harness ctx={ctx} />);
        await pickCreate();
        expect(screen.getByTestId("sub-dao-dialog-subtitle")).toHaveTextContent("Added to the list. Created when you run it.");
        expect(flow.last?.subDao?.runsNow).toBe(true);
        fireEvent.click(screen.getByRole("button", {name: "Add to proposal"}));
        await waitFor(() => expect(screen.queryByTestId("sub-dao-dialog")).toBeNull());
        expect(screen.getByTestId("sub-dao-run-by")).toHaveTextContent("Run by Founders, not by you · 50,000 BZE fee from the treasury");
    });
});
