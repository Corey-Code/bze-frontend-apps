import {describe, expect, it, vi} from "vitest";
import type {Dao, DaoControllerResponse} from "@bze/bze-ui-kit";
import type {NominationChain} from "../admin/nomination";
import {ScanUnavailableError} from "../dao-scan";
import {CONFIG, DAO_ADDRESS, OTHER, SUB_ADDRESS, THIRD} from "@/test/composer-fixtures";
import {
    createRelationScan, loadNominations, loadRelations, NOMINATION_LIMIT, splitStaleNominations, staleNominationText,
    type RelationChain, type RelationDeps, type Relations, type RelationScan,
} from "./relations";

const dao = (over: Partial<Dao> = {}): Dao => ({
    id: "7", address: SUB_ADDRESS, admin: DAO_ADDRESS, pending_admin: "", type: "DAO_TYPE_STATIC_LIST", name: "Garden club", description: "",
    config: CONFIG, members: [OTHER], electorate: null, created_at: "0", admin_seq: "0", pending_admin_seq: "0", ...over,
});

const chain = (over: Partial<RelationChain> = {}): RelationChain => ({
    getDao: vi.fn(async () => null),
    getDaosByAdmin: vi.fn(async () => ({items: [], nextKey: null})),
    getBalances: vi.fn(async () => [{denom: "ubze", amount: "5"}]),
    getStakeOptions: vi.fn(async () => []),
    ...over,
});
const scan = (over: Partial<RelationScan> = {}): RelationScan => ({daosNominating: vi.fn(async () => []), ...over});
const deps = (c: Partial<RelationChain> = {}, s: Partial<RelationScan> = {}): RelationDeps => ({chain: chain(c), scan: scan(s)});
const me = {address: DAO_ADDRESS, type: "DAO_TYPE_STATIC_LIST" as const};

describe("the sub-DAOs", () => {
    it("lists the DAOs the DAO administers with their treasuries, leaving out the DAO itself (a self-owned DAO is listed under its own address)", async () => {
        const self = dao({id: "4", address: DAO_ADDRESS, admin: DAO_ADDRESS});
        const result = await loadRelations(deps({getDaosByAdmin: async () => ({items: [self, dao()], nextKey: null})}), me);
        expect(result.subDaos).toEqual([{dao: dao(), treasury: [{denom: "ubze", amount: "5"}], sources: []}]);
    });

    it("reads every page", async () => {
        const getDaosByAdmin = vi.fn(async (_admin: string, key: string | null) => (key === null
            ? {items: [dao({id: "7"})], nextKey: "k2"}
            : {items: [dao({id: "8", address: THIRD})], nextKey: null}));
        const result = await loadRelations(deps({getDaosByAdmin}), me);
        expect(result.subDaos?.map((s) => s.dao.id)).toEqual(["7", "8"]);
        expect(getDaosByAdmin).toHaveBeenCalledWith(DAO_ADDRESS, "k2");
    });

    it("a failed read is unreadable, not 'none'", async () => {
        const result = await loadRelations(deps({getDaosByAdmin: async () => { throw new Error("HTTP 500"); }}), me);
        expect(result.subDaos).toBeNull();
    });

    it("more pages than it reads is unreadable too: an incomplete list is never shown as the whole one", async () => {
        const result = await loadRelations(deps({getDaosByAdmin: async () => ({items: [dao()], nextKey: "more"})}), me);
        expect(result.subDaos).toBeNull();
    });

    it("a treasury that cannot be read is null for that sub-DAO only", async () => {
        const getBalances = vi.fn(async (): Promise<{denom: string; amount: string}[]> => { throw new Error("down"); });
        const result = await loadRelations(deps({getDaosByAdmin: async () => ({items: [dao()], nextKey: null}), getBalances}), me);
        expect(result.subDaos).toEqual([{dao: dao(), treasury: null, sources: []}]);
    });
});

describe("the nominations", () => {
    it("takes only the DAOs whose own pending admin is this DAO: Scan finds candidates, the chain decides", async () => {
        const mine = dao({id: "9", address: OTHER, pending_admin: DAO_ADDRESS, name: "Hive"});
        const stranger = dao({id: "10", address: THIRD, pending_admin: "bze1someoneelse"});
        const getDao = vi.fn(async (id: string) => ({"9": mine, "10": stranger})[id] ?? null);
        const result = await loadRelations(deps({getDao}, {daosNominating: async () => [{id: "9"}, {id: "10"}, {id: "11"}]}), me);
        expect(result.incoming).toEqual([{id: "9", name: "Hive", address: OTHER}]);
    });

    it("is unknown (null) when Scan answers with a full page: more may be cut off", async () => {
        const full = Array.from({length: NOMINATION_LIMIT}, (_, i) => ({id: String(i + 1)}));
        const result = await loadRelations(deps({}, {daosNominating: async () => full}), me);
        expect(result.incoming).toBeNull();
    });

    it("is unknown (null) when Scan does not answer, and when the chain cannot confirm a candidate", async () => {
        const down = await loadRelations(deps({}, {daosNominating: async () => { throw new ScanUnavailableError("down"); }}), me);
        expect(down.incoming).toBeNull();
        const broken = await loadRelations(deps({getDao: async () => { throw new Error("HTTP 500"); }}, {daosNominating: async () => [{id: "9"}]}), me);
        expect(broken.incoming).toBeNull();
    });

    it("are read on their own for the DAO page, without the SubDAOs or the sources", async () => {
        const mine = dao({id: "9", address: OTHER, pending_admin: DAO_ADDRESS, name: "Hive"});
        const getDao = vi.fn(async () => mine);
        const daosNominating = vi.fn(async () => [{id: "9"}]);
        expect(await loadNominations({chain: {getDao}, scan: {daosNominating}}, me)).toEqual([{id: "9", name: "Hive", address: OTHER}]);
        expect(daosNominating).toHaveBeenCalledWith(DAO_ADDRESS);
        expect(await loadNominations({chain: {getDao}, scan: {daosNominating: async () => { throw new ScanUnavailableError("down"); }}}, me)).toBeNull();
    });
});

describe("stale nominations", () => {
    // DAO 9 "Hive" nominated this DAO; Hive is run by DAO 12 "Meadow" (path: Hive, Meadow); the nomination was made at 5
    const MEADOW = "bze1qyqszqgpqyqszqgpqyqszqgpqyqszqgp0hd4lt";
    const hive = dao({id: "9", address: OTHER, admin: MEADOW, pending_admin: DAO_ADDRESS, pending_admin_seq: "5", name: "Hive"});
    const fromScan = (d: Dao) => deps({getDao: async (id: string) => (id === d.id ? d : null)}, {daosNominating: async () => [{id: d.id}]});
    const nominations = (meadowSeq: string, over: Partial<NominationChain> = {}): NominationChain => ({
        getController: vi.fn(async (): Promise<DaoControllerResponse | null> => ({controller: "bze1person", end_reason: "ACCOUNT", path: [OTHER, MEADOW]})),
        getDaoByAddress: vi.fn(async (address: string) => (address === MEADOW ? dao({id: "12", address: MEADOW, name: "Meadow", admin_seq: meadowSeq}) : null)),
        ...over,
    });

    it("marks a nomination stale when the DAO that runs the nominating DAO changed its admin after it", async () => {
        const result = await loadRelations(fromScan(hive), me, nominations("6"));
        expect(result.incoming).toEqual([{id: "9", name: "Hive", address: OTHER, stale: {parent: {id: "12", name: "Meadow"}, changed: {id: "12", name: "Meadow"}}}]);
    });

    it("leaves a nomination that is still valid, or that could not be checked, unmarked (offered)", async () => {
        expect((await loadRelations(fromScan(hive), me, nominations("5"))).incoming).toEqual([{id: "9", name: "Hive", address: OTHER}]);
        const down = nominations("6", {getController: async () => { throw new Error("HTTP 500"); }});
        expect((await loadRelations(fromScan(hive), me, down)).incoming).toEqual([{id: "9", name: "Hive", address: OTHER}]);
    });

    it("checks nothing without a nomination chain (the admin console's relations)", async () => {
        expect((await loadRelations(fromScan(hive), me)).incoming).toEqual([{id: "9", name: "Hive", address: OTHER}]);
    });

    it("splits the stale ones off, so the actions only see nominations that can be accepted", () => {
        const stale = {parent: {id: "12", name: "Meadow"}, changed: {id: "12", name: "Meadow"}};
        const relations: Relations = {subDaos: [], sources: [], incoming: [{id: "9", name: "Hive", address: OTHER, stale}, {id: "10", name: "Bee Art", address: THIRD}]};
        const split = splitStaleNominations(relations);
        expect(split.relations.incoming).toEqual([{id: "10", name: "Bee Art", address: THIRD}]);
        expect(split.stale).toEqual([{dao: {id: "9", name: "Hive", address: OTHER}, ...stale}]);
        const unknown: Relations = {subDaos: [], sources: [], incoming: null};
        expect(splitStaleNominations(unknown)).toEqual({relations: unknown, stale: []});
    });

    it("says who changed its admin and who has to nominate again", () => {
        const byParent = {dao: {id: "9", name: "Pollen Fund", address: OTHER}, parent: {id: "12", name: "Meadow DAO"}, changed: {id: "12", name: "Meadow DAO"}};
        expect(staleNominationText(byParent)).toBe("Out of date: Meadow DAO, which runs Pollen Fund, changed its admin. Meadow DAO has to nominate again.");
        const above = {...byParent, changed: {id: "15", name: "Guild"}};
        expect(staleNominationText(above)).toBe("Out of date: Guild, which controls Meadow DAO, changed its admin. Meadow DAO has to nominate again.");
    });
});

describe("the staking sources", () => {
    it("are read for a stake DAO", async () => {
        const getStakeOptions = vi.fn(async () => [{kind: "sr" as const, id: "1", stakingDenom: "ulmn", lock: 7, staked: "5", own: "0"}]);
        const result = await loadRelations(deps({getStakeOptions}), {address: DAO_ADDRESS, type: "DAO_TYPE_STAKE"});
        expect(result.sources).toHaveLength(1);
        expect(getStakeOptions).toHaveBeenCalledWith(DAO_ADDRESS);
    });

    it("a member-list DAO reads none for itself; a stake sub-DAO's are read for that sub-DAO's own account", async () => {
        const getStakeOptions = vi.fn(async (address: string) => [{kind: "sr" as const, id: "1", stakingDenom: "ulmn", lock: 7, staked: "5", own: address === SUB_ADDRESS ? "3" : "0"}]);
        await loadRelations(deps({getStakeOptions}), me);
        expect(getStakeOptions).not.toHaveBeenCalled();
        const stakeSub = dao({type: "DAO_TYPE_STAKE", members: []});
        const result = await loadRelations(deps({getStakeOptions, getDaosByAdmin: async () => ({items: [stakeSub], nextKey: null})}), me);
        expect(getStakeOptions).toHaveBeenCalledTimes(1);
        expect(getStakeOptions).toHaveBeenCalledWith(SUB_ADDRESS);
        expect(result.subDaos?.[0].sources?.[0].own).toBe("3");
        expect(result.sources).toEqual([]);
    });

    it("a stake sub-DAO whose stake cannot be read has null sources, not none", async () => {
        const stakeSub = dao({type: "DAO_TYPE_STAKE", members: []});
        const result = await loadRelations(deps({getStakeOptions: async () => { throw new Error("x"); }, getDaosByAdmin: async () => ({items: [stakeSub], nextKey: null})}), me);
        expect(result.subDaos?.[0].sources).toBeNull();
    });

    it("a failed read is unreadable (null)", async () => {
        const result = await loadRelations(deps({getStakeOptions: async () => { throw new Error("x"); }}), {address: DAO_ADDRESS, type: "DAO_TYPE_STAKE"});
        expect(result.sources).toBeNull();
    });
});

describe("the Scan reader", () => {
    it("asks for the DAOs nominating an address, through the app's proxy", async () => {
        const get = vi.fn(async () => ({status: 200, body: {items: [{id: 9, name: "Hive"}, {id: "10"}, {nope: true}], next_cursor: null}}));
        await expect(createRelationScan(get).daosNominating(DAO_ADDRESS)).resolves.toEqual([{id: "9"}, {id: "10"}]);
        expect(get).toHaveBeenCalledWith("daos", [["pending_admin", DAO_ADDRESS], ["limit", String(NOMINATION_LIMIT)]]);
    });

    it.each([
        ["an error status", async () => ({status: 502, body: null})],
        ["a body without items", async () => ({status: 200, body: {}})],
        ["a request that throws", async () => { throw new Error("offline"); }],
    ])("is unavailable for %s", async (_name, get) => {
        await expect(createRelationScan(get as never).daosNominating(DAO_ADDRESS)).rejects.toBeInstanceOf(ScanUnavailableError);
    });
});
