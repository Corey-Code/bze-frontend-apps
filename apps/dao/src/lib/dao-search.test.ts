import {describe, expect, it, vi} from "vitest";
import type {Dao} from "@bze/bze-ui-kit";
import {pageDao} from "@/test/dao-page-fixtures";
import {OTHER} from "@/test/composer-fixtures";
import type {DaoScanClient, FilterSupport} from "./dao-scan";
import type {ScanDao} from "./dao-types";
import {createDaoSearch, governedText, looksLikeAddress, nomineeDaoLine} from "./dao-search";

const hive: ScanDao = {id: 3, name: "Hive Council", type: "static_list", address: OTHER, admin: OTHER, self_governed: true, created_time: null, proposals_open: 0};
const scan = (support: FilterSupport = "yes", items: ScanDao[] = [hive]): DaoScanClient => ({
    filtersSupported: vi.fn(async () => support),
    listDaos: vi.fn(async () => ({items, next_cursor: null, supported: true, total: null})),
});
const noChain = {getDaoByAddress: vi.fn(async (): Promise<Dao | null> => null)};

describe("the DAO name search", () => {
    it("asks Scan's /daos for the name and lists name, how it is governed and the address", async () => {
        const s = scan();
        expect(await createDaoSearch(s, noChain).search(" hive ")).toEqual({state: "ok", items: [{id: "3", name: "Hive Council", address: OTHER, governed: "Governed by a member list"}]});
        expect(s.listDaos).toHaveBeenCalledWith({q: "hive", limit: 8});
    });

    it("waits for two characters", async () => {
        const s = scan();
        expect(await createDaoSearch(s, noChain).search("h")).toEqual({state: "ok", items: []});
        expect(s.listDaos).not.toHaveBeenCalled();
    });

    it("is unavailable (paste only) on a Scan without the name search, and when Scan does not answer", async () => {
        const old = scan("no");
        expect(await createDaoSearch(old, noChain).search("hive")).toEqual({state: "unavailable"});
        expect(old.listDaos).not.toHaveBeenCalled();
        expect(await createDaoSearch(scan("unknown"), noChain).search("hive")).toEqual({state: "unavailable"});
        const down = {...scan(), listDaos: vi.fn(async () => { throw new Error("HTTP 502"); })} as DaoScanClient;
        expect(await createDaoSearch(down, noChain).search("hive")).toEqual({state: "unavailable"});
    });
});

describe("the DAO behind an address", () => {
    it("is read from the chain; an account, a bad address or a failed read is none", async () => {
        const dao = pageDao({id: "3", address: OTHER, name: "Hive Council", type: "DAO_TYPE_STAKE"});
        const chain = {getDaoByAddress: vi.fn(async (a: string) => (a === OTHER ? dao : null))};
        const search = createDaoSearch(scan(), chain);
        expect(await search.byAddress(OTHER)).toEqual({id: "3", name: "Hive Council", address: OTHER, governed: "Governed by stakers"});
        expect(await search.byAddress("bze1nope")).toBeNull();
        expect(await createDaoSearch(scan(), {getDaoByAddress: async () => { throw new Error("down"); }}).byAddress(OTHER)).toBeNull();
    });
});

describe("the words", () => {
    it("say how a DAO is governed, and what picking one means", () => {
        expect(governedText("stake")).toBe("Governed by stakers");
        expect(governedText("DAO_TYPE_STATIC_LIST")).toBe("Governed by a member list");
        expect(nomineeDaoLine("Hive Council")).toBe("Hive Council is a DAO: its voters will need to pass a proposal to accept.");
        expect(looksLikeAddress(" bze1abc")).toBe(true);
        expect(looksLikeAddress("cosmos1nope")).toBe(true);
        expect(looksLikeAddress("hive")).toBe(false);
        expect(looksLikeAddress("Hive Council")).toBe(false);
    });
});
