import {beforeEach, describe, expect, it, vi} from "vitest";
import BigNumber from "bignumber.js";
import {fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";

const nav = vi.hoisted(() => ({search: "tab=treasury", push: vi.fn(), replace: vi.fn()}));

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

import {getExplorerBlockURL, getExplorerTxURL} from "@bze/bze-ui-kit";
import type {ScanActivity, ScanActivityList, TreasuryScan} from "@/lib/treasury-activity";
import {TreasuryTab} from "./treasury-tab";

const DAO = "bze1qpnpkg3fxqmnu32v2ddxz6r0we7cfzuju9qjws";

const row = (height: number, over: Partial<ScanActivity> = {}): ScanActivity => ({
    time: "2026-11-10T09:00:00Z", height, tx_index: 0, tx_hash: `TX${height}`, kind: "transfer", category: "received", is_signer: false, success: true,
    counterparty: {address: "bze1hive", label: null, moniker: null}, deltas: [{denom: "ubze", amount: "3000000"}], msg_types: [], ...over,
});

function renderTab(activity: TreasuryScan["activity"], search = "tab=treasury") {
    nav.search = search;
    const scan: TreasuryScan = {activity: vi.fn(activity)};
    render(
        <ChakraProvider value={defaultSystem}>
            <TreasuryTab scan={scan} daoId="2" daoAddress={DAO} denoms={["ubze", "uhoney"]} nameOf={(a) => (a === "bze1hive" ? "Hive Council" : undefined)} />
        </ChakraProvider>,
    );
    return scan;
}

beforeEach(() => {
    nav.push.mockReset();
    nav.replace.mockReset();
});

describe("the Treasury tab", () => {
    it("lists the money in and out of the DAO's account with the total, each row linked to its transaction (or block)", async () => {
        const scan = renderTab(async () => ({
            items: [row(9), row(8, {category: "sent", deltas: [{denom: "ubze", amount: "-1500000"}], tx_hash: null, tx_index: -1})],
            next_cursor: null,
            total: 2,
        }));
        const [received, sent] = await screen.findAllByTestId("treasury-item");
        expect(scan.activity).toHaveBeenCalledWith(DAO, {page: 1}, 20, {category: null, denom: null, incoming: false});
        expect(within(received).getByTestId("treasury-title")).toHaveTextContent("Received from Hive Council");
        expect(within(received).getByTestId("treasury-amounts")).toHaveTextContent("+3 BZE");
        expect(within(within(received).getByTestId("treasury-link")).getByRole("link")).toHaveAttribute("href", getExplorerTxURL("TX9"));
        expect(within(sent).getByTestId("treasury-title")).toHaveTextContent("Sent to Hive Council");
        expect(within(sent).getByTestId("treasury-amounts")).toHaveTextContent("−1.5 BZE");
        expect(within(within(sent).getByTestId("treasury-link")).getByRole("link")).toHaveAttribute("href", getExplorerBlockURL(8));
        expect(screen.getByTestId("pagination")).toHaveTextContent("1–2 of 2 transactions");
    });

    it("reads the URL's filters and page, and a filter change replaces the URL back to page 1", async () => {
        const scan = renderTab(async () => ({items: [row(9)], next_cursor: null, total: 45}), "tab=treasury&category=received&denom=ubze&page=2");
        await screen.findAllByTestId("treasury-item");
        expect(scan.activity).toHaveBeenCalledWith(DAO, {page: 2}, 20, {category: "received", denom: "ubze", incoming: false});
        expect(screen.getByTestId("treasury-category")).toHaveValue("received");
        expect(screen.getByTestId("treasury-denom")).toHaveValue("ubze");
        fireEvent.click(screen.getByTestId("treasury-incoming"));
        expect(nav.replace).toHaveBeenLastCalledWith("/dao/2?tab=treasury&category=received&denom=ubze&incoming=1", {scroll: false});
        fireEvent.change(screen.getByTestId("treasury-category"), {target: {value: ""}});
        expect(nav.replace).toHaveBeenLastCalledWith("/dao/2?tab=treasury&denom=ubze", {scroll: false});
        fireEvent.click(within(screen.getByTestId("pager-desktop")).getByRole("button", {name: "Page 3", hidden: true}));
        expect(nav.push).toHaveBeenCalledWith("/dao/2?tab=treasury&category=received&denom=ubze&page=3", {scroll: false});
    });

    it("incoming=1 in the URL asks Scan for the money in only", async () => {
        const scan = renderTab(async () => ({items: [row(9)], next_cursor: null, total: 1}), "tab=treasury&incoming=1");
        await screen.findAllByTestId("treasury-item");
        expect(scan.activity).toHaveBeenCalledWith(DAO, {page: 1}, 20, {category: null, denom: null, incoming: true});
        expect(screen.getByTestId("treasury-incoming")).toBeChecked();
    });

    it("the token filter offers the treasury's tokens by ticker", async () => {
        renderTab(async () => ({items: [], next_cursor: null, total: 0}));
        const options = within(screen.getByTestId("treasury-denom")).getAllByRole("option").map((o) => o.textContent);
        expect(options).toEqual(["All tokens", "BZE", "uhoney"]);
    });

    it("without a total (an older Scan): Prev / Next over the cursor", async () => {
        renderTab(async (_a, at): Promise<ScanActivityList> => ("cursor" in at && at.cursor ? {items: [row(1)], next_cursor: null} : {items: [row(5)], next_cursor: "c1"}));
        await screen.findAllByTestId("treasury-item");
        expect(screen.getByTestId("prev-next")).toHaveTextContent("Page 1");
        fireEvent.click(within(screen.getByTestId("pager-desktop")).getByRole("button", {name: "Next page", hidden: true}));
        await waitFor(() => expect(screen.getByTestId("prev-next")).toHaveTextContent("Page 2"));
    });

    it("empty: says so, differently when filters are on", async () => {
        renderTab(async () => ({items: [], next_cursor: null, total: 0}));
        expect(await screen.findByTestId("treasury-empty")).toHaveTextContent("No money has moved in or out of this DAO's treasury yet.");
    });

    it("empty under a filter: nothing matches", async () => {
        renderTab(async () => ({items: [], next_cursor: null, total: 0}), "tab=treasury&incoming=1");
        expect(await screen.findByTestId("treasury-empty")).toHaveTextContent("Nothing matches these filters.");
    });

    it("a failed transaction says so; a Scan failure offers a retry that asks again", async () => {
        let fail = true;
        renderTab(async () => {
            if (fail) throw new Error("down");
            return {items: [row(3, {success: false, deltas: []})], next_cursor: null, total: 1};
        });
        expect(await screen.findByTestId("scan-retry")).toHaveTextContent("The treasury's activity");
        fail = false;
        fireEvent.click(screen.getByText("Retry"));
        const [item] = await screen.findAllByTestId("treasury-item");
        expect(within(item).getByTestId("treasury-failed")).toBeInTheDocument();
        expect(within(item).getByTestId("treasury-amounts")).toHaveTextContent("No balance change");
    });
});
