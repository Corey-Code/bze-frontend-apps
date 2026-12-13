import {beforeEach, describe, expect, it, vi} from "vitest";
import {fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import BigNumber from "bignumber.js";

const nav = vi.hoisted(() => ({search: "tab=proposals", push: vi.fn(), replace: vi.fn()}));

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

import {ScanUnavailableError} from "@/lib/dao-scan";
import {PROPOSAL} from "@/test/proposal-fixtures";
import type {DaoProposalScan, ProposalListRequest} from "@/lib/dao-proposal-scan";
import type {ProposalChain, ProposalDeps} from "@/lib/proposal-loader";
import type {ScanProposalPage, ScanProposalSummary} from "@/lib/proposal-types";
import {PARAMS, THIRD, WALLET} from "@/test/composer-fixtures";
import {pageDao, pageView} from "@/test/dao-page-fixtures";
import type {DaoViewDeps} from "@/lib/dao-view-loader";
import type {StakeSource} from "@/lib/dao-voters";
import {ProposalsTab, type ProposerEligibility} from "./proposals-tab";

const item = (id: number, status: string, over: Partial<ScanProposalSummary> = {}): ScanProposalSummary => ({
    id, dao_id: 4, title: `Proposal ${id}`, status, proposer: "bze1proposer", proposer_label: null, expedited: false,
    submit_time: null, voting_end: "2026-11-01T00:00:00Z", yes: "75", no: "25", abstain: "0", denominator: "200", settled_height: null, message_types: [],
    ...over,
});

const COUNTS = {voting: 3, execution_failed: 1, executed: 8, rejected: 3, expired: 2, cancelled: 1};

function deps(listForDao: DaoProposalScan["listForDao"], chain: Partial<ProposalChain> = {}): ProposalDeps {
    return {
        scan: {listForDao: vi.fn(listForDao), detail: vi.fn(async () => null), votes: vi.fn(async () => null)},
        chain: {getDaoProposals: vi.fn(async () => ({items: [], nextKey: null})), ...chain} as unknown as ProposalChain,
    };
}

const numbered = (items: ScanProposalSummary[], total: number, counts: Record<string, number> | null = COUNTS) =>
    async (): Promise<ScanProposalPage> => ({items, next_cursor: null, total, status_counts: counts});

function renderTab(d: ProposalDeps, {search = "tab=proposals", newProposal = false, eligibility}: {search?: string; newProposal?: boolean; eligibility?: ProposerEligibility} = {}) {
    nav.search = search;
    return render(
        <ChakraProvider value={defaultSystem}>
            <ProposalsTab deps={d} daoId="4" nameOf={(a) => (a === "bze1proposer" ? "Alice" : undefined)} newProposal={newProposal} eligibility={eligibility} />
        </ChakraProvider>,
    );
}

const table = () => screen.getByTestId("proposal-table");
const ends = (i: number) => within(within(table()).getAllByTestId("proposal-row")[i]).getByTestId("row-ends");

beforeEach(() => {
    nav.push.mockReset();
    nav.replace.mockReset();
});

describe("the Proposals tab", () => {
    it("is one table (and phone cards) with #, the proposal and who proposed it, the status, Yes · turnout and When", async () => {
        renderTab(deps(numbered([item(9, "voting", {expedited: true, voting_end: "2099-01-01T00:00:00Z"})], 1)));
        const rows = await within(table()).findAllByTestId("proposal-row");
        expect(rows).toHaveLength(1);
        expect(rows[0]).toHaveTextContent("#9");
        expect(within(rows[0]).getByTestId("proposal-link")).toHaveAttribute("href", "/proposal/9");
        expect(within(rows[0]).getByTestId("row-proposer")).toHaveTextContent("by Alice");
        expect(within(rows[0]).getByTestId("row-status")).toHaveTextContent(/^Voting$/);
        expect(within(rows[0]).getByTestId("row-status")).toHaveAttribute("data-status", "voting");
        expect(within(rows[0]).getByTestId("row-expedited")).toHaveTextContent("Expedited");
        // one "Yes · turnout" column, not two
        expect(within(rows[0]).getByTestId("row-result")).toHaveTextContent("75 % · 50 %");
        expect(within(rows[0]).queryByTestId("row-yes")).toBeNull();
        expect(within(table()).getAllByRole("columnheader", {hidden: true}).map((h) => h.textContent)).toEqual(["#", "Proposal", "Status", "Yes · turnout", "When"]);
        expect(within(rows[0]).getByTestId("row-ends")).toHaveTextContent(/^Ends in \d+ days$/);
        expect(screen.getAllByTestId("proposal-card")).toHaveLength(1);
        expect(screen.queryByText("Load more")).toBeNull();
    });

    it("the status pills use the board's words: ready to settle, passed (executed or failed), and the finished ones", async () => {
        renderTab(deps(numbered([
            item(1, "voting", {voting_end: "2020-01-01T00:00:00Z"}), item(2, "execution_failed"), item(3, "executed"),
            item(4, "rejected"), item(5, "expired"), item(6, "cancelled"),
        ], 6)));
        const rows = await within(table()).findAllByTestId("proposal-row");
        expect(rows.map((r) => within(r).getByTestId("row-status").textContent)).toEqual([
            "Ready to settle", "Passed · execution failed", "Passed · executed", "Rejected", "Expired", "Cancelled",
        ]);
        expect(within(rows[0]).getByTestId("row-ends")).toHaveTextContent(/^Voting ended /);
        expect(within(rows[2]).getByTestId("row-ends")).toHaveTextContent("Voting ended 1 Nov 2026");
    });

    it("the real close dates: an expedited proposal settled early and a cancelled one show their own day; nothing is read for the others", async () => {
        const d = deps(numbered([
            item(1, "executed", {expedited: true, settled_height: 1500}), item(2, "cancelled"), item(3, "executed", {settled_height: 1600}), item(4, "cancelled"),
        ], 4));
        const blockTime = vi.fn(async (h: number) => ({1500: "2026-10-28T09:00:00Z", 300: "2026-10-27T08:00:00Z"} as Record<number, string>)[h] ?? null);
        const closeSource = vi.fn(async (id: string) => (id === "2" ? {height: 300} : id === "1" ? {height: 1500} : null));
        d.closeTimes = {blockTime, closeSource};
        renderTab(d);
        await within(table()).findAllByTestId("proposal-row");
        await waitFor(() => expect(ends(0)).toHaveTextContent("Settled early on 28 Oct 2026"));
        expect(ends(1)).toHaveTextContent("Cancelled on 27 Oct 2026");
        expect(ends(2)).toHaveTextContent("Voting ended 1 Nov 2026");
        // a cancel block that cannot be read: just "Cancelled", never the planned end
        expect(ends(3)).toHaveTextContent(/^Cancelled$/);
        expect(blockTime).not.toHaveBeenCalledWith(1600);
        expect(closeSource.mock.calls.map(([id]) => id).sort()).toEqual(["1", "2", "4"]);
    });

    it("while the close times are read, those rows say just 'Settled' / 'Cancelled', never the planned end; a failed read keeps today's text", async () => {
        const d = deps(numbered([item(1, "executed", {expedited: true, settled_height: 1500}), item(2, "cancelled"), item(3, "executed", {settled_height: 1600})], 3));
        const waiting: ((source: {height: number} | null) => void)[] = [];
        const closeSource = vi.fn(() => new Promise<{height: number} | null>((resolve) => { waiting.push(resolve); }));
        d.closeTimes = {blockTime: vi.fn(async () => null), closeSource};
        renderTab(d);
        await within(table()).findAllByTestId("proposal-row");
        expect(ends(0)).toHaveTextContent(/^Settled$/);
        expect(ends(1)).toHaveTextContent(/^Cancelled$/);
        expect(ends(2)).toHaveTextContent("Voting ended 1 Nov 2026");
        await waitFor(() => expect(waiting).toHaveLength(2));
        waiting.forEach((resolve) => resolve(null));
        await waitFor(() => expect(ends(0)).toHaveTextContent("Voting ended 1 Nov 2026"));
        expect(ends(1)).toHaveTextContent(/^Cancelled$/);
    });

    it("without the close-time reads a cancelled row says just 'Cancelled'", async () => {
        renderTab(deps(numbered([item(6, "cancelled")], 1)));
        const rows = await within(table()).findAllByTestId("proposal-row");
        expect(within(rows[0]).getByTestId("row-ends")).toHaveTextContent(/^Cancelled$/);
    });

    it("the status segments carry Scan's counts: Active = voting + execution failed, All the sum", async () => {
        renderTab(deps(numbered([item(9, "voting")], 18)));
        await within(table()).findAllByTestId("proposal-row");
        const count = (v: string) => within(screen.getByTestId(`status-${v}`)).getByTestId("status-count").textContent;
        expect(["all", "active", "passed", "rejected", "expired", "cancelled"].map(count)).toEqual(["18", "4", "8", "3", "2", "1"]);
        expect(screen.getByTestId("status-all")).toHaveAttribute("aria-pressed", "true");
    });

    it("without status_counts the segments have no numbers", async () => {
        renderTab(deps(numbered([item(9, "voting")], 1, null)));
        await within(table()).findAllByTestId("proposal-row");
        expect(screen.getByTestId("status-active")).toHaveTextContent("Active");
        expect(screen.queryAllByTestId("status-count")).toHaveLength(0);
    });

    it("asks Scan for the filter and the page in the URL", async () => {
        const d = deps(numbered([item(9, "voting")], 30));
        renderTab(d, {search: "tab=proposals&status=active&page=2"});
        await within(table()).findAllByTestId("proposal-row");
        expect(d.scan.listForDao).toHaveBeenCalledWith("4", {statuses: ["active"], page: 2, limit: 20});
        expect(screen.getByTestId("status-active")).toHaveAttribute("aria-pressed", "true");
    });

    it("a status change replaces the URL and starts at page 1, keeping tab=proposals", async () => {
        renderTab(deps(numbered([item(9, "voting")], 30)), {search: "tab=proposals&page=2"});
        await within(table()).findAllByTestId("proposal-row");
        fireEvent.click(screen.getByTestId("status-rejected"));
        expect(nav.replace).toHaveBeenCalledWith("/dao/4?tab=proposals&status=rejected", {scroll: false});
    });

    it("under All the active rows come first, tinted, with the rule after the last one", async () => {
        renderTab(deps(numbered([item(9, "voting"), item(10, "execution_failed"), item(11, "rejected"), item(5, "cancelled")], 4)));
        const rows = await within(table()).findAllByTestId("proposal-row");
        expect(rows.map((r) => r.getAttribute("data-active"))).toEqual(["true", "true", null, null]);
        expect(rows.map((r) => r.getAttribute("data-rule"))).toEqual([null, "after", null, null]);
    });

    it("under another status the active rows keep their tint, with no rule", async () => {
        renderTab(deps(numbered([item(9, "voting"), item(10, "execution_failed")], 2)), {search: "tab=proposals&status=active"});
        const rows = await within(table()).findAllByTestId("proposal-row");
        expect(rows.map((r) => r.getAttribute("data-active"))).toEqual(["true", "true"]);
        expect(rows.every((r) => r.getAttribute("data-rule") === null)).toBe(true);
    });

    it("numbered pages with a total: the count line and a pushed page", async () => {
        renderTab(deps(numbered(Array.from({length: 20}, (_, i) => item(40 - i, "executed")), 45)));
        await within(table()).findAllByTestId("proposal-row");
        expect(screen.getByTestId("pagination")).toHaveTextContent("1–20 of 45 proposals");
        fireEvent.click(within(screen.getByTestId("pager-desktop")).getByRole("button", {name: "Page 3", hidden: true}));
        expect(nav.push).toHaveBeenCalledWith("/dao/4?tab=proposals&page=3", {scroll: false});
    });

    it("a page past the end goes to the last page, keeping the status", async () => {
        renderTab(deps(numbered([], 23)), {search: "tab=proposals&status=passed&page=9"});
        await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/dao/4?tab=proposals&status=passed&page=2", {scroll: false}));
        expect(screen.queryByText("No proposals with this status")).toBeNull();
    });

    it("without a total (an older Scan): Prev / Next over next_cursor only", async () => {
        const listForDao = vi.fn(async (_id: string, request: ProposalListRequest): Promise<ScanProposalPage> =>
            request.cursor ? {items: [item(3, "rejected")], next_cursor: null} : {items: [item(9, "executed")], next_cursor: "c1"});
        const d = deps(listForDao);
        renderTab(d);
        await within(table()).findAllByTestId("proposal-row");
        expect(screen.queryByTestId("pagination")).toBeNull();
        expect(screen.getByTestId("prev-next")).toHaveTextContent("Page 1");
        fireEvent.click(within(screen.getByTestId("pager-desktop")).getByRole("button", {name: "Next page", hidden: true}));
        await waitFor(() => expect(within(table()).getByTestId("proposal-row")).toHaveTextContent("#3"));
        expect(d.scan.listForDao).toHaveBeenLastCalledWith("4", {statuses: [], cursor: "c1", limit: 20});
        expect(nav.push).not.toHaveBeenCalled();
    });

    it("Scan down: Active lists the chain's live proposals, with Prev / Next by key", async () => {
        const getDaoProposals = vi.fn(async () => ({items: [{...PROPOSAL, id: "6", title: "From the chain"}], nextKey: "k2"}));
        renderTab(deps(async () => { throw new ScanUnavailableError("down"); }, {getDaoProposals}), {search: "tab=proposals&status=active"});
        expect(await within(table()).findByText("From the chain")).toBeInTheDocument();
        expect(screen.getByText(/read from the chain/)).toBeInTheDocument();
        expect(screen.getByTestId("prev-next")).toBeInTheDocument();
        expect(screen.queryAllByTestId("status-count")).toHaveLength(0);
    });

    it("Scan down: the other statuses say they need BZE Scan", async () => {
        renderTab(deps(async () => { throw new ScanUnavailableError("down"); }), {search: "tab=proposals&status=passed"});
        expect(await screen.findByTestId("needs-scan")).toHaveTextContent("needs BZE Scan");
        expect(screen.queryByTestId("proposal-table")).toBeNull();
        fireEvent.click(screen.getByText("Show the active ones"));
        expect(nav.replace).toHaveBeenCalledWith("/dao/4?tab=proposals&status=active", {scroll: false});
    });

    it("an empty status says so", async () => {
        renderTab(deps(numbered([], 0)), {search: "tab=proposals&status=expired"});
        expect(await screen.findByText("No proposals with this status")).toBeInTheDocument();
        expect(screen.getByTestId("proposals-empty")).toHaveTextContent("Pick another status, or All.");
    });

    it("New proposal sits next to the filter, only when offered", async () => {
        const {unmount} = renderTab(deps(numbered([item(9, "voting")], 1)), {newProposal: true});
        await within(table()).findAllByTestId("proposal-row");
        expect(screen.getByTestId("new-proposal")).toHaveAttribute("href", "/dao/4/propose");
        expect(screen.getByTestId("status-filter").parentElement?.parentElement).toContainElement(screen.getByTestId("new-proposal"));
        unmount();
        renderTab(deps(numbered([item(9, "voting")], 1)));
        await within(table()).findAllByTestId("proposal-row");
        expect(screen.queryByTestId("new-proposal")).toBeNull();
    });
});

describe("New proposal checks who may propose", () => {
    const viewDeps = (power: () => Promise<unknown>) => ({chain: {getVotingPower: vi.fn(power)}}) as unknown as DaoViewDeps;
    const source = (staked: string): StakeSource => ({kind: "sr", id: "17", stakingDenom: "ubze", lockDays: 7, staked, own: "0"});
    const stakeDao = pageDao({type: "DAO_TYPE_STAKE", members: [], electorate: {sr_ids: ["000000000017"], dr_denom: ""}});
    const stakeView = pageView(stakeDao, {sources: {ok: true, value: [source("700")]}});
    const power = (current: string) => async () => ({current, proposals: []});
    const full = Array.from({length: Number(PARAMS.max_open_proposals)}, (_, i) => ({id: String(i + 1)}));

    const renderChecked = async (eligibility: ProposerEligibility) => {
        renderTab(deps(numbered([item(9, "voting")], 1)), {newProposal: true, eligibility});
        await within(table()).findAllByTestId("proposal-row");
    };

    const expectBlocked = async (cause: string, title: string, message: string | RegExp) => {
        const reason = await screen.findByTestId("new-proposal-blocked");
        expect(reason).toHaveAttribute("data-cause", cause);
        expect(reason).toHaveTextContent(title);
        expect(reason).toHaveTextContent(message);
        const button = screen.getByTestId("new-proposal");
        expect(button).toBeDisabled();
        expect(button).toHaveAttribute("aria-describedby", reason.id);
        expect(button).toHaveAccessibleDescription(reason.textContent ?? "");
        expect(button).not.toHaveAttribute("href");
        expect(screen.queryByRole("link", {name: "New proposal"})).toBeNull();
    };

    const expectActive = () => {
        expect(screen.getByTestId("new-proposal")).toHaveAttribute("href", "/dao/4/propose");
        expect(screen.queryByTestId("new-proposal-blocked")).toBeNull();
    };

    it("not a member of a member list: disabled, with Only members can propose under it", async () => {
        await renderChecked({deps: viewDeps(power("0")), view: pageView(pageDao()), wallet: THIRD});
        await expectBlocked("not-member", "Only members can propose", "Ask a member to propose adding you.");
    });

    it("no stake in a closed Stakers DAO: disabled once the wallet's power is read", async () => {
        const d = viewDeps(power("0"));
        await renderChecked({deps: d, view: stakeView, wallet: THIRD});
        await expectBlocked("no-stake", "Only stakers can propose", "Proposals here are for stakers. Stake BZE in one of its rewards on the DEX");
        expect(d.chain.getVotingPower).toHaveBeenCalledWith("4", THIRD);
    });

    it("a DAO without voters: disabled for everyone", async () => {
        await renderChecked({deps: viewDeps(power("0")), view: pageView(pageDao({members: []})), wallet: WALLET});
        await expectBlocked("no-voters", "Nobody can vote here yet", /nobody who can vote yet \(1119\)/);
    });

    it("every proposal slot in use: disabled for everyone, members too", async () => {
        await renderChecked({deps: viewDeps(power("0")), view: pageView(pageDao(), {openProposals: {ok: true, value: full as never}}), wallet: WALLET});
        await expectBlocked("full", "Every proposal slot is in use", /proposal slots are in use\. Wait for one to be settled \(1120\)/);
    });

    it("stays active for a member (allowed)", async () => {
        await renderChecked({deps: viewDeps(power("0")), view: pageView(pageDao()), wallet: WALLET});
        expectActive();
    });

    /**
     * Renders the button for `power` next to a control whose power read says "no stake" for the same view. Both reads
     * answer in the same turn, so once the control shows its reason the other has taken its answer in too: an active
     * button then is the status, not a read still loading.
     */
    const renderSettled = async (read: () => Promise<unknown>) => {
        const d = viewDeps(read);
        const tested = renderTab(deps(numbered([item(9, "voting")], 1)), {newProposal: true, eligibility: {deps: d, view: stakeView, wallet: THIRD}});
        const control = render(
            <ChakraProvider value={defaultSystem}>
                <ProposalsTab deps={deps(numbered([item(9, "voting")], 1))} daoId="5" nameOf={() => undefined} newProposal eligibility={{deps: viewDeps(power("0")), view: stakeView, wallet: THIRD}} />
            </ChakraProvider>,
        );
        expect(await within(control.container).findByTestId("new-proposal-blocked")).toBeInTheDocument();
        expect(d.chain.getVotingPower).toHaveBeenCalledWith("4", THIRD);
        return tested.container;
    };

    it("some stake in a Stakers DAO (maybe) keeps it active: the chain decides", async () => {
        const tested = await renderSettled(power("500"));
        expect(within(tested).getByTestId("new-proposal")).toHaveAttribute("href", "/dao/4/propose");
        expect(within(tested).queryByTestId("new-proposal-blocked")).toBeNull();
    });

    it("stays active while the power is loading and when it cannot be read", async () => {
        const {unmount} = renderTab(deps(numbered([item(9, "voting")], 1)), {newProposal: true, eligibility: {deps: viewDeps(() => new Promise(() => {})), view: stakeView, wallet: THIRD}});
        await within(table()).findAllByTestId("proposal-row");
        expectActive();
        unmount();

        const tested = await renderSettled(async () => { throw new Error("HTTP 500"); });
        expect(within(tested).getByTestId("new-proposal")).toHaveAttribute("href", "/dao/4/propose");
        expect(within(tested).queryByTestId("new-proposal-blocked")).toBeNull();
    });

    it("without a wallet there is no check: the plain link when offered, and no reason", async () => {
        const d = viewDeps(power("0"));
        await renderChecked({deps: d, view: pageView(pageDao()), wallet: null});
        expectActive();
        expect(d.chain.getVotingPower).not.toHaveBeenCalled();
    });
});
