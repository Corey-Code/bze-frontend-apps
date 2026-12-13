import {beforeEach, describe, expect, it, vi} from "vitest";
import {render, screen} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import type {Dao} from "@bze/bze-ui-kit";

const nav = vi.hoisted(() => ({search: "", push: vi.fn(), replace: vi.fn(), address: undefined as string | undefined}));

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(nav.search),
    useRouter: () => ({push: nav.push, replace: nav.replace}),
}));
vi.mock("@interchain-kit/react", () => ({useChain: () => ({address: nav.address})}));
vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...(await importActual<typeof import("@bze/bze-ui-kit")>()),
    getChainName: () => "beezee",
    useToast: () => ({toast: {error: vi.fn()}}),
    useAssets: () => ({
        getAsset: (denom: string) => (denom === "ubze" ? {denom, decimals: 6} : undefined),
        denomTicker: (denom: string) => (denom === "ubze" ? "BZE" : denom),
    }),
    useAssetsValue: () => ({denomUsdValue: () => new BigNumber(0)}),
}));
vi.mock("@/lib/dao-chain", () => ({liveDaoViewDeps: {}, liveProposalDeps: {}, liveSubDaoDeps: {}, liveRelationDeps: {}, liveNominationChain: {}, liveTreasuryScan: {}}));

import {FOURTH, PARAMS, THIRD, WALLET} from "@/test/composer-fixtures";
import {pageDao} from "@/test/dao-page-fixtures";
import type {NominationNoticeDeps} from "@/lib/dao-nominations";
import type {SubDaoDeps} from "@/lib/dao-subdaos";
import type {ScanDaoDetail} from "@/lib/dao-types";
import type {DaoViewDeps} from "@/lib/dao-view-loader";
import type {ProposalDeps} from "@/lib/proposal-loader";
import type {TreasuryScan} from "@/lib/treasury-activity";
import {DaoPage} from "./dao-page";

function deps(dao: Dao, detail: Partial<ScanDaoDetail> | null = {proposals_open: 1, proposals_total: 3}): DaoViewDeps {
    return {
        chain: {
            getDao: vi.fn(async (id: string) => (id === dao.id ? dao : null)),
            getParams: vi.fn(async () => PARAMS),
            getController: vi.fn(async () => null),
            getDaoByAddress: vi.fn(async () => null),
            getBalances: vi.fn(async () => [{denom: "ubze", amount: "5000000"}]),
            getOpenProposals: vi.fn(async () => []),
            getStakeSources: vi.fn(async () => []),
            getVotingPower: vi.fn(async () => ({current: "1", proposals: []})),
        },
        scan: {
            daoDetail: vi.fn(async () => detail as ScanDaoDetail | null),
            history: vi.fn(async () => ({items: [], next_cursor: null})),
            votesByVoter: vi.fn(async () => ({items: [], next_cursor: null, supported: true})),
        },
    } as unknown as DaoViewDeps;
}

const proposalDeps = {
    chain: {getDaoProposals: vi.fn(async () => ({items: [], nextKey: null}))},
    scan: {listForDao: vi.fn(async () => ({items: [], next_cursor: null}))},
} as unknown as ProposalDeps;

const subDaoDeps: SubDaoDeps = {chain: {getDaosByAdmin: async () => ({items: [], nextKey: null})}, scan: {listDaos: async () => ({items: [], next_cursor: null, supported: true, total: null})}};

/** No DAO nominated this one, unless a test says so. */
const noNominations: NominationNoticeDeps = {
    nominations: {chain: {getDao: async () => null}, scan: {daosNominating: async () => []}},
    staleness: {getController: async () => null, getDaoByAddress: async () => null},
};

const treasuryScan: TreasuryScan = {activity: vi.fn(async () => ({items: [], next_cursor: null, total: 0}))};

function renderPage(dao: Dao, {search = "", address, nominationDeps = noNominations}: {search?: string; address?: string; nominationDeps?: NominationNoticeDeps} = {}) {
    nav.search = search;
    nav.address = address;
    return render(
        <ChakraProvider value={defaultSystem}>
            <DaoPage id={dao.id} deps={deps(dao)} proposalDeps={proposalDeps} subDaoDeps={subDaoDeps} nominationDeps={nominationDeps} treasuryScan={treasuryScan} />
        </ChakraProvider>,
    );
}

beforeEach(() => {
    nav.push.mockReset();
    nav.replace.mockReset();
});

describe("the DAO page", () => {
    describe("Request to join, in Who votes", () => {
        const open = (over: Partial<Dao> = {}) => pageDao({config: {...pageDao().config, open_submission: true}, ...over});

        it("is offered to a wallet that is not a member of a DAO open to anyone, and opens the composer with the join shortcut", async () => {
            renderPage(open(), {address: FOURTH});
            const link = await screen.findByTestId("request-to-join");
            expect(link).toHaveAttribute("href", "/dao/4/propose?shortcut=join");
            expect(link).toHaveTextContent("Request to join");
            expect(screen.getByTestId("join-note")).toHaveTextContent("You're not a member. Proposals here are open to anyone: ask to join with a proposal that adds you.");
        });

        it("is not offered to a member, to a DAO only its members can submit to, nor without a wallet", async () => {
            const member = renderPage(open(), {address: WALLET});
            await screen.findByTestId("voters-panel");
            expect(screen.queryByTestId("request-to-join")).toBeNull();
            member.unmount();

            const closed = renderPage(pageDao(), {address: FOURTH});
            await screen.findByTestId("voters-panel");
            expect(screen.queryByTestId("request-to-join")).toBeNull();
            closed.unmount();

            renderPage(open());
            await screen.findByTestId("voters-panel");
            expect(screen.queryByTestId("request-to-join")).toBeNull();
        });

        it("is not offered when the DAO cannot take a proposal now (no voters)", async () => {
            renderPage(open({members: []}), {address: FOURTH});
            await screen.findByTestId("no-voters");
            expect(screen.queryByTestId("request-to-join")).toBeNull();
        });
    });

    it("opens on the Overview: Who controls it, Who votes, Treasury and the wallet's power", async () => {
        renderPage(pageDao(), {address: WALLET});
        expect(await screen.findByTestId("overview-tab")).toBeInTheDocument();
        expect(screen.getByTestId("dao-tab-overview")).toHaveAttribute("aria-current", "page");
        expect(screen.getByTestId("control-panel")).toBeInTheDocument();
        expect(screen.getByTestId("voters-panel")).toBeInTheDocument();
        expect(screen.getByTestId("treasury-panel")).toBeInTheDocument();
        expect(await screen.findByTestId("power-panel")).toBeInTheDocument();
        expect(await screen.findByTestId("proposals-counter")).toHaveTextContent("1/3");
    });

    it("has no How to join, no Leave, no Rules card, no treasury footnote, no Free-proposals warning and no DAO number", async () => {
        renderPage(pageDao(), {address: WALLET});
        await screen.findByTestId("overview-tab");
        expect(screen.queryByTestId("join-panel")).toBeNull();
        expect(screen.queryByText("How to join")).toBeNull();
        expect(screen.queryByTestId("leave-dao")).toBeNull();
        expect(screen.queryByTestId("request-to-join")).toBeNull();
        expect(screen.queryByText(/Leave/)).toBeNull();
        expect(screen.queryByTestId("rules-panel")).toBeNull();
        expect(screen.queryByText(/held by the DAO module/)).toBeNull();
        expect(screen.queryByText(/Proposals are free here/)).toBeNull();
        expect(screen.queryByText(/Member since/)).toBeNull();
        expect(document.body.textContent).not.toMatch(/DAO #/);
        expect(screen.queryByRole("link", {name: "New proposal"})).toBeNull();
    });

    it("?tab=proposals opens the Proposals tab, with New proposal for a connected wallet", async () => {
        renderPage(pageDao(), {search: "tab=proposals", address: WALLET});
        expect(await screen.findByTestId("proposals-tab")).toBeInTheDocument();
        expect(screen.getByTestId("dao-tab-proposals")).toHaveAttribute("aria-current", "page");
        expect(screen.getByTestId("new-proposal")).toHaveAttribute("href", "/dao/4/propose");
        expect(screen.queryByTestId("overview-tab")).toBeNull();
    });

    it("no New proposal without a wallet", async () => {
        renderPage(pageDao(), {search: "tab=proposals"});
        expect(await screen.findByTestId("proposals-tab")).toBeInTheDocument();
        expect(screen.queryByTestId("new-proposal")).toBeNull();
    });

    it("?tab=history opens the History tab; an unknown tab is the Overview", async () => {
        const {unmount} = renderPage(pageDao(), {search: "tab=history"});
        expect(await screen.findByTestId("history-tab")).toBeInTheDocument();
        unmount();
        renderPage(pageDao(), {search: "tab=nope"});
        expect(await screen.findByTestId("overview-tab")).toBeInTheDocument();
    });

    it("?tab=treasury opens the Treasury tab on the DAO's account, the treasury's tokens as its token filter", async () => {
        const dao = pageDao();
        renderPage(dao, {search: "tab=treasury"});
        expect(await screen.findByTestId("treasury-tab")).toBeInTheDocument();
        expect(await screen.findByTestId("treasury-empty")).toBeInTheDocument();
        expect(treasuryScan.activity).toHaveBeenCalledWith(dao.address, {page: 1}, 20, {category: null, denom: null, incoming: false});
        expect(screen.getByRole("option", {name: "BZE"})).toHaveAttribute("value", "ubze");
    });

    it("the Admin console tab is there for the admin", async () => {
        renderPage(pageDao({admin: THIRD}), {address: THIRD});
        expect(await screen.findByTestId("admin-console-link")).toHaveAttribute("href", "/dao/4/admin");
    });
});

describe("the nomination notice (D2): another DAO nominated this one to run it", () => {
    // Wax Works (9) nominated Founders; Pollen Fund (11), run by Meadow DAO (12), nominated it at sequence 5
    const MEADOW = "bze1qyqszqgpqyqszqgpqyqszqgpqyqszqgp0hd4lt";
    const waxWorks = pageDao({id: "9", address: THIRD, admin: THIRD, name: "Wax Works", pending_admin: pageDao().address});
    const pollen = pageDao({id: "11", address: FOURTH, admin: MEADOW, name: "Pollen Fund", pending_admin: pageDao().address, pending_admin_seq: "5"});
    const nominated = (list: Dao[], meadowSeq = "6"): NominationNoticeDeps => ({
        nominations: {chain: {getDao: async (id: string) => list.find((d) => d.id === id) ?? null}, scan: {daosNominating: async () => list.map((d) => ({id: d.id}))}},
        staleness: {
            getController: async () => ({controller: "bze1person", end_reason: "ACCOUNT", path: [FOURTH, MEADOW]}),
            getDaoByAddress: async (address: string) => (address === MEADOW ? pageDao({id: "12", address: MEADOW, name: "Meadow DAO", admin_seq: meadowSeq}) : null),
        },
    });

    it("a member sees one notice per nomination: Propose accepting opens the composer with the accept action", async () => {
        renderPage(pageDao(), {address: WALLET, nominationDeps: nominated([waxWorks])});
        const notice = await screen.findByTestId("nomination-notice-9");
        expect(screen.getByTestId("nomination-notice-title")).toHaveTextContent("Wax Works nominated Founders to run it");
        expect(screen.getByTestId("nomination-notice-pill")).toHaveTextContent("Nominated");
        expect(screen.getByTestId("nomination-notice-text")).toHaveTextContent("Accepting needs a proposal.");
        expect(screen.getByTestId("nomination-notice-view")).toHaveAttribute("href", "/dao/9");
        expect(screen.getByTestId("nomination-notice-view")).toHaveTextContent("View Wax Works");
        expect(screen.getByTestId("nomination-notice-propose")).toHaveAttribute("href", "/dao/4/propose?shortcut=accept&dao=9");
        expect(notice).toHaveTextContent("Propose accepting");
    });

    it("a stale nomination: the Stale pill, the out-of-date line and View only", async () => {
        renderPage(pageDao(), {address: WALLET, nominationDeps: nominated([pollen])});
        const notice = await screen.findByTestId("nomination-notice-11");
        expect(notice).toHaveTextContent("Pollen Fund nominated Founders to run it");
        expect(screen.getByTestId("nomination-notice-pill")).toHaveTextContent("Stale");
        expect(screen.getByTestId("nomination-notice-text")).toHaveTextContent("Out of date: Meadow DAO, which runs Pollen Fund, changed its admin. Meadow DAO has to nominate again.");
        expect(screen.getByTestId("nomination-notice-view")).toBeInTheDocument();
        expect(screen.queryByTestId("nomination-notice-propose")).toBeNull();
    });

    it("a check that cannot be done counts as live", async () => {
        const broken = {...nominated([pollen]), staleness: {getController: async () => { throw new Error("down"); }, getDaoByAddress: async () => null}};
        renderPage(pageDao(), {address: WALLET, nominationDeps: broken});
        await screen.findByTestId("nomination-notice-11");
        expect(screen.getByTestId("nomination-notice-pill")).toHaveTextContent("Nominated");
        expect(screen.getByTestId("nomination-notice-propose")).toBeInTheDocument();
    });

    it("is not shown to a wallet that cannot propose here, nor without a wallet", async () => {
        const outsider = renderPage(pageDao(), {address: FOURTH, nominationDeps: nominated([waxWorks])});
        await screen.findByTestId("voters-panel");
        expect(screen.queryByTestId("nomination-notices")).toBeNull();
        outsider.unmount();

        renderPage(pageDao(), {nominationDeps: nominated([waxWorks])});
        await screen.findByTestId("voters-panel");
        expect(screen.queryByTestId("nomination-notices")).toBeNull();
    });

    it("the DAO's own account admin is sent to the Admin console instead", async () => {
        renderPage(pageDao({admin: FOURTH}), {address: FOURTH, nominationDeps: nominated([waxWorks])});
        await screen.findByTestId("nomination-notice-9");
        expect(screen.getByTestId("nomination-notice-console")).toHaveAttribute("href", "/dao/4/admin");
        expect(screen.getByTestId("nomination-notice-console")).toHaveTextContent("Accept in the Admin console");
        expect(screen.queryByTestId("nomination-notice-propose")).toBeNull();
    });
});

describe("an unknown DAO", () => {
    const view = (d: DaoViewDeps, id = "9") => render(
        <ChakraProvider value={defaultSystem}>
            <DaoPage id={id} deps={d} proposalDeps={proposalDeps} subDaoDeps={subDaoDeps} />
        </ChakraProvider>,
    );

    it("shows the shared not found card with one All DAOs button, and nothing else", async () => {
        nav.search = "";
        view(deps(pageDao()));
        const card = await screen.findByTestId("not-found-card");
        expect(card).toHaveTextContent("DAO not found");
        expect(card).toHaveTextContent("We couldn't find one for this link. It may be on mainnet or testnet only.");
        expect(screen.getByTestId("not-found-card-action")).toHaveTextContent("All DAOs");
        expect(screen.getByTestId("not-found-card-action")).toHaveAttribute("href", "/");
        expect(screen.queryByTestId("dao-shell")).toBeNull();
    });

    it("an id that is no number gets the same card", async () => {
        nav.search = "";
        view(deps(pageDao()), "abc");
        expect(await screen.findByTestId("not-found-card")).toHaveTextContent("DAO not found");
    });

    it("never shows the card while the DAO is still loading", async () => {
        nav.search = "";
        let release: (dao: null) => void = () => {};
        const d = deps(pageDao());
        d.chain.getDao = vi.fn(() => new Promise<null>((resolve) => { release = resolve; }));
        view(d);
        expect(screen.getByTestId("dao-loading")).toBeInTheDocument();
        expect(screen.queryByTestId("not-found-card")).toBeNull();
        release(null);
        expect(await screen.findByTestId("not-found-card")).toBeInTheDocument();
        expect(screen.queryByTestId("dao-loading")).toBeNull();
    });
});
