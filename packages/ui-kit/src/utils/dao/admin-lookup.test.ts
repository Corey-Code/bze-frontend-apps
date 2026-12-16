// @vitest-environment jsdom
import {beforeEach, describe, expect, it, vi} from "vitest";
import type {Dao} from "../../types/dao";
import {daoOfAdminLookup, daoPageHref, lookupDaoAdmin, type DaoAdminLookupServices} from "./admin-lookup";

const ADDRESS = "bze1sx6ep2vtlzsdj73tseeq3ydahqyt0ey2gs3tg0";
const DAO = {id: "7", name: "Honey Guild", type: "DAO_TYPE_STATIC_LIST", electorate: null} as unknown as Dao;

const services = (over: Partial<DaoAdminLookupServices> = {}): DaoAdminLookupServices => ({
    isSupported: vi.fn(async () => true),
    byAddress: vi.fn(async () => DAO),
    ...over,
});

beforeEach(() => localStorage.clear());

describe("lookupDaoAdmin", () => {
    it("finds the DAO behind an address", async () => {
        expect(await lookupDaoAdmin(ADDRESS, services())).toEqual({status: "dao", dao: DAO});
    });

    it("a plain address (the chain's 404 → null) is none", async () => {
        expect(await lookupDaoAdmin(ADDRESS, services({byAddress: async () => null}))).toEqual({status: "none"});
    });

    it("a node without x/dao (501) is unsupported and is not asked for the address", async () => {
        const s = services({isSupported: async () => false});
        expect(await lookupDaoAdmin(ADDRESS, s)).toEqual({status: "unsupported"});
        expect(s.byAddress).not.toHaveBeenCalled();
    });

    it("a network error is failed, and is not cached", async () => {
        const byAddress = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(DAO);
        const s = services({byAddress});
        expect(await lookupDaoAdmin(ADDRESS, s)).toEqual({status: "failed"});
        expect(await lookupDaoAdmin(ADDRESS, s)).toEqual({status: "dao", dao: DAO});
    });

    it("answers a repeat for a DAO from the cache", async () => {
        const s = services();
        await lookupDaoAdmin(ADDRESS, s);
        await lookupDaoAdmin(ADDRESS, s);
        expect(s.byAddress).toHaveBeenCalledTimes(1);
    });

    it("never caches 'not a DAO': the address may become one a moment later", async () => {
        const byAddress = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(DAO);
        const s = services({byAddress});
        expect(await lookupDaoAdmin(ADDRESS, s)).toEqual({status: "none"});
        expect(await lookupDaoAdmin(ADDRESS, s)).toEqual({status: "dao", dao: DAO});
    });

    it("forgets the answer after five minutes", async () => {
        vi.useFakeTimers();
        try {
            const s = services();
            await lookupDaoAdmin(ADDRESS, s);
            vi.advanceTimersByTime(5 * 60 * 1000 + 1000);
            await lookupDaoAdmin(ADDRESS, s);
            expect(s.byAddress).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("daoOfAdminLookup", () => {
    it("gives the DAO only for a DAO answer", () => {
        expect(daoOfAdminLookup({status: "dao", dao: DAO})).toBe(DAO);
        expect(daoOfAdminLookup({status: "none"})).toBeUndefined();
        expect(daoOfAdminLookup({status: "failed"})).toBeUndefined();
        expect(daoOfAdminLookup(undefined)).toBeUndefined();
    });
});

describe("daoPageHref", () => {
    it("links the DAO's page without a double slash", () => {
        expect(daoPageHref("https://dao.getbze.com/", "7")).toBe("https://dao.getbze.com/dao/7");
        expect(daoPageHref("https://dao.getbze.com", "7")).toBe("https://dao.getbze.com/dao/7");
    });
});
