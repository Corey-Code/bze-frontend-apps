import {beforeEach, describe, expect, it, vi} from "vitest";
import {act, fireEvent, render, screen, within, waitFor} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import type {Dao, DaoControllerResponse, DaoParams} from "@bze/bze-ui-kit";

const nav = vi.hoisted(() => ({push: vi.fn(), replace: vi.fn(), address: undefined as string | undefined}));
const toast = vi.hoisted(() => ({error: vi.fn(), info: vi.fn()}));

vi.mock("next/navigation", () => ({useRouter: () => ({push: nav.push, replace: nav.replace}), usePathname: () => "/dao/4/propose"}));
vi.mock("@interchain-kit/react", () => ({useChain: () => ({address: nav.address})}));
vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...(await importActual<typeof import("@bze/bze-ui-kit")>()),
    getChainName: () => "beezee",
    getTxLanding: vi.fn(async () => "notfound"),
    getTxEvents: vi.fn(async () => null),
    useBZETx: () => ({tx: vi.fn()}),
    useBalances: () => ({getBalanceByDenom: (denom: string) => ({denom, amount: "0"}), isLoading: false}),
    useToast: () => ({toast}),
    useAssets: () => ({
        getAsset: (denom: string) => (denom === "ubze" ? {denom, decimals: 6} : undefined),
        denomTicker: (denom: string) => (denom === "ubze" ? "BZE" : denom),
    }),
    useAssetsValue: () => ({denomUsdValue: () => new BigNumber(0)}),
}));
vi.mock("@/lib/dao-chain", () => ({liveDaoViewDeps: {}, liveRelationDeps: {}, liveNominationChain: {}, liveProposalDeps: {}, liveSubDaoDeps: {}, liveDaoSearch: null}));

import {DAO_ADDRESS, FOURTH, OTHER, PARAMS, SUB_ADDRESS, WALLET} from "@/test/composer-fixtures";
import {pageDao} from "@/test/dao-page-fixtures";
import type {NominationChain} from "@/lib/admin/nomination";
import {truncateAddress} from "@bze/bze-ui-kit";
import type {DaoViewDeps} from "@/lib/dao-view-loader";
import type {RelationDeps} from "@/lib/propose/relations";
import {ProposePage} from "./propose-page";

function deps(dao: Dao, params: DaoParams = PARAMS, open: unknown[] = [], chain: Record<string, unknown> = {}): DaoViewDeps {
    return {
        chain: {
            getDao: vi.fn(async (id: string) => (id === dao.id ? dao : null)),
            getParams: vi.fn(async () => params),
            getController: vi.fn(async () => null),
            getDaoByAddress: vi.fn(async () => null),
            getBalances: vi.fn(async () => [{denom: "ubze", amount: "5000000"}]),
            getOpenProposals: vi.fn(async () => open),
            getStakeSources: vi.fn(async () => []),
            getVotingPower: vi.fn(async () => ({current: "1", proposals: []})),
            ...chain,
        },
        scan: {
            daoDetail: vi.fn(async () => null),
            history: vi.fn(async () => ({items: [], next_cursor: null})),
            votesByVoter: vi.fn(async () => ({items: [], next_cursor: null, supported: true})),
        },
    } as unknown as DaoViewDeps;
}

// DAO 9 "Pollen Fund" nominated Founders; it is run by DAO 12 "Meadow DAO", and the nomination was made at sequence 5
const MEADOW = SUB_ADDRESS;
const pollen = pageDao({id: "9", address: OTHER, admin: MEADOW, name: "Pollen Fund", pending_admin: DAO_ADDRESS, pending_admin_seq: "5"});

const relationDeps = (nominating: Dao[] = []) => ({
    chain: {
        getDao: vi.fn(async (id: string) => nominating.find((d) => d.id === id) ?? null),
        getDaosByAdmin: vi.fn(async () => ({items: [], nextKey: null})),
        getBalances: vi.fn(async () => []),
        getStakeOptions: vi.fn(async () => []),
    },
    scan: {daosNominating: vi.fn(async () => nominating.map((d) => ({id: d.id})))},
}) as unknown as RelationDeps;

/** The chain of the stale check: Meadow DAO changed its admin at `meadowSeq`; null = the controller cannot be read. */
const nominationChain = (meadowSeq: string | null): NominationChain => ({
    getController: async (): Promise<DaoControllerResponse | null> => {
        if (meadowSeq === null) throw new Error("HTTP 500");
        return {controller: "bze1person", end_reason: "ACCOUNT", path: [OTHER, MEADOW]};
    },
    getDaoByAddress: async (address: string) => (address === MEADOW ? pageDao({id: "12", address: MEADOW, name: "Meadow DAO", admin_seq: meadowSeq ?? "0"}) : null),
});

const renderPage = (dao: Dao, over: {nominating?: Dao[]; meadowSeq?: string | null; params?: DaoParams; open?: unknown[]; chain?: Record<string, unknown>} = {}) => render(
    <ChakraProvider value={defaultSystem}>
        <ProposePage id={dao.id} deps={deps(dao, over.params, over.open, over.chain)} relationDeps={relationDeps(over.nominating)} nominationChain={nominationChain(over.meadowSeq === undefined ? "0" : over.meadowSeq)} />
    </ChakraProvider>,
);

const openPicker = async () => {
    fireEvent.click(await screen.findByTestId("add-action"));
    return screen.findByTestId("action-picker");
};

/**
 * A link's prefill shows on the commit that renders it; the toast and the URL clean-up come from
 * effects React can run a moment later. An assertion on either waits for them.
 */
const linkEffectsDone = (assertion: () => void) => waitFor(assertion);

/** The link's info toast came, and no second one follows once React has nothing left to run. */
const toastedOnce = async () => {
    await linkEffectsDone(() => expect(toast.info).toHaveBeenCalled());
    await act(async () => {});
    expect(toast.info).toHaveBeenCalledTimes(1);
};

beforeEach(() => {
    nav.push.mockReset();
    nav.replace.mockReset();
    toast.info.mockReset();
    nav.address = WALLET;
    window.localStorage.clear();
});

describe("the composer's top", () => {
    it("is the proposal page's: a back link to the DAO's Proposals tab, then the title", async () => {
        renderPage(pageDao());
        const back = await screen.findByTestId("propose-back");
        expect(back).toHaveAttribute("href", "/dao/4?tab=proposals");
        expect(back).toHaveTextContent("Founders · proposals");
        expect(screen.getByTestId("propose-title")).toHaveTextContent(/^New proposal$/);
    });

    it("has no breadcrumb and no link to the Overview", async () => {
        renderPage(pageDao());
        await screen.findByTestId("add-action");
        expect(screen.queryByText("← Founders")).toBeNull();
        expect(screen.queryByText(/New proposal for/)).toBeNull();
        expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).not.toContain("/dao/4");
    });
});

describe("a wallet that cannot propose", () => {
    it("opened by link, a non-member of a member list is told at the top, above the form", async () => {
        nav.address = FOURTH;
        window.history.replaceState(null, "", "/dao/4/propose?shortcut=join");
        try {
            renderPage(pageDao());
            const notice = await screen.findByTestId("propose-blocked");
            expect(notice).toHaveAttribute("data-cause", "not-member");
            expect(notice).toHaveTextContent("Only members can propose");
            expect(notice).toHaveTextContent("Ask a member to propose adding you.");
            expect(notice.compareDocumentPosition(screen.getByTestId("proposal-card")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            expect(notice.compareDocumentPosition(screen.getByTestId("submit-panel")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        } finally {
            window.history.replaceState(null, "", "/");
        }
    });

    it("a DAO with every proposal slot in use says so at the top, members too", async () => {
        const full = Array.from({length: Number(PARAMS.max_open_proposals)}, (_, i) => ({id: String(i + 1)}));
        renderPage(pageDao(), {open: full});
        const notice = await screen.findByTestId("propose-blocked");
        expect(notice).toHaveAttribute("data-cause", "full");
        expect(notice).toHaveTextContent("Every proposal slot is in use");
    });

    const stakeDao = pageDao({type: "DAO_TYPE_STAKE", members: [], electorate: {sr_ids: ["000000000017"], dr_denom: ""}});
    const staked = {getStakeSources: vi.fn(async () => [{kind: "sr", id: "17", stakingDenom: "ubze", lockDays: 7, staked: "700", own: "0"}])};

    it("no stake in a closed Stakers DAO says so at the top, naming the token to stake", async () => {
        nav.address = FOURTH;
        renderPage(stakeDao, {chain: {...staked, getVotingPower: vi.fn(async () => ({current: "0", proposals: []}))}});
        const notice = await screen.findByTestId("propose-blocked");
        expect(notice).toHaveAttribute("data-cause", "no-stake");
        expect(notice).toHaveTextContent("Only stakers can propose");
        expect(notice).toHaveTextContent("Proposals here are for stakers. Stake BZE in one of its rewards on the DEX");
    });

    it("a Stakers DAO with nobody staked says so at the top", async () => {
        renderPage(stakeDao);
        const notice = await screen.findByTestId("propose-blocked");
        expect(notice).toHaveAttribute("data-cause", "no-voters");
        expect(notice).toHaveTextContent("Nobody can vote here yet");
    });

    it("some stake (maybe) gets no notice at the top", async () => {
        nav.address = FOURTH;
        renderPage(stakeDao, {chain: staked});
        expect(await screen.findByTestId("proposer-note")).toHaveTextContent("You have stake in this DAO");
        expect(screen.queryByTestId("propose-blocked")).toBeNull();
    });

    it("without a wallet there is no notice at the top", async () => {
        nav.address = undefined;
        renderPage(pageDao());
        expect(await screen.findByTestId("gate-wallet")).toBeInTheDocument();
        expect(screen.queryByTestId("propose-blocked")).toBeNull();
    });

    it("a member who can propose gets no notice at the top", async () => {
        renderPage(pageDao());
        await screen.findByTestId("add-action");
        expect(screen.queryByTestId("propose-blocked")).toBeNull();
    });
});

describe("the join / leave shortcuts", () => {
    it("Leave: offered to a member who is not the last one, and fills in the wallet's removal", async () => {
        renderPage(pageDao());
        fireEvent.click(await screen.findByTestId("shortcut-leave"));
        expect(screen.getByTestId("action-preview")).toHaveTextContent(`Remove ${truncateAddress(WALLET)} (you)`);
        expect((screen.getByTestId("proposal-title") as HTMLInputElement).value).toMatch(/^Remove bze1.* as a member$/);
        expect(screen.getByTestId("shortcut-applied")).toHaveTextContent("Leave Founders");
        expect(screen.getByTestId("shortcut-applied")).toHaveTextContent("Prefilled");
        expect(screen.queryByTestId("shortcut-leave")).toBeNull();
        // the shortcut keeps its rules, but the form does not explain them
        expect(screen.queryByTestId("shortcut-note")).toBeNull();
        expect(screen.queryByText(/^Shown /)).toBeNull();
    });

    it("Prefilled lasts only while the wallet's change is in the list: removing it offers Leave again", async () => {
        renderPage(pageDao());
        fireEvent.click(await screen.findByTestId("shortcut-leave"));
        expect(screen.getByTestId("shortcut-applied")).toHaveTextContent("Prefilled");
        fireEvent.click(screen.getByTestId("action-remove"));
        expect(screen.queryByTestId("shortcut-applied")).toBeNull();
        expect(screen.getByTestId("shortcut-leave")).toBeTruthy();
    });

    it("never adds an action past the limit: with the list full there is no shortcut button", async () => {
        renderPage(pageDao(), {params: {...PARAMS, max_msgs_per_proposal: "1"}});
        expect(await screen.findByTestId("shortcut-leave")).toBeTruthy();
        const picker = await openPicker();
        fireEvent.click(within(picker).getByTestId("add-pay"));
        fireEvent.change(screen.getByTestId("pay-amount"), {target: {value: "1"}});
        fireEvent.change(screen.getByTestId("pay-to"), {target: {value: OTHER}});
        fireEvent.click(screen.getByTestId("action-commit"));
        expect(screen.getAllByTestId("action-row")).toHaveLength(1);
        expect(screen.queryByTestId("shortcut-leave")).toBeNull();
    });

    it("a DAO at its open-proposal limit offers neither shortcut, and the leave link fills nothing in", async () => {
        const full = Array.from({length: Number(PARAMS.max_open_proposals)}, (_, i) => ({id: String(i + 1)}));
        window.history.replaceState(null, "", "/dao/4/propose?shortcut=leave");
        try {
            renderPage(pageDao(), {open: full});
            expect(await screen.findByTestId("gate-blocked")).toBeTruthy();
            expect(screen.queryByTestId("shortcuts")).toBeNull();
            expect(screen.queryAllByTestId("action-row")).toHaveLength(0);
        } finally {
            window.history.replaceState(null, "", "/");
        }
    });

    it("Leave is not shown to the last member, who is told why", async () => {
        renderPage(pageDao({members: [WALLET]}));
        await screen.findByTestId("add-action");
        expect(screen.queryByTestId("shortcut-leave")).toBeNull();
        expect(screen.queryByTestId("shortcuts")).toBeNull();
        expect(screen.getByTestId("shortcut-last-member")).toHaveTextContent("You're the last member. A DAO needs at least one, so Leave is offered again once someone else is added.");
    });

    it("a member who is not the last one gets no last-member note", async () => {
        renderPage(pageDao());
        await screen.findByTestId("shortcut-leave");
        expect(screen.queryByTestId("shortcut-last-member")).toBeNull();
    });

    it("Request to join: a wallet that is not a member of a DAO anyone can submit to", async () => {
        nav.address = FOURTH;
        renderPage(pageDao({config: {...pageDao().config, open_submission: true}}));
        fireEvent.click(await screen.findByTestId("shortcut-join"));
        expect(screen.getByTestId("action-preview")).toHaveTextContent(`Add ${truncateAddress(FOURTH)} (you)`);
        expect(screen.getByTestId("shortcut-applied")).toHaveTextContent("Request to join Founders");
        expect(screen.queryByTestId("shortcut-leave")).toBeNull();
    });

    it("Request to join is not shown when only members can submit, nor to a member, nor on a stake DAO", async () => {
        nav.address = FOURTH;
        const closed = renderPage(pageDao());
        await screen.findByTestId("add-action");
        expect(screen.queryByTestId("shortcut-join")).toBeNull();
        closed.unmount();

        nav.address = WALLET;
        const member = renderPage(pageDao({config: {...pageDao().config, open_submission: true}}));
        await screen.findByTestId("add-action");
        expect(screen.queryByTestId("shortcut-join")).toBeNull();
        member.unmount();

        nav.address = FOURTH;
        renderPage(pageDao({type: "DAO_TYPE_STAKE", members: [], electorate: {sr_ids: ["000000000017"], dr_denom: ""}, config: {...pageDao().config, open_submission: true}}));
        await screen.findByTestId("add-action");
        expect(screen.queryByTestId("shortcuts")).toBeNull();
    });

    it("the not-a-member note does not point to how to join", async () => {
        nav.address = FOURTH;
        renderPage(pageDao());
        const gate = await screen.findByTestId("gate-not-a-voter");
        expect(gate).toHaveTextContent("Ask a member to propose adding you.");
        expect(within(gate).queryAllByRole("link")).toHaveLength(0);
        expect(gate).not.toHaveTextContent(/how to join/i);
    });
});

describe("the shortcuts section and the prefilled toast", () => {
    it("the shortcuts sit in their own section, outside the proposal card", async () => {
        renderPage(pageDao());
        const section = await screen.findByTestId("shortcuts-section");
        expect(section).toHaveTextContent("Shortcuts");
        expect(within(section).getByTestId("shortcut-leave")).toBeTruthy();
        const card = screen.getByTestId("proposal-card");
        expect(card.contains(section)).toBe(false);
        expect(within(card).queryByTestId("shortcut-leave")).toBeNull();
        // above the form
        expect(section.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("once applied, the section goes and the card is titled with the shortcut and Prefilled", async () => {
        renderPage(pageDao());
        fireEvent.click(await screen.findByTestId("shortcut-leave"));
        expect(screen.queryByTestId("shortcuts-section")).toBeNull();
        expect(within(screen.getByTestId("proposal-card")).getByTestId("shortcut-applied")).toHaveTextContent("Prefilled");
    });

    it("a click fills the form and shows an info toast", async () => {
        renderPage(pageDao());
        fireEvent.click(await screen.findByTestId("shortcut-leave"));
        expect(toast.info).toHaveBeenCalledTimes(1);
        expect(toast.info).toHaveBeenCalledWith("Form prefilled to leave Founders. Review it and submit.");
    });

    it("a shortcut link that fills the form shows the info toast once", async () => {
        nav.address = FOURTH;
        window.history.replaceState(null, "", "/dao/4/propose?shortcut=join");
        try {
            renderPage(pageDao({config: {...pageDao().config, open_submission: true}}));
            expect(await screen.findByTestId("shortcut-applied")).toHaveTextContent("Request to join Founders");
            await toastedOnce();
            expect(toast.info).toHaveBeenCalledWith("Form prefilled to request joining Founders. Review it and submit.");
        } finally {
            window.history.replaceState(null, "", "/");
        }
    });

});

describe("accepting a nomination", () => {
    it("a stale nomination is greyed out and disabled, and cannot be added", async () => {
        renderPage(pageDao(), {nominating: [pollen], meadowSeq: "6"});
        const picker = await openPicker();
        const stale = within(picker).getByTestId("stale-nomination-9");
        expect(stale).toBeDisabled();
        expect(stale).toHaveTextContent("Stale");
        expect(stale).toHaveTextContent("Out of date: Meadow DAO, which runs Pollen Fund, changed its admin. Meadow DAO has to nominate again.");
        expect(within(picker).queryByTestId("add-accept-nomination-9")).toBeNull();
    });

    it("a nomination that is still valid is offered", async () => {
        renderPage(pageDao(), {nominating: [pollen], meadowSeq: "5"});
        const picker = await openPicker();
        const accept = within(picker).getByTestId("add-accept-nomination-9");
        expect(accept).not.toBeDisabled();
        expect(within(picker).queryByTestId("stale-nomination-9")).toBeNull();
        fireEvent.click(accept);
        // nothing to fill in: the card joins the list at once
        expect(screen.queryByTestId("action-editor")).toBeNull();
        expect(screen.getByTestId("action-card-title")).toHaveTextContent("Become the admin of Pollen Fund");
    });

    it("stays offered when the stale check cannot be done", async () => {
        renderPage(pageDao(), {nominating: [pollen], meadowSeq: null});
        const picker = await openPicker();
        expect(within(picker).getByTestId("add-accept-nomination-9")).not.toBeDisabled();
    });

    it("the Propose accepting link adds the accept card, fills the title and says so once", async () => {
        window.history.replaceState(null, "", "/dao/4/propose?shortcut=accept&dao=9");
        try {
            renderPage(pageDao(), {nominating: [pollen], meadowSeq: "5"});
            expect(await screen.findByTestId("action-card-title")).toHaveTextContent("Become the admin of Pollen Fund");
            expect(screen.getByTestId("proposal-title")).toHaveValue("Accept the admin role of Pollen Fund");
            expect(screen.queryByTestId("action-edit")).toBeNull();
            await toastedOnce();
            expect(toast.info).toHaveBeenCalledWith("Form prefilled to accept Pollen Fund's nomination. Review it and submit.");
            // the link has done its work: the query is dropped, without a navigation
            await linkEffectsDone(() => expect(window.location.search).toBe(""));
            expect(window.location.pathname).toBe("/dao/4/propose");
            expect(nav.replace).not.toHaveBeenCalled();
        } finally {
            window.history.replaceState(null, "", "/");
        }
    });

    it("an accept link waits for a wallet: the connect state, no form and no toast", async () => {
        nav.address = undefined;
        window.history.replaceState(null, "", "/dao/4/propose?shortcut=accept&dao=9");
        try {
            renderPage(pageDao(), {nominating: [pollen], meadowSeq: "5"});
            expect(await screen.findByTestId("shortcut-needs-wallet")).toBeTruthy();
            expect(screen.queryByTestId("composer")).toBeNull();
            expect(toast.info).not.toHaveBeenCalled();
            // still waiting: the link is kept for when the wallet connects
            expect(window.location.search).toBe("?shortcut=accept&dao=9");
        } finally {
            window.history.replaceState(null, "", "/");
        }
    });

    it("an accept link for a stale or unknown nomination prefills nothing and says nothing", async () => {
        for (const link of ["/dao/4/propose?shortcut=accept&dao=9", "/dao/4/propose?shortcut=accept&dao=77"]) {
            toast.info.mockReset();
            window.history.replaceState(null, "", link);
            try {
                const view = renderPage(pageDao(), {nominating: [pollen], meadowSeq: "6"});
                expect(await screen.findByTestId("no-actions")).toBeTruthy();
                expect(screen.getByTestId("proposal-title")).toHaveValue("");
                expect(toast.info).not.toHaveBeenCalled();
                view.unmount();
            } finally {
                window.history.replaceState(null, "", "/");
            }
        }
    });
});

describe("the composer's layout (board F1)", () => {
    it("is a main card (basics, actions; no size line while small) next to the Before you submit aside, and no draft card", async () => {
        renderPage(pageDao());
        const card = await screen.findByTestId("proposal-card");
        expect(within(card).getByTestId("proposal-title")).toBeTruthy();
        expect(within(card).getByTestId("actions-header")).toHaveTextContent(/^Actions$/);
        expect(within(card).getByTestId("actions-editor")).not.toHaveTextContent(/What it does if it passes|in this order/);
        // a small proposal shows no size line at all
        expect(within(card).queryByTestId("size-meter")).toBeNull();
        expect(card).not.toHaveTextContent(/of 20,000 bytes|of 16 actions/);
        const aside = screen.getByTestId("composer-aside");
        expect(within(aside).getByTestId("submit-panel")).toHaveTextContent("Before you submit");
        expect(screen.queryByTestId("draft-card")).toBeNull();
        expect(screen.queryByTestId("draft-note")).toBeNull();
        expect(aside).not.toHaveTextContent(/Draft saved/);
    });

    it("an action whose form card is still open is never left out silently: Submit waits for it", async () => {
        renderPage(pageDao());
        fireEvent.change(await screen.findByTestId("proposal-title"), {target: {value: "Pay someone"}});
        expect(screen.getByTestId("submit-proposal")).not.toBeDisabled();
        const picker = await openPicker();
        fireEvent.click(within(picker).getByTestId("add-pay"));
        expect(screen.getByTestId("submit-proposal")).toBeDisabled();
        expect(screen.getByTestId("submit-problem")).toHaveTextContent("An action is still open: add it to the proposal or cancel it.");
        fireEvent.click(screen.getByTestId("action-cancel"));
        expect(screen.getByTestId("submit-proposal")).not.toBeDisabled();
    });

    it("a proposal with no actions is a text proposal: it says so and can be submitted", async () => {
        renderPage(pageDao());
        fireEvent.change(await screen.findByTestId("proposal-title"), {target: {value: "We agree on the plan"}});
        expect(screen.getByTestId("no-actions")).toHaveTextContent("No actions: if it passes, nothing runs.");
        expect(screen.queryAllByTestId("action-row")).toHaveLength(0);
        expect(screen.getByTestId("submit-proposal")).not.toBeDisabled();
    });

    it("counts the proposal slots in use from the open proposals", async () => {
        renderPage(pageDao(), {open: [{id: "1"}, {id: "2"}]});
        expect(await screen.findByTestId("proposal-slots")).toHaveTextContent("2 of 10 proposal slots are in use.");
    });

});

describe("no draft is kept on the device", () => {
    it("leaving the page and coming back starts a blank form, and nothing is stored", async () => {
        const first = renderPage(pageDao());
        fireEvent.change(await screen.findByTestId("proposal-title"), {target: {value: "Pay the gardener"}});
        fireEvent.click(screen.getByTestId("shortcut-leave"));
        expect(screen.getAllByTestId("action-row")).toHaveLength(1);
        first.unmount();

        renderPage(pageDao());
        expect(await screen.findByTestId("proposal-title")).toHaveValue("");
        expect(screen.queryAllByTestId("action-row")).toHaveLength(0);
        expect(screen.getByTestId("no-actions")).toBeTruthy();
        expect(window.localStorage.getItem("bze-dao:proposal-draft:4")).toBeNull();
    });

    it("a draft saved by an older version of the page is never restored", async () => {
        window.localStorage.setItem("bze-dao:proposal-draft:4", JSON.stringify({v: 1, title: "Hello", summary: "", expedited: false, actions: [{type: "update-members", fields: {add: "", remove: WALLET}}]}));
        renderPage(pageDao());
        expect(await screen.findByTestId("proposal-title")).toHaveValue("");
        expect(screen.queryAllByTestId("action-row")).toHaveLength(0);
        expect(screen.queryByTestId("draft-restored")).toBeNull();
    });

    it("the old draft is deleted once the composer opens, and the pending lock is kept", async () => {
        const lock = JSON.stringify({v: 1, hash: "AB".repeat(32)});
        window.localStorage.setItem("bze-dao:proposal-draft:4", JSON.stringify({v: 1, title: "Hello", summary: "", expedited: false, actions: []}));
        window.localStorage.setItem("bze-dao:proposal-draft:4:pending", lock);
        renderPage(pageDao());
        await screen.findByTestId("proposal-title");
        // the delete is a mount effect: it may land a tick after the title shows
        await waitFor(() => expect(window.localStorage.getItem("bze-dao:proposal-draft:4")).toBeNull());
        expect(window.localStorage.getItem("bze-dao:proposal-draft:4:pending")).toBe(lock);
    });
});

describe("a prefilled form can be cleared", () => {
    it("after a Leave link: the title, summary and action can all go, the link is dropped, and a remount stays blank", async () => {
        window.history.replaceState(null, "", "/dao/4/propose?shortcut=leave");
        try {
            const first = renderPage(pageDao());
            expect(await screen.findByTestId("shortcut-applied")).toHaveTextContent("Leave Founders");
            await linkEffectsDone(() => expect(window.location.search).toBe(""));

            fireEvent.change(screen.getByTestId("proposal-title"), {target: {value: ""}});
            fireEvent.click(screen.getByTestId("action-remove"));
            expect(screen.getByTestId("proposal-title")).toHaveValue("");
            expect(screen.queryAllByTestId("action-row")).toHaveLength(0);
            expect(screen.queryByTestId("shortcut-applied")).toBeNull();
            first.unmount();

            renderPage(pageDao());
            expect(await screen.findByTestId("proposal-title")).toHaveValue("");
            expect(screen.queryAllByTestId("action-row")).toHaveLength(0);
            expect(toast.info).toHaveBeenCalledTimes(1);
        } finally {
            window.history.replaceState(null, "", "/");
        }
    });

    it("after a shortcut button: Clear all removes the action, and the shortcut is offered again", async () => {
        renderPage(pageDao());
        fireEvent.click(await screen.findByTestId("shortcut-leave"));
        fireEvent.click(screen.getByTestId("actions-clear-all"));
        expect(screen.queryAllByTestId("action-row")).toHaveLength(0);
        expect(screen.getByTestId("shortcut-leave")).toBeTruthy();
        fireEvent.change(screen.getByTestId("proposal-title"), {target: {value: ""}});
        expect(screen.getByTestId("proposal-title")).toHaveValue("");
    });

    it("a link reached by a client-side navigation (the URL changes after the page's first render) still fills the form", async () => {
        window.history.replaceState(null, "", "/dao/4");
        try {
            renderPage(pageDao());
            // what Next does when the navigation commits
            window.history.replaceState(null, "", "/dao/4/propose?shortcut=leave");
            expect(await screen.findByTestId("shortcut-applied")).toHaveTextContent("Leave Founders");
            await linkEffectsDone(() => expect(window.location.search).toBe(""));
        } finally {
            window.history.replaceState(null, "", "/");
        }
    });

    it("other parameters of the link are kept when the shortcut is dropped", async () => {
        window.history.replaceState(null, "", "/dao/4/propose?ref=home&shortcut=leave");
        try {
            renderPage(pageDao());
            expect(await screen.findByTestId("shortcut-applied")).toBeTruthy();
            await linkEffectsDone(() => expect(window.location.search).toBe("?ref=home"));
        } finally {
            window.history.replaceState(null, "", "/");
        }
    });
});

describe("an unknown DAO", () => {
    const view = (d: DaoViewDeps) => render(
        <ChakraProvider value={defaultSystem}>
            <ProposePage id="99" deps={d} relationDeps={relationDeps()} nominationChain={nominationChain("0")} />
        </ChakraProvider>,
    );

    it("shows the shared not found card with one All DAOs button, and no composer", async () => {
        view(deps(pageDao()));
        const card = await screen.findByTestId("not-found-card");
        expect(card).toHaveTextContent("DAO not found");
        expect(card).toHaveTextContent("We couldn't find one for this link. It may be on mainnet or testnet only.");
        expect(screen.getByTestId("not-found-card-action")).toHaveTextContent("All DAOs");
        expect(screen.getByTestId("not-found-card-action")).toHaveAttribute("href", "/");
        expect(screen.queryByTestId("add-action")).toBeNull();
    });

    it("never shows the card while the DAO is still loading", async () => {
        let release: (dao: null) => void = () => {};
        const d = deps(pageDao());
        d.chain.getDao = vi.fn(() => new Promise<null>((resolve) => { release = resolve; }));
        view(d);
        expect(screen.getByTestId("propose-loading")).toBeInTheDocument();
        expect(screen.queryByTestId("not-found-card")).toBeNull();
        release(null);
        expect(await screen.findByTestId("not-found-card")).toBeInTheDocument();
        expect(screen.queryByTestId("propose-loading")).toBeNull();
    });
});
