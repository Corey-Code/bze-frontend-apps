import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode } from "react";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";

// /dao/new: who votes (token stakers or a member list); for stakers the Token step, then the shared
// CreateDaoFlow (mocked here) with the stake preset worked out from the token's rewards; for a member
// list the flow with the member-list preset. Wallet, chain queries and the flow are mocked; the picker, the
// guided steps, the Done screen and the electorate maths are real.
const { HONEY, MOON, DUST, mk } = vi.hoisted(() => ({
    HONEY: "factory/bze1owner/uhoney",
    MOON: "factory/bze1owner/umoon",
    DUST: "factory/bze1owner/udust",
    mk: (denom: string, ticker: string) => ({ denom, ticker, name: ticker, decimals: 6, logo: "", type: "Factory", supply: 1000n, stable: false, verified: false }),
}));
const sr = (id: number, denom: string, lock: number, staked: string) => ({ reward_id: String(id), staking_denom: denom, lock, staked_amount: staked });

const h = vi.hoisted(() => ({
    query: { current: new URLSearchParams() },
    daoParams: { current: { status: "ready", params: { max_sr_per_dao: "5", min_electorate_lock_days: 5 } } as Record<string, unknown> },
    rewards: { current: [] as ReturnType<typeof sr>[] },
    rewardsError: { current: false },
    refreshRewards: vi.fn(),
    retryParams: vi.fn(),
    rerender: { current: undefined as undefined | (() => void) },
    drs: { current: {} as Record<string, { staking_denom: string; lock: number; staked_amount: string; min_stake: string }> },
    wallet: { address: "bze1me" as string | undefined },
    admins: { current: {} as Record<string, string> },
    flowProps: [] as Array<Record<string, unknown>>,
    panel: { current: undefined as undefined | { rows: { label: string; value: string }[] } },
    mounts: { current: 0 },
    push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({
        // a real router changes the URL: keep the query in step and re-render
        push: (url: string) => { h.push(url); h.query.current = new URLSearchParams(url.split("?")[1] ?? ""); h.rerender.current?.(); },
        replace: vi.fn(),
    }),
    usePathname: () => "/dao/new",
    useSearchParams: () => h.query.current,
}));
vi.mock("@interchain-kit/react", () => ({ useChain: () => ({ address: h.wallet.address }) }));
vi.mock("@/hooks/useDaoParams", () => ({ useDaoParams: () => ({ ...h.daoParams.current, retry: h.retryParams }) }));
vi.mock("@/hooks/useStakingRewards", () => ({
    useStakingRewards: () => ({ rewards: h.rewardsError.current ? [] : h.rewards.current, isLoading: false, hasError: h.rewardsError.current, refresh: h.refreshRewards }),
}));
vi.mock("@/hooks/useDenomReward", () => ({
    useDenomReward: (denom: string) => ({ denomReward: h.drs.current[denom], schedules: [], prizes: [], isLoading: false, hasError: false, refresh: vi.fn() }),
}));
vi.mock("@/hooks/useDenomAdmin", () => ({
    useDenomAdmin: (denom: string) => ({ admin: h.admins.current[denom], mintable: true, isLoading: false, refresh: vi.fn() }),
}));
vi.mock("@/hooks/useMyTokens", () => ({ useMyTokens: () => ({ tokens: [] }) }));
vi.mock("@/hooks/useAllDenomRewards", () => ({
    useAllDenomRewards: () => ({ list: Object.values(h.drs.current), isLoading: false, hasError: false, retry: vi.fn() }),
}));
vi.mock("@/components/token-page/transfer-admin-dialog", () => ({
    TransferAdminDialog: ({ initialAddress }: { initialAddress?: string }) => <div data-testid="transfer-dialog">{initialAddress}</div>,
}));
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    const { useState, useEffect } = await import("react");
    const assets = [mk(HONEY, "HONEY"), mk(MOON, "MOON"), mk(DUST, "DUST"), { ...mk("ubze", "BZE"), type: "Native" }];
    return {
        ...actual,
        useAssets: () => ({ assets, isLoading: false, nativeAsset: assets[3], getAsset: (d: string) => assets.find(a => a.denom === d) }),
        useAssetsContext: () => ({ usdPricesMap: new Map() }),
        getDaoApp: () => ({ href: "https://dao.example" }),
        CreateDaoFlow: (props: { onCreated: (c: { id: string; address: string; txHash: string }) => void; onDraftChange?: (d: undefined) => void; onPanel?: (p: unknown) => void }) => {
            // a new id on every mount, so a test sees whether the flow was remounted
            const [mount] = useState(() => ++h.mounts.current);
            const [unread, setUnread] = useState(false);
            const { onPanel } = props;
            useEffect(() => { if (h.panel.current) onPanel?.(h.panel.current); }, [onPanel]);
            h.flowProps.push(props as unknown as Record<string, unknown>);
            // like the real flow: the DAO exists, so the draft is spent first; then the created DAO, when its id was read
            const finish = () => { props.onDraftChange?.(undefined); props.onCreated({ id: "9", address: "bze1newdao", txHash: "ABCD" }); };
            const finishUnread = () => { props.onDraftChange?.(undefined); setUnread(true); };
            return (
                <div data-testid="create-dao-flow" data-mount={mount}>
                    <button onClick={finish}>finish the flow</button>
                    <button onClick={finishUnread}>finish, id unknown</button>
                    {unread && <p>The DAO was created</p>}
                </div>
            );
        },
    };
});

import DaoNewPage from "./page";
import { loadDaoDraft, saveDaoDraft } from "@/lib/dao-draft";

const wrapper = ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>;
const renderPage = () => {
    const view = render(<DaoNewPage />, { wrapper });
    h.rerender.current = () => view.rerender(<DaoNewPage />);
    return view;
};
const lastFlow = () => h.flowProps[h.flowProps.length - 1];
const flowMount = () => screen.getByTestId("create-dao-flow").getAttribute("data-mount");
const chooseVoters = (name: RegExp) => userEvent.click(screen.getByRole("radio", { name }));

beforeEach(() => {
    window.localStorage.clear();
    h.query.current = new URLSearchParams();
    h.daoParams.current = { status: "ready", params: { max_sr_per_dao: "5", min_electorate_lock_days: 5 } };
    h.wallet.address = "bze1me";
    h.admins.current = {};
    h.flowProps.length = 0;
    h.mounts.current = 0;
    h.push.mockReset();
    h.rewardsError.current = false;
    h.refreshRewards.mockReset();
    h.retryParams.mockReset();
    h.panel.current = undefined;
    h.rewards.current = [sr(1, HONEY, 7, "5000000"), sr(2, MOON, 5, "0"), sr(3, DUST, 2, "100")];
    h.drs.current = { [HONEY]: { staking_denom: HONEY, lock: 7, staked_amount: "1000000", min_stake: "0" } };
});

describe("/dao/new without ?denom=", () => {
    it("asks who votes first, with no token step and no flow", () => {
        renderPage();
        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Create a DAO");
        expect(screen.getByText("A member list or the stakers of a token, with its own rules.")).toBeInTheDocument();
        const group = screen.getByRole("radiogroup", { name: "Who votes" });
        expect(within(group).getAllByRole("radio").map(r => r.textContent)).toEqual([
            expect.stringContaining("Stakers"),
            expect.stringContaining("A member list"),
        ]);
        expect(within(group).getAllByRole("radio").every(r => r.getAttribute("aria-checked") === "false")).toBe(true);
        expect(screen.queryByTestId("staked-token-picker")).not.toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
    });

    it("Token stakers asks for the token, with the three row states, and mounts no flow", async () => {
        renderPage();
        await chooseVoters(/Stakers/);
        expect(screen.getByText("A DAO voted by the people who stake a token.")).toBeInTheDocument();
        const rows = screen.getAllByTestId("picker-row");
        const byName = (t: string) => rows.find(r => r.getAttribute("aria-label")?.endsWith(t))!;
        expect(within(byName("HONEY")).getByTestId("picker-state")).toHaveTextContent("6 HONEY staked");
        expect(byName("HONEY")).toBeEnabled();
        expect(within(byName("MOON")).getByTestId("picker-state")).toHaveTextContent("Nobody stakes it yet");
        expect(byName("MOON")).toBeEnabled();
        expect(within(byName("DUST")).getByTestId("picker-state")).toHaveTextContent("No reward with a 5+ day lock");
        expect(byName("DUST")).toBeDisabled();
        expect(rows.find(r => r.getAttribute("aria-label")?.endsWith("BZE"))).toBeUndefined();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
    });

    it("mounts the flow with the picked token's preset, and remounts it for another token", async () => {
        renderPage();
        await chooseVoters(/Stakers/);
        await userEvent.click(screen.getByRole("radio", { name: /HONEY/ }));
        expect(screen.getByTestId("create-dao-flow")).toBeInTheDocument();
        expect(lastFlow().preset).toEqual({ type: "DAO_TYPE_STAKE", electorate: { sr_ids: ["1"], dr_denom: HONEY } });
        expect(lastFlow().locked).toEqual({ type: true, stakingDenom: HONEY });

        await userEvent.click(screen.getByRole("button", { name: "Edit Token" }));
        await userEvent.click(screen.getByRole("radio", { name: /MOON/ }));
        await waitFor(() => expect(lastFlow().locked).toEqual({ type: true, stakingDenom: MOON }));
        expect(lastFlow().preset).toEqual({ type: "DAO_TYPE_STAKE", electorate: { sr_ids: ["2"], dr_denom: "" } });
        expect(screen.getAllByTestId("create-dao-flow")).toHaveLength(1);
    });

    it("A member list mounts the flow with the member-list preset and the type locked, and no token picker", async () => {
        renderPage();
        await chooseVoters(/A member list/);
        expect(screen.getByText("A DAO voted by a fixed list of members, one vote each.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Edit Type" })).toBeInTheDocument();
        expect(screen.getByText("A member list")).toBeInTheDocument();
        expect(screen.queryByTestId("staked-token-picker")).not.toBeInTheDocument();
        expect(screen.getByTestId("create-dao-flow")).toBeInTheDocument();
        expect(lastFlow().preset).toEqual({ type: "DAO_TYPE_STATIC_LIST" });
        expect(lastFlow().locked).toEqual({ type: true });
        expect(lastFlow().stepsBefore).toBe(1);
        expect(lastFlow().stepNames).toBeUndefined();
    });

    it("a staker flow started from the Voters question counts both questions before it", async () => {
        renderPage();
        await chooseVoters(/Stakers/);
        await userEvent.click(screen.getByRole("radio", { name: /HONEY/ }));
        expect(lastFlow().stepsBefore).toBe(2);
    });

    it("numbers its questions out of every step, the shared flow's included", async () => {
        renderPage();
        // no total until the type is chosen: the stakers path has one step more than a member list
        expect(screen.getByText(/^Step 1 ·/)).toBeInTheDocument();
        expect(screen.queryByText(/Step 1 of/)).not.toBeInTheDocument();
        await chooseVoters(/Stakers/);
        expect(screen.getByText(/Step 2 of 7/)).toBeInTheDocument();
    });

    it("switching who votes remounts the flow", async () => {
        renderPage();
        await chooseVoters(/Stakers/);
        await userEvent.click(screen.getByRole("radio", { name: /HONEY/ }));
        const stakeMount = flowMount();
        expect(lastFlow().preset).toMatchObject({ type: "DAO_TYPE_STAKE" });

        await userEvent.click(screen.getByRole("button", { name: "Edit Type" }));
        expect(screen.getByTestId("dao-new-flow")).not.toBeVisible();
        await chooseVoters(/A member list/);
        expect(lastFlow().preset).toEqual({ type: "DAO_TYPE_STATIC_LIST" });
        const membersMount = flowMount();
        expect(membersMount).not.toBe(stakeMount);
        expect(screen.queryByTestId("staked-token-picker")).not.toBeInTheDocument();
        expect(screen.queryByText("HONEY stakers")).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Edit Type" }));
        await chooseVoters(/Stakers/);
        expect(lastFlow().preset).toMatchObject({ type: "DAO_TYPE_STAKE" });
        expect(flowMount()).not.toBe(membersMount);
    });

    it.each([
        ["A member list", /A member list/, false],
        ["Stakers", /Stakers/, true],
    ])("Edit Voters and %s again keeps the same flow, hidden only while the step is open", async (_label, name, pickToken) => {
        renderPage();
        await chooseVoters(name);
        if (pickToken) await userEvent.click(screen.getByRole("radio", { name: /HONEY/ }));
        const before = flowMount();
        const mountsBefore = h.mounts.current;

        await userEvent.click(screen.getByRole("button", { name: "Edit Type" }));
        expect(screen.getByTestId("dao-new-flow")).not.toBeVisible();
        await chooseVoters(name);

        expect(screen.getByTestId("dao-new-flow")).toBeVisible();
        expect(flowMount()).toBe(before);
        expect(h.mounts.current).toBe(mountsBefore);
    });

    it("a member-list DAO gets the generic Done: Open the DAO, no hand-over, even after picking a token first", async () => {
        h.admins.current = { [HONEY]: "bze1me" };
        renderPage();
        await chooseVoters(/Stakers/);
        await userEvent.click(screen.getByRole("radio", { name: /HONEY/ }));
        await userEvent.click(screen.getByRole("button", { name: "Edit Type" }));
        await chooseVoters(/A member list/);
        await userEvent.click(screen.getByRole("button", { name: "finish the flow" }));
        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Your DAO is live.");
        expect(screen.getByRole("link", { name: "Open the DAO" })).toHaveAttribute("href", "https://dao.example/dao/9");
        expect(screen.queryByRole("button", { name: /Hand .* to this DAO/ })).not.toBeInTheDocument();
        expect(screen.queryByText(/HONEY/)).not.toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
    });
});

describe("/dao/new?type=", () => {
    it("?type=members opens on the member-list flow", () => {
        h.query.current = new URLSearchParams({ type: "members" });
        renderPage();
        expect(screen.getByRole("button", { name: "Edit Type" })).toBeInTheDocument();
        expect(lastFlow().preset).toEqual({ type: "DAO_TYPE_STATIC_LIST" });
        expect(screen.queryByTestId("staked-token-picker")).not.toBeInTheDocument();
    });

    it("?type=stakers opens on the token step", () => {
        h.query.current = new URLSearchParams({ type: "stakers" });
        renderPage();
        expect(screen.getByText("Stakers")).toBeInTheDocument();
        expect(screen.getByTestId("staked-token-picker")).toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
    });

    it("an unknown ?type= asks who votes", () => {
        h.query.current = new URLSearchParams({ type: "council" });
        renderPage();
        expect(screen.getByRole("radiogroup", { name: "Who votes" })).toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
    });

    it("?denom= wins over ?type=members: the stake path, with no Voters step", () => {
        h.query.current = new URLSearchParams({ denom: HONEY, type: "members" });
        renderPage();
        expect(screen.queryByRole("radiogroup", { name: "Who votes" })).not.toBeInTheDocument();
        expect(lastFlow().preset).toEqual({ type: "DAO_TYPE_STAKE", electorate: { sr_ids: ["1"], dr_denom: HONEY } });
    });
});

describe("/dao/new?denom=", () => {
    beforeEach(() => { h.query.current = new URLSearchParams({ denom: HONEY }); });

    it("shows the Token step as done and hands the flow exactly the computed preset", () => {
        renderPage();
        expect(screen.queryByRole("radiogroup", { name: "Who votes" })).not.toBeInTheDocument();
        expect(screen.getByText("A DAO voted by the people who stake a token.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Edit/ })).toBeInTheDocument();
        expect(screen.getByText("HONEY stakers")).toBeInTheDocument();
        expect(screen.getByTestId("create-dao-flow")).toBeInTheDocument();
        expect(lastFlow().preset).toEqual({ type: "DAO_TYPE_STAKE", electorate: { sr_ids: ["1"], dr_denom: HONEY } });
        expect(lastFlow().locked).toEqual({ type: true, stakingDenom: HONEY });
    });

    it("numbers the flow after the Token step, gives it the DAO name search and the phone fold", () => {
        renderPage();
        expect(lastFlow().stepsBefore).toBe(1);
        expect(lastFlow().stepNames).toBeUndefined();
        expect(lastFlow().foldDone).toBe(true);
        expect(lastFlow().daoSearch).toEqual(expect.objectContaining({ search: expect.any(Function), byAddress: expect.any(Function) }));
    });

    it("the Token done row reads 'HONEY stakers' with a letter disc (no logo), and the old 'Voted by the stakers of' line is gone", () => {
        renderPage();
        const row = within(screen.getByTestId("token-summary"));
        expect(row.getByText("HONEY stakers")).toBeInTheDocument();
        expect(row.getByTestId("token-letter-disc")).toHaveTextContent("H");
        expect(screen.queryByText(/Voted by the stakers of/)).not.toBeInTheDocument();
    });

    it("shows the 'Your DAO' panel once the flow reports its answers, with the Token first", () => {
        h.panel.current = { rows: [{ label: "Name", value: "Hive Council" }] };
        renderPage();
        const panel = within(screen.getByTestId("your-dao-panel"));
        expect(panel.getAllByTestId("your-dao-row").map(r => r.textContent)).toEqual(["TokenHONEY stakers", "NameHive Council"]);
    });

    it("after creation: Open the DAO, and the hand-over only for the token's admin", async () => {
        h.admins.current = { [HONEY]: "bze1me" };
        renderPage();
        await userEvent.click(screen.getByRole("button", { name: "finish the flow" }));
        expect(screen.getByRole("link", { name: "Open the DAO" })).toHaveAttribute("href", "https://dao.example/dao/9");
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Hand HONEY to this DAO" }));
        expect(screen.getByTestId("transfer-dialog")).toHaveTextContent("bze1newdao");
    });

    it("offers no hand-over to someone who is not the admin", async () => {
        h.admins.current = { [HONEY]: "bze1someoneelse" };
        renderPage();
        await userEvent.click(screen.getByRole("button", { name: "finish the flow" }));
        expect(screen.getByRole("link", { name: "Open the DAO" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /Hand HONEY/ })).not.toBeInTheDocument();
    });

    it("an unknown denom is not found, and so is a token that is not a factory token", () => {
        h.query.current = new URLSearchParams({ denom: "factory/bze1x/unope" });
        const a = renderPage();
        expect(screen.getByText("We couldn't find this token.")).toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
        a.unmount();
        h.query.current = new URLSearchParams({ denom: "ubze" });
        renderPage();
        expect(screen.getByText("We couldn't find this token.")).toBeInTheDocument();
    });

    it("a token with no eligible reward gets the two wizards instead of the flow", () => {
        h.query.current = new URLSearchParams({ denom: DUST });
        renderPage();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
        const note = screen.getByTestId("dao-new-no-source");
        expect(within(note).getByRole("link", { name: "Make DUST stakable" })).toBeInTheDocument();
        expect(within(note).getByRole("link", { name: /Create a simple reward with at least 5 days/ }).getAttribute("href")).toMatch(/\/reward\/new\?staking=[^&]+&lock=5/);
    });

    it("the simple reward link prefills the chain's minimum lock, not a fixed 5", () => {
        h.daoParams.current = { status: "ready", params: { max_sr_per_dao: "5", min_electorate_lock_days: 9 } };
        h.query.current = new URLSearchParams({ denom: DUST });
        renderPage();
        const note = screen.getByTestId("dao-new-no-source");
        expect(within(note).getByRole("link", { name: /Create a simple reward with at least 9 days/ }).getAttribute("href")).toMatch(/&lock=9/);
    });
});

describe("/dao/new follows the link", () => {
    it("Pick a token on an unknown denom shows the picker, with no stale token", async () => {
        h.query.current = new URLSearchParams({ denom: "factory/bze1x/unope" });
        renderPage();
        await userEvent.click(screen.getByRole("button", { name: "Pick a token" }));
        expect(h.push).toHaveBeenLastCalledWith("/dao/new?type=stakers");
        expect(screen.getByTestId("staked-token-picker")).toBeInTheDocument();
        expect(screen.queryByText("We couldn't find this token.")).not.toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
    });

    it("Pick a token keeps the way back", async () => {
        h.query.current = new URLSearchParams({ denom: "factory/bze1x/unope", return: "/tokens", returnLabel: "Tokens" });
        renderPage();
        await userEvent.click(screen.getByRole("button", { name: "Pick a token" }));
        expect(h.push).toHaveBeenLastCalledWith("/dao/new?type=stakers&return=%2Ftokens&returnLabel=Tokens");
        expect(screen.getByTestId("staked-token-picker")).toBeInTheDocument();
    });

    it("another ?denom= switches the token, and no ?denom= goes back to the choice of voters", () => {
        h.query.current = new URLSearchParams({ denom: HONEY });
        const view = renderPage();
        expect(lastFlow().locked).toEqual({ type: true, stakingDenom: HONEY });
        h.query.current = new URLSearchParams({ denom: MOON });
        view.rerender(<DaoNewPage />);
        expect(lastFlow().locked).toEqual({ type: true, stakingDenom: MOON });
        h.query.current = new URLSearchParams();
        view.rerender(<DaoNewPage />);
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
        expect(screen.getByRole("radiogroup", { name: "Who votes" })).toBeInTheDocument();
    });
});

describe("/dao/new when a query fails", () => {
    it("a failed rewards load blocks the flow and Retry asks again", async () => {
        h.query.current = new URLSearchParams({ denom: HONEY });
        h.rewardsError.current = true;
        renderPage();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: /Retry/ }));
        expect(h.refreshRewards).toHaveBeenCalled();
    });

    it("a failed DAO params check shows an error with Retry, on the member-list path too", async () => {
        h.daoParams.current = { status: "error" };
        h.query.current = new URLSearchParams({ type: "members" });
        renderPage();
        expect(screen.getByText("Couldn't check whether this network supports DAOs")).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: /Retry/ }));
        expect(h.retryParams).toHaveBeenCalled();
    });
});

describe("/dao/new on a v8.2.x node", () => {
    it("shows the not available state, never the form", () => {
        h.daoParams.current = { status: "unsupported" };
        renderPage();
        expect(screen.getByText("DAOs are not available on this network yet")).toBeInTheDocument();
        expect(screen.queryByTestId("staked-token-picker")).not.toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
    });

    it("shows the loading state for a member-list link while the params load", () => {
        h.daoParams.current = { status: "loading" };
        h.query.current = new URLSearchParams({ type: "members" });
        renderPage();
        expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
    });

    it("shows the not available state for a member-list link too", () => {
        h.daoParams.current = { status: "unsupported" };
        h.query.current = new URLSearchParams({ type: "members" });
        renderPage();
        expect(screen.getByText("DAOs are not available on this network yet")).toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
    });
});

describe("/dao/new draft", () => {
    const draft = (over: Record<string, unknown> = {}) => ({
        type: "DAO_TYPE_STATIC_LIST", typeChosen: true, name: "Hive Council", description: "", membersText: "bze1me",
        electorate: { sr_ids: [], dr_denom: "" }, adminChoice: "voters", adminAddress: "", presetId: "simple-majority", rules: {}, ...over,
    });
    const report = (d: unknown) => act(() => (lastFlow().onDraftChange as (d: unknown) => void)(d));

    it("keeps no draft until the flow reports a change, then saves it and says so", async () => {
        renderPage();
        await chooseVoters(/A member list/);
        expect(screen.queryByText("Draft saved in this browser")).not.toBeInTheDocument();
        report(draft({ name: "" }));
        expect(screen.queryByText("Draft saved in this browser")).not.toBeInTheDocument();
        expect(window.localStorage.length).toBe(0);

        report(draft());
        expect(screen.getByText("Draft saved in this browser")).toBeInTheDocument();
        expect(window.localStorage.length).toBe(1);
    });

    it("forgets the draft once the DAO is created", async () => {
        renderPage();
        await chooseVoters(/A member list/);
        report(draft({ name: "" }));
        report(draft());
        expect(window.localStorage.length).toBe(1);
        report(undefined);
        expect(screen.queryByText("Draft saved in this browser")).not.toBeInTheDocument();
        expect(window.localStorage.length).toBe(0);
    });

    it("a draft saved by an earlier visit comes back as the flow's draft, with its type as the answer", async () => {
        renderPage();
        await chooseVoters(/A member list/);
        report(draft({ name: "" }));
        report(draft());
        cleanup();

        renderPage();
        expect(screen.getByText("Draft saved in this browser")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Edit Type" })).toBeInTheDocument();
        expect(lastFlow().draft).toMatchObject({ name: "Hive Council", type: "DAO_TYPE_STATIC_LIST" });
    });

    it("ignores a draft with no type, or one that is no object", () => {
        const noType: Record<string, unknown> = draft();
        delete noType.type;
        saveDaoDraft(noType as never);
        renderPage();
        expect(screen.getByRole("radiogroup", { name: "Who votes" })).toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
        expect(screen.queryByText("Draft saved in this browser")).not.toBeInTheDocument();
        cleanup();

        saveDaoDraft("nonsense" as never);
        renderPage();
        expect(screen.getByRole("radiogroup", { name: "Who votes" })).toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
    });

    it("restores a draft with no admin choice, leaving that field out for the flow's default", () => {
        const noAdmin: Record<string, unknown> = draft();
        delete noAdmin.adminChoice;
        saveDaoDraft(noAdmin as never);
        renderPage();
        expect(screen.getByTestId("create-dao-flow")).toBeInTheDocument();
        expect(lastFlow().draft).toMatchObject({ name: "Hive Council", type: "DAO_TYPE_STATIC_LIST" });
        expect(lastFlow().draft).not.toHaveProperty("adminChoice");
    });

    it("a draft saved before a type was picked asks who votes again", () => {
        saveDaoDraft(draft({ typeChosen: false }) as never);
        renderPage();
        expect(screen.getByRole("radiogroup", { name: "Who votes" })).toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
    });

    it("finishing a member-list draft restored on plain /dao/new shows the member-list Done, and a reload starts empty", async () => {
        saveDaoDraft(draft() as never);
        renderPage();
        expect(screen.getByTestId("create-dao-flow")).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "finish the flow" }));
        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Your DAO is live.");
        expect(screen.getByText(/Its voters are the members you listed/)).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Open the DAO" })).toHaveAttribute("href", "https://dao.example/dao/9");
        expect(screen.queryByRole("radiogroup", { name: "Who votes" })).not.toBeInTheDocument();
        expect(loadDaoDraft()).toBeUndefined();
        cleanup();

        renderPage();
        expect(screen.getByRole("radiogroup", { name: "Who votes" })).toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
        expect(screen.queryByText("Draft saved in this browser")).not.toBeInTheDocument();
    });

    it("finishing a stakers draft restored on plain /dao/new shows the token's Done, and a reload starts empty", async () => {
        saveDaoDraft(draft({ type: "DAO_TYPE_STAKE", membersText: "" }) as never);
        renderPage();
        expect(screen.getByText("A DAO voted by the people who stake a token.")).toBeInTheDocument();
        await userEvent.click(screen.getByRole("radio", { name: /HONEY/ }));
        expect(lastFlow().draft).toMatchObject({ type: "DAO_TYPE_STAKE", name: "Hive Council" });
        await userEvent.click(screen.getByRole("button", { name: "finish the flow" }));
        expect(screen.getByRole("link", { name: "Open the DAO" })).toHaveAttribute("href", "https://dao.example/dao/9");
        expect(screen.getByText(/Its voters are the people who stake HONEY/)).toBeInTheDocument();
        expect(screen.queryByRole("radiogroup", { name: "Who votes" })).not.toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
        expect(loadDaoDraft()).toBeUndefined();
        cleanup();

        renderPage();
        expect(screen.getByRole("radiogroup", { name: "Who votes" })).toBeInTheDocument();
        expect(screen.queryByTestId("staked-token-picker")).not.toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
    });

    it("a DAO created from a restored draft whose id could not be read keeps the flow's 'DAO was created' notice", async () => {
        saveDaoDraft(draft() as never);
        renderPage();
        await userEvent.click(screen.getByRole("button", { name: "finish, id unknown" }));
        expect(screen.getByText("The DAO was created")).toBeInTheDocument();
        expect(screen.getByTestId("create-dao-flow")).toBeInTheDocument();
        expect(screen.queryByText("Draft saved in this browser")).not.toBeInTheDocument();
        expect(loadDaoDraft()).toBeUndefined();
    });

    it("a ?type= link still wins over a restored draft, and the draft's kind comes back on plain /dao/new", () => {
        saveDaoDraft(draft() as never);
        h.query.current = new URLSearchParams({ type: "stakers" });
        const view = renderPage();
        expect(screen.getByTestId("staked-token-picker")).toBeInTheDocument();
        expect(screen.queryByTestId("create-dao-flow")).not.toBeInTheDocument();
        h.query.current = new URLSearchParams();
        view.rerender(<DaoNewPage />);
        expect(lastFlow().preset).toEqual({ type: "DAO_TYPE_STATIC_LIST" });
    });

    it("a Type click still overrides a restored draft", async () => {
        saveDaoDraft(draft() as never);
        renderPage();
        await userEvent.click(screen.getByRole("button", { name: "Edit Type" }));
        await chooseVoters(/Stakers/);
        expect(screen.getByTestId("staked-token-picker")).toBeInTheDocument();
    });

    it("Edit Type then picking again remounts the flow from the latest saved draft", async () => {
        renderPage();
        await chooseVoters(/A member list/);
        report(draft({ name: "" }));
        report(draft({ name: "First" }));
        report(draft({ name: "Latest" }));
        await userEvent.click(screen.getByRole("button", { name: "Edit Type" }));
        await chooseVoters(/Stakers/);
        await userEvent.click(screen.getByRole("button", { name: "Edit Type" }));
        await chooseVoters(/A member list/);
        expect(lastFlow().draft).toMatchObject({ name: "Latest" });
    });
});
