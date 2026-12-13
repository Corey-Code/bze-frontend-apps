import {beforeEach, describe, expect, it, vi} from "vitest";
import BigNumber from "bignumber.js";
import {fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";

const nav = vi.hoisted(() => ({search: "tab=history", push: vi.fn(), replace: vi.fn()}));

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(nav.search),
    useRouter: () => ({push: nav.push, replace: nav.replace}),
}));

vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...(await importActual<typeof import("@bze/bze-ui-kit")>()),
    useAssets: () => ({
        getAsset: (denom: string) => (denom === "ubze" ? {denom, decimals: 6} : undefined),
        denomTicker: (denom: string) => (denom === "ubze" ? "BZE" : denom),
    }),
    useAssetsValue: () => ({denomUsdValue: () => new BigNumber(0)}),
}));

import type {DaoPageScan} from "@/lib/dao-page-scan";
import type {DaoProposalScan} from "@/lib/dao-proposal-scan";
import type {ScanProposalDetail} from "@/lib/proposal-types";
import type {ScanDaoEvent, ScanDaoEventList} from "@/lib/dao-types";
import type {DaoViewDeps} from "@/lib/dao-view-loader";
import {getExplorerBlockURL, getExplorerTxURL} from "@bze/bze-ui-kit";
import {HistoryTab} from "./history-tab";

const DAO = "bze1daoaddress";
const event = (height: number, type: string, attrs: Record<string, unknown> = {}): ScanDaoEvent =>
    ({height, tx_index: 0, msg_index: 0, seq: 0, type, attrs, tx_hash: `TX${height}`, time: "2026-11-10T09:00:00Z"});

function deps(history: DaoPageScan["history"]): DaoViewDeps {
    return {
        chain: {} as DaoViewDeps["chain"],
        scan: {daoDetail: vi.fn(async () => null), history: vi.fn(history), votesByVoter: vi.fn(async () => ({items: [], next_cursor: null, supported: true}))},
    };
}

function renderTab(d: DaoViewDeps, search = "tab=history", proposals?: Pick<DaoProposalScan, "detail">) {
    nav.search = search;
    return render(
        <ChakraProvider value={defaultSystem}>
            <HistoryTab deps={d} daoId="2" daoAddress={DAO} nameOf={(a) => (a === "bze1hive" ? "Hive Council" : undefined)} proposals={proposals} />
        </ChakraProvider>,
    );
}

beforeEach(() => {
    nav.push.mockReset();
    nav.replace.mockReset();
});

describe("the History tab", () => {
    it("starts with the events: no heading, no source line, names instead of DAO numbers", async () => {
        renderTab(deps(async () => ({items: [event(5, "EventAdminChanged", {old_admin: "bze1old", new_admin: "bze1hive"})], next_cursor: null, total: 1})));
        const items = await screen.findAllByTestId("history-item");
        expect(items[0]).toHaveTextContent("New admin: Hive Council");
        const tab = screen.getByTestId("history-tab");
        // one card holding one ordered list, the first item first
        expect(tab.firstElementChild?.tagName).toBe("OL");
        expect(tab.firstElementChild?.firstElementChild).toBe(items[0]);
        expect(tab).not.toHaveTextContent(/What happened to this DAO|From BZE Scan|DAO #/);
        expect(within(tab).queryByRole("heading")).toBeNull();
    });

    it("each row: its time, its icon, what happened with the details on one line, and its transaction (or block)", async () => {
        renderTab(deps(async () => ({
            items: [
                event(7, "EventDaoMembersUpdated", {added: ["bze1hive"], removed: ["bze1old"]}),
                {...event(6, "EventDaoConfigUpdated", {fields: ["min_quorum"]}), tx_hash: null},
            ],
            next_cursor: null,
            total: 2,
        })));
        const [members, rules] = await screen.findAllByTestId("history-item");
        expect(within(members).getByTestId("history-time")).toHaveTextContent(/^10 Nov( 2026)?, 09:00 UTC$/);
        expect(within(members).getByTestId("history-time").getAttribute("title")).toMatch(/^10 Nov( 2026)?, 09:00 UTC$/);
        expect(members).toHaveAttribute("data-icon", "members");
        expect(within(members).getByTestId("history-title")).toHaveTextContent("Members changed");
        expect(within(members).getByTestId("history-details")).toHaveTextContent("Added Hive Council · Removed bze1old");
        // the app-wide explorer link: the transaction when there is one, else the block
        const txLink = within(within(members).getByTestId("history-link")).getByRole("link");
        expect(txLink).toHaveTextContent(/^Explorer$/);
        expect(txLink).toHaveAttribute("data-app", "explorer");
        expect(txLink).toHaveAttribute("href", getExplorerTxURL("TX7"));
        expect(rules).toHaveAttribute("data-icon", "rules");
        const blockLink = within(within(rules).getByTestId("history-link")).getByRole("link");
        expect(blockLink).toHaveTextContent(/^Explorer$/);
        expect(blockLink).toHaveAttribute("data-app", "explorer");
        expect(blockLink).toHaveAttribute("href", getExplorerBlockURL(6));
        expect(members).not.toHaveTextContent(/\bTx\b/);
        expect(rules).not.toHaveTextContent(/\bBlock\b/);
        // the faint third line: only the raw extras, never the event's name; none, no line
        expect(within(members).queryByTestId("history-meta")).toBeNull();
        expect(within(rules).getByTestId("history-meta")).toHaveTextContent(/^min_quorum$/);
        expect(screen.getByTestId("history-tab")).not.toHaveTextContent(/Event[A-Z]/);
        // an answer without the proposals (an older Scan) links no proposal
        expect(screen.queryByTestId("history-proposal")).toBeNull();
    });

    it("the created event names the creator Scan knows", async () => {
        nav.search = "tab=history";
        render(
            <ChakraProvider value={defaultSystem}>
                <HistoryTab deps={deps(async () => ({items: [event(1, "EventDaoCreated", {admin: DAO, address: DAO})], next_cursor: null, total: 1}))} daoId="2" daoAddress={DAO} nameOf={(a) => (a === "bze1hive" ? "Hive Council" : undefined)} creator="bze1hive" />
            </ChakraProvider>,
        );
        expect(await screen.findByTestId("history-title")).toHaveTextContent("DAO created by Hive Council");
    });

    it("numbered pages with a total: asks for the URL's page, shows the count and pushes the next page", async () => {
        const d = deps(async () => ({items: [event(5, "EventDaoMetadataUpdated")], next_cursor: null, total: 23}));
        renderTab(d, "tab=history&page=2");
        await screen.findAllByTestId("history-item");
        expect(d.scan.history).toHaveBeenCalledWith("2", {page: 2}, 20);
        expect(screen.getByTestId("pagination")).toHaveTextContent("21–21 of 23 events");
        fireEvent.click(within(screen.getByTestId("pager-desktop")).getByRole("button", {name: "Page 1", hidden: true}));
        expect(nav.push).toHaveBeenCalledWith("/dao/2?tab=history", {scroll: false});
        expect(screen.queryByTestId("history-more")).toBeNull();
    });

    it("a page past the end goes to the last page", async () => {
        renderTab(deps(async () => ({items: [], next_cursor: null, total: 23})), "tab=history&page=9");
        await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/dao/2?tab=history&page=2", {scroll: false}));
    });

    it("without a total (an older Scan): Prev / Next over the cursor", async () => {
        const history = vi.fn(async (_id: string, at?: {page?: number; cursor?: string | null}): Promise<ScanDaoEventList> =>
            at?.cursor ? {items: [event(1, "EventDaoCreated", {admin: DAO, address: DAO})], next_cursor: null} : {items: [event(5, "EventDaoMetadataUpdated")], next_cursor: "c1"});
        renderTab(deps(history));
        await screen.findAllByTestId("history-item");
        expect(screen.getByTestId("prev-next")).toHaveTextContent("Page 1");
        fireEvent.click(within(screen.getByTestId("pager-desktop")).getByRole("button", {name: "Next page", hidden: true}));
        expect(await screen.findByText("DAO created")).toBeInTheDocument();
        expect(screen.getByTestId("history-details")).toHaveTextContent(/^No admin$/);
        expect(screen.getByTestId("prev-next")).toHaveTextContent("Page 2");
    });

    it("a Scan failure offers a retry that asks again", async () => {
        let fail = true;
        const d = deps(async () => {
            if (fail) throw new Error("down");
            return {items: [event(5, "EventDaoMetadataUpdated")], next_cursor: null, total: 1};
        });
        renderTab(d);
        expect(await screen.findByTestId("scan-retry")).toHaveTextContent("The history");
        fail = false;
        fireEvent.click(screen.getByText("Retry"));
        expect(await screen.findAllByTestId("history-item")).toHaveLength(1);
    });

    it("with the proposals included: a settle names the proposal, how it ended, and links it", async () => {
        const settle = (height: number, id: number, status: string, error: string | null = null): ScanDaoEvent => ({
            ...event(height, "ProposalSettled", {proposal_id: id, status, executed: status === "executed", execution_error: error}),
            message: {sender: "bze1s", proposal_id: String(id)},
            proposal_id: id,
        });
        renderTab(deps(async () => ({
            items: [settle(9, 12, "executed"), settle(8, 11, "execution_failed", "insufficient funds"), settle(7, 10, "rejected"), settle(6, 9, "expired")],
            next_cursor: null,
            total: 4,
        })));
        const [executed, failed, rejected, expired] = await screen.findAllByTestId("history-item");
        expect(within(executed).getByTestId("history-title")).toHaveTextContent("Proposal #12 passed and its actions ran");
        expect(executed).toHaveAttribute("data-icon", "proposal");
        expect(within(within(executed).getByTestId("history-proposal")).getByRole("link")).toHaveAttribute("href", "/proposal/12");
        expect(within(executed).getByTestId("history-link")).toHaveTextContent("Explorer");
        expect(within(failed).getByTestId("history-title")).toHaveTextContent("Proposal #11 passed, but its actions failed");
        expect(within(failed).getByTestId("history-details")).toHaveTextContent("Error: insufficient funds");
        expect(within(rejected).getByTestId("history-title")).toHaveTextContent("Proposal #10 was rejected");
        expect(within(expired).getByTestId("history-title")).toHaveTextContent("Proposal #9 expired");
        expect(screen.queryAllByTestId("history-meta")).toHaveLength(0);
    });

    it("with the proposals included: a change says its new values, an admin execute what it ran, a proposal's change links the proposal", async () => {
        renderTab(deps(async () => ({
            items: [
                {...event(9, "EventDaoConfigUpdated", {fields: ["proposal_deposit", "min_quorum"]}), proposal_id: null,
                    message: {authority: "bze1hive", dao_id: "2", config: {proposal_deposit: {denom: "ubze", amount: "3000000"}, min_quorum: "0.400000000000000000"}}},
                {...event(8, "EventAdminExecuted", {admin: "bze1hive", msg_count: "1"}), proposal_id: null,
                    message: {admin: "bze1hive", dao_id: "2", msgs: [{"@type": "/cosmos.bank.v1beta1.MsgSend", from_address: DAO, to_address: "bze1hive", amount: [{denom: "ubze", amount: "5000000"}]}]}},
                {...event(7, "EventDaoConfigUpdated", {fields: ["min_quorum"]}), proposal_id: 12, message: {sender: "bze1s", proposal_id: "12"}},
            ],
            next_cursor: null,
            total: 3,
        })));
        const [rules, executed, byProposal] = await screen.findAllByTestId("history-item");
        expect(within(rules).getByTestId("history-details")).toHaveTextContent("Changed: proposal deposit → 3 BZE, quorum → 40");
        expect(within(rules).queryByTestId("history-proposal")).toBeNull();
        expect(within(executed).getByTestId("history-title")).toHaveTextContent("Hive Council ran an action as this DAO");
        expect(within(executed).getByTestId("history-details")).toHaveTextContent("Ran: pay 5 BZE to Hive Council");
        expect(within(byProposal).getByTestId("history-details")).toHaveTextContent(/^Changed: quorum$/);
        expect(within(within(byProposal).getByTestId("history-proposal")).getByRole("link")).toHaveAttribute("href", "/proposal/12");
    });

    const byProposal = (): ScanDaoEvent[] => [
        {...event(7, "EventDaoConfigUpdated", {fields: ["proposal_deposit"]}), proposal_id: 12, message: {sender: "bze1s", proposal_id: "12"}},
        {...event(6, "EventDaoMetadataUpdated", {id: "2"}), proposal_id: 12, message: {sender: "bze1s", proposal_id: "12"}},
        {...event(5, "EventDaoMembersUpdated", {added: ["bze1hive"]}), proposal_id: 13, message: {sender: "bze1s", proposal_id: "13"}},
    ];

    it("a change a proposal made: its new values come from the proposal's messages, read once per proposal", async () => {
        const detail = vi.fn(async (id: string) => ({
            id: Number(id),
            msgs: [
                {"@type": "/bze.dao.MsgUpdateDaoConfig", authority: DAO, dao_id: "2", config: {proposal_deposit: {denom: "ubze", amount: "3000000"}}},
                {"@type": "/bze.dao.MsgUpdateMetadata", authority: DAO, dao_id: "2", name: "Hive", description: ""},
            ],
        }) as unknown as ScanProposalDetail);
        renderTab(deps(async () => ({items: byProposal(), next_cursor: null, total: 3})), "tab=history", {detail});
        const [rules, rename] = await screen.findAllByTestId("history-item");
        await waitFor(() => expect(within(rules).getByTestId("history-details")).toHaveTextContent(/^Changed: proposal deposit → 3 BZE$/));
        expect(within(rename).getByTestId("history-details")).toHaveTextContent(/^Name → Hive$/);
        expect(within(within(rules).getByTestId("history-proposal")).getByRole("link")).toHaveAttribute("href", "/proposal/12");
        // only the rules and name changes need it: proposal 13's members change carries its own values
        expect(detail).toHaveBeenCalledTimes(1);
        expect(detail).toHaveBeenCalledWith("12");
    });

    it("a change a proposal made, while its proposal loads or when it cannot be read: the plain words and the link, no error", async () => {
        const pending = vi.fn(() => new Promise<ScanProposalDetail | null>(() => undefined));
        const {unmount} = renderTab(deps(async () => ({items: byProposal(), next_cursor: null, total: 3})), "tab=history", {detail: pending});
        const [loading] = await screen.findAllByTestId("history-item");
        await waitFor(() => expect(pending).toHaveBeenCalled());
        expect(within(loading).getByTestId("history-details")).toHaveTextContent(/^Changed: proposal deposit$/);
        expect(within(loading).getByTestId("history-proposal")).toHaveTextContent("Proposal #12");
        unmount();

        const failing = vi.fn(async () => { throw new Error("down"); });
        renderTab(deps(async () => ({items: byProposal(), next_cursor: null, total: 3})), "tab=history", {detail: failing});
        const [failed] = await screen.findAllByTestId("history-item");
        await waitFor(() => expect(failing).toHaveBeenCalled());
        expect(within(failed).getByTestId("history-details")).toHaveTextContent(/^Changed: proposal deposit$/);
        expect(within(failed).getByTestId("history-proposal")).toHaveTextContent("Proposal #12");
        expect(screen.queryByTestId("scan-retry")).toBeNull();
    });

    it("a settle and the change it ran share the event's position: both rows render with their own key", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        renderTab(deps(async () => ({
            items: [
                {...event(9, "ProposalSettled", {proposal_id: 12, status: "executed"}), message: null, proposal_id: 12},
                {...event(9, "ProposalSettled", {proposal_id: 13, status: "rejected"}), message: null, proposal_id: null},
                {...event(9, "EventDaoMetadataUpdated", {id: "2"}), message: null, proposal_id: null},
            ],
            next_cursor: null,
            total: 3,
        })));
        expect(await screen.findAllByTestId("history-item")).toHaveLength(3);
        expect(error.mock.calls.flat().join(" ")).not.toMatch(/same key/);
        error.mockRestore();
    });

    it("an empty history says so", async () => {
        renderTab(deps(async () => ({items: [], next_cursor: null, total: 0})));
        expect(await screen.findByTestId("history-empty")).toBeInTheDocument();
    });
});
