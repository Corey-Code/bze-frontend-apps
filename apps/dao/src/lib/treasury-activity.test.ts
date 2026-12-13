import {describe, expect, it, vi} from "vitest";
import {ScanUnavailableError, type ScanGetter} from "./dao-scan";
import {
    createTreasuryScan, describeActivity, loadTreasuryPage, NO_FILTERS, parseTreasuryQuery, treasuryHref,
    type ScanActivity, type TreasuryScan,
} from "./treasury-activity";

const DAO = "bze1qpnpkg3fxqmnu32v2ddxz6r0we7cfzuju9qjws";
const getter = (status: number, body: unknown): ReturnType<typeof vi.fn<ScanGetter>> => vi.fn<ScanGetter>(async () => ({status, body}));

const activity = (over: Partial<ScanActivity> = {}): ScanActivity => ({
    time: "2026-11-10T09:00:00Z", height: 50, tx_index: 0, tx_hash: "AB", kind: "transfer", category: "received", is_signer: false, success: true,
    counterparty: {address: "bze1payer0000000000000000000000000000xyz", label: null, moniker: null},
    deltas: [{denom: "ubze", amount: "3000000"}], msg_types: ["/cosmos.bank.v1beta1.MsgSend"], ...over,
});

describe("createTreasuryScan", () => {
    it("asks for the account's activity with the filters and a numbered page; the total comes back", async () => {
        const get = getter(200, {items: [activity()], next_cursor: null, total: 41});
        const page = await createTreasuryScan(get).activity(DAO, {page: 2}, 20, {category: "sent", denom: "ubze", incoming: true});
        expect(get).toHaveBeenCalledWith(`accounts/${DAO}/activity`, [["category", "sent"], ["denom", "ubze"], ["incoming", "true"], ["page", "2"], ["limit", "20"]]);
        expect(page).toEqual({items: [activity()], next_cursor: null, total: 41});
    });

    it("by cursor without filters: only the cursor and the limit; no total", async () => {
        const get = getter(200, {items: [], next_cursor: "c2"});
        expect(await createTreasuryScan(get).activity(DAO, {cursor: "c1"}, 20, NO_FILTERS)).toEqual({items: [], next_cursor: "c2", total: null});
        expect(get).toHaveBeenCalledWith(`accounts/${DAO}/activity`, [["cursor", "c1"], ["limit", "20"]]);
    });

    it("an error answer, an odd body or no answer is Scan unavailable", async () => {
        await expect(createTreasuryScan(getter(400, {error: "x"})).activity(DAO, {page: 1}, 20, NO_FILTERS)).rejects.toBeInstanceOf(ScanUnavailableError);
        await expect(createTreasuryScan(getter(200, {oops: 1})).activity(DAO, {page: 1}, 20, NO_FILTERS)).rejects.toBeInstanceOf(ScanUnavailableError);
        await expect(createTreasuryScan(vi.fn<ScanGetter>(async () => { throw new Error("offline"); })).activity(DAO, {page: 1}, 20, NO_FILTERS)).rejects.toBeInstanceOf(ScanUnavailableError);
    });
});

describe("loadTreasuryPage", () => {
    it("numbered with Scan's total", async () => {
        const scan: TreasuryScan = {activity: vi.fn(async () => ({items: [activity()], next_cursor: null, total: 41}))};
        const page = await loadTreasuryPage(scan, DAO, NO_FILTERS, {page: 3});
        expect(scan.activity).toHaveBeenCalledWith(DAO, {page: 3}, 20, NO_FILTERS);
        expect(page).toMatchObject({state: "ok", mode: "pages", total: 41, returned: 1, source: "scan"});
    });

    it("an older Scan without totals: by cursor from then on", async () => {
        const scan: TreasuryScan = {activity: vi.fn(async () => ({items: [activity()], next_cursor: "c2", total: null}))};
        expect(await loadTreasuryPage(scan, DAO, NO_FILTERS, {page: 1})).toMatchObject({mode: "cursor", next: "c2", total: null});
        await loadTreasuryPage(scan, DAO, NO_FILTERS, {page: 2, cursor: "c2"});
        expect(scan.activity).toHaveBeenLastCalledWith(DAO, {cursor: "c2"}, 20, NO_FILTERS);
    });
});

describe("the Treasury tab's URL", () => {
    it("reads the filters and the page; unknown values are left out", () => {
        expect(parseTreasuryQuery("tab=treasury&category=dex&denom=factory/bze1x/uhoney&incoming=1&page=3"))
            .toEqual({category: "dex", denom: "factory/bze1x/uhoney", incoming: true, page: 3});
        expect(parseTreasuryQuery("category=evil&denom=%3Cscript%3E&incoming=yes&page=-2")).toEqual({category: null, denom: null, incoming: false, page: 1});
        // Scan's denom rule: at least three characters
        expect(parseTreasuryQuery("denom=ab").denom).toBeNull();
        expect(parseTreasuryQuery("denom=abc").denom).toBe("abc");
    });

    it("writes them next to tab=treasury, empty ones and page 1 left out, and round-trips", () => {
        expect(treasuryHref("4", {...NO_FILTERS, page: 1})).toBe("/dao/4?tab=treasury");
        const query = {category: "sent" as const, denom: "ubze", incoming: true, page: 2};
        const href = treasuryHref("4", query);
        expect(href).toBe("/dao/4?tab=treasury&category=sent&denom=ubze&incoming=1&page=2");
        expect(parseTreasuryQuery(new URL(href, "https://dao.example").searchParams)).toEqual(query);
    });
});

describe("describeActivity", () => {
    const ctx = {formatCoin: (c: {denom: string; amount: string}) => `${Number(c.amount) / 1e6} ${c.denom === "ubze" ? "BZE" : c.denom}`, nameOf: (a: string) => (a === "bze1known" ? "Hive Council" : undefined)};

    it("money in and out with the counterparty in words, signed amounts, never a raw message name", () => {
        expect(describeActivity(activity(), ctx)).toEqual({title: "Received from bze1pay…0xyz", amounts: [{text: "+3 BZE", direction: "in"}], failed: false});
        const sent = describeActivity(activity({category: "sent", counterparty: {address: "bze1known", label: null, moniker: null}, deltas: [{denom: "ubze", amount: "-1500000"}]}), ctx);
        expect(sent).toMatchObject({title: "Sent to Hive Council", amounts: [{text: "−1.5 BZE", direction: "out"}]});
        const labelled = describeActivity(activity({category: "dex", counterparty: {address: "bze1m", label: {name: "DEX module", kind: "module"}, moniker: null}}), ctx);
        expect(labelled.title).toBe("DEX trade · DEX module");
        expect(JSON.stringify(describeActivity(activity({category: "weird"}), ctx))).not.toMatch(/Msg|transfer/);
    });

    it("no counterparty, no change, a failed transaction", () => {
        expect(describeActivity(activity({category: "rewards", counterparty: null, deltas: [{denom: "ubze", amount: "0"}], success: false}), ctx))
            .toEqual({title: "Rewards", amounts: [], failed: true});
    });
});
