import { describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import type { DaoParams, DaoSourceUsageReader } from "@bze/bze-ui-kit";
import { CreateDaoItem } from "./create-dao-item";

// "Create a DAO for <TICKER>" on the token page (BFE-388): three states, hidden on a v8.2.x node.
const DENOM = "factory/bze1owner/uhoney";
const asset = { denom: DENOM, ticker: "HONEY", name: "Honey", decimals: 6, logo: "" } as never;
const back = { href: `/tokens/token?denom=${DENOM}`, label: "HONEY" };
const PARAMS = { max_sr_per_dao: "5", min_electorate_lock_days: 5 } as unknown as DaoParams;
const wrapper = ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>;

const ready = { status: "ready" as const, params: PARAMS, retry: vi.fn() };
const loaded = (rewards: object[] = [], value?: object) => ({
    staking: { rewards: rewards as never[], isLoading: false, hasError: false },
    denomReward: { value: value as never, isLoading: false, hasError: false },
});
const sr = (id: number, lock: number, staked: string) => ({ reward_id: String(id), staking_denom: DENOM, lock, staked_amount: staked });

const dr = (lock: number, staked = "0") => ({ staking_denom: DENOM, lock, staked_amount: staked, min_stake: "0" });
// BZE Scan as the DAO usage reader sees it: source → the DAOs voting with it. Nobody by default.
const scan = (bySource: Record<string, { id: string; name: string }[]> = {}): DaoSourceUsageReader & { read: ReturnType<typeof vi.fn> } => ({
    read: vi.fn(async (source: string) => ({ daos: bySource[source] ?? [], openProposals: [] })),
});

const show = (over: Partial<Parameters<typeof CreateDaoItem>[0]> = {}) =>
    render(<CreateDaoItem asset={asset} back={back} params={ready} daoUsageReader={scan()} {...loaded()} {...over} />, { wrapper });

describe("Create a DAO row of the token page", () => {
    it("eligible and live: who votes, the total staked and a button to /dao/new", () => {
        show(loaded([sr(12, 7, "2500000")], { staking_denom: DENOM, lock: 7, staked_amount: "1500000", min_stake: "0" }));
        const row = screen.getByTestId("create-dao-item");
        expect(row).toHaveTextContent("Create a DAO for HONEY");
        expect(row).toHaveTextContent("Voted by the stakers of: Compounded reward, Simple reward #12 · total staked 4 HONEY");
        const href = within(row).getByRole("link", { name: "Create" }).getAttribute("href")!;
        expect(href.startsWith(`/dao/new?denom=${encodeURIComponent(DENOM)}`)).toBe(true);
        expect(href).toContain("returnLabel=HONEY");
    });

    it("eligible but nobody stakes: same button, with the admin line", () => {
        show(loaded([sr(1, 5, "0")]));
        const row = screen.getByTestId("create-dao-item");
        expect(row).toHaveTextContent("Nobody stakes HONEY yet. The DAO needs an admin until someone does.");
        expect(within(row).getByRole("link", { name: "Create" })).toBeInTheDocument();
    });

    it("none eligible, no compounded reward: points at the stakable item above instead of repeating its link", () => {
        show(loaded([sr(3, 2, "10")]));
        const row = screen.getByTestId("create-dao-item");
        expect(row).toHaveTextContent("No reward of HONEY can vote yet. Make it stakable first (above).");
        expect(within(row).queryByRole("link", { name: "Create" })).not.toBeInTheDocument();
        expect(within(row).queryByRole("link", { name: "Make HONEY stakable" })).not.toBeInTheDocument();
        expect(within(row).getByRole("link", { name: "Create a simple reward with at least 5 days of lock" }).getAttribute("href")).toMatch(/\/reward\/new\?staking=[^&]+&lock=5/);
    });

    it("none eligible with a compounded reward: the reasons and the two wizards, no button", () => {
        show(loaded([sr(3, 2, "10")], dr(2)));
        const row = screen.getByTestId("create-dao-item");
        expect(row).toHaveTextContent("Simple reward #3: lock 2 days, needs 5");
        expect(row).not.toHaveTextContent("(above)");
        expect(within(row).queryByRole("link", { name: "Create" })).not.toBeInTheDocument();
        expect(within(row).getByRole("link", { name: "Make HONEY stakable" }).getAttribute("href")).toContain("/denom-reward/new");
        expect(within(row).getByRole("link", { name: "Create a simple reward with at least 5 days of lock" }).getAttribute("href")).toMatch(/\/reward\/new\?staking=[^&]+&lock=5/);
    });

    it("asks Scan which DAOs vote with each of the token's sources", async () => {
        const reader = scan();
        show({ ...loaded([sr(12, 7, "1"), sr(3, 2, "1"), { ...sr(9, 7, "1"), staking_denom: "ulp" }], dr(7, "1")), daoUsageReader: reader });
        await waitFor(() => expect(reader.read).toHaveBeenCalledTimes(3));
        expect(reader.read.mock.calls.map(c => c[0]).sort()).toEqual([`dr/${DENOM}`, "sr/12", "sr/3"]);
    });

    it("lists the DAOs voted by its stakers, once each, linked to the DAO app, and makes Create secondary", async () => {
        const guild = { id: "7", name: "Honey Guild" };
        show({
            ...loaded([sr(12, 7, "2500000")], dr(7, "1500000")),
            daoUsageReader: scan({ [`dr/${DENOM}`]: [guild], "sr/12": [guild, { id: "9", name: "Hive" }] }),
        });
        await waitFor(() => expect(screen.getAllByTestId("create-dao-voting")).toHaveLength(2));
        const [first, second] = screen.getAllByTestId("create-dao-voting");
        expect(first).toHaveTextContent("Voted by its stakers: DAO Honey Guild");
        expect(within(first).getByRole("link", { name: "DAO Honey Guild" })).toHaveAttribute("href", "https://dao.getbze.com/dao/7");
        expect(second).toHaveTextContent("Voted by its stakers: DAO Hive");
        const row = screen.getByTestId("create-dao-item");
        expect(within(row).queryByRole("link", { name: "Create" })).not.toBeInTheDocument();
        const another = within(row).getByRole("link", { name: "Create another DAO" });
        expect(another.getAttribute("href")!.startsWith(`/dao/new?denom=${encodeURIComponent(DENOM)}`)).toBe(true);
    });

    it("keeps the primary Create when no DAO votes with its stakers", async () => {
        const reader = scan();
        show({ ...loaded([sr(12, 7, "1")]), daoUsageReader: reader });
        await waitFor(() => expect(reader.read).toHaveBeenCalled());
        expect(screen.queryByTestId("create-dao-voting")).not.toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Create" })).toBeInTheDocument();
        expect(screen.queryByRole("link", { name: "Create another DAO" })).not.toBeInTheDocument();
    });

    it("says the token is run by a DAO, and still offers another", () => {
        show({ ...loaded([sr(1, 5, "9")]), daoAdmin: { id: "7", name: "Honey Guild" } });
        expect(screen.getByTestId("create-dao-existing")).toHaveTextContent("This token is run by DAO Honey Guild");
        expect(screen.getByRole("link", { name: "Create" })).toBeInTheDocument();
    });

    it("is hidden on a node without x/dao (v8.2.0 answers 501)", () => {
        const { container } = show({ params: { status: "unsupported", retry: vi.fn() } });
        expect(container).toBeEmptyDOMElement();
    });

    it("shows nothing while the rewards load or failed (the group has its own retry)", () => {
        const a = show({ staking: { rewards: [], isLoading: true, hasError: false } });
        expect(a.container).toBeEmptyDOMElement();
        a.unmount();
        const b = show({ staking: { rewards: [], isLoading: false, hasError: true } });
        expect(b.container).toBeEmptyDOMElement();
    });

    it("is hidden while the DAO params load or when their query failed", () => {
        const a = show({ params: { status: "loading", retry: vi.fn() } });
        expect(a.container).toBeEmptyDOMElement();
        a.unmount();
        const b = show({ params: { status: "error", retry: vi.fn() } });
        expect(b.container).toBeEmptyDOMElement();
    });
});
