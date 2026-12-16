// @vitest-environment jsdom
import {beforeEach, describe, expect, it, vi} from "vitest";
import {renderHook, waitFor} from "@testing-library/react";
import type {Dao} from "../types/dao";
import type {DaoAdminLookupServices} from "../utils/dao/admin-lookup";
import {useDaoAdmin, useDaoAdmins} from "./useDaoAdmin";

const DAO_ADDRESS = "bze1sx6ep2vtlzsdj73tseeq3ydahqyt0ey2gs3tg0";
const PLAIN = "bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l";
const DAO = {id: "7", name: "Honey Guild", type: "DAO_TYPE_STATIC_LIST"} as unknown as Dao;

const make = (over: Partial<DaoAdminLookupServices> = {}): DaoAdminLookupServices => ({
    isSupported: vi.fn(async () => true),
    byAddress: vi.fn(async (a: string) => (a === DAO_ADDRESS ? DAO : null)),
    ...over,
});

beforeEach(() => localStorage.clear());

describe("useDaoAdmin", () => {
    it("a DAO's address gives the DAO", async () => {
        const services = make();
        const {result} = renderHook(() => useDaoAdmin(DAO_ADDRESS, services));
        expect(result.current.isLoading).toBe(true);
        await waitFor(() => expect(result.current.dao).toEqual(DAO));
        expect(result.current.lookup?.status).toBe("dao");
        expect(result.current.isLoading).toBe(false);
    });

    it("a plain address (404 → null) gives none", async () => {
        const services = make();
        const {result} = renderHook(() => useDaoAdmin(PLAIN, services));
        await waitFor(() => expect(result.current.lookup?.status).toBe("none"));
        expect(result.current.dao).toBeUndefined();
    });

    it("a 501 node gives unsupported", async () => {
        const services = make({isSupported: async () => false});
        const {result} = renderHook(() => useDaoAdmin(PLAIN, services));
        await waitFor(() => expect(result.current.lookup?.status).toBe("unsupported"));
        expect(result.current.dao).toBeUndefined();
    });

    it("a network error gives failed, never a throw", async () => {
        const services = make({byAddress: async () => { throw new Error("network"); }});
        const {result} = renderHook(() => useDaoAdmin(PLAIN, services));
        await waitFor(() => expect(result.current.lookup?.status).toBe("failed"));
        expect(result.current.dao).toBeUndefined();
    });

    it("no address (renounced, still loading) makes no query", () => {
        const services = make();
        const {result} = renderHook(() => useDaoAdmin(undefined, services));
        expect(result.current.isLoading).toBe(false);
        expect(services.isSupported).not.toHaveBeenCalled();
    });

    it("a new services object on every render does not start the lookup again", async () => {
        // a plain address is never cached, so a second lookup would reach byAddress again
        const byAddress = vi.fn(async () => null);
        const {result, rerender} = renderHook(() => useDaoAdmin(PLAIN, make({byAddress})));
        await waitFor(() => expect(result.current.lookup?.status).toBe("none"));
        rerender();
        rerender();
        await new Promise((r) => setTimeout(r, 20));
        expect(byAddress).toHaveBeenCalledTimes(1);
        expect(result.current.lookup?.status).toBe("none");
    });

    it("the services of the render that asked are the ones used when the address changes", async () => {
        const first = make({byAddress: vi.fn(async () => null)});
        const second = make({byAddress: vi.fn(async () => DAO)});
        const {result, rerender} = renderHook(({a, s}) => useDaoAdmin(a, s), {initialProps: {a: PLAIN, s: first}});
        await waitFor(() => expect(result.current.lookup?.status).toBe("none"));
        rerender({a: DAO_ADDRESS, s: second});
        await waitFor(() => expect(result.current.dao).toEqual(DAO));
        expect(first.byAddress).toHaveBeenCalledTimes(1);
        expect(second.byAddress).toHaveBeenCalledWith(DAO_ADDRESS);
    });

    it("follows the address asked last, not the slower earlier answer", async () => {
        let releaseA: (d: Dao | null) => void = () => {};
        const services = make({
            byAddress: vi.fn((a: string) => a === DAO_ADDRESS ? new Promise<Dao | null>((r) => { releaseA = r; }) : Promise.resolve(null)),
        });
        const {result, rerender} = renderHook(({a}) => useDaoAdmin(a, services), {initialProps: {a: DAO_ADDRESS as string}});
        rerender({a: PLAIN});
        await waitFor(() => expect(result.current.lookup?.status).toBe("none"));
        releaseA(DAO);
        await new Promise((r) => setTimeout(r, 20));
        expect(result.current.lookup?.status).toBe("none");
        expect(result.current.dao).toBeUndefined();
    });
});

describe("useDaoAdmins", () => {
    it("looks each distinct address up once", async () => {
        const services = make();
        const {result} = renderHook(() => useDaoAdmins([DAO_ADDRESS, PLAIN, DAO_ADDRESS, undefined, ""], services));
        await waitFor(() => expect(Object.keys(result.current.lookups).sort()).toEqual([DAO_ADDRESS, PLAIN].sort()));
        expect(services.byAddress).toHaveBeenCalledTimes(2);
    });
});
