import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { Dao } from "@bze/bze-ui-kit";
import type { DaoAdminServices } from "@/lib/dao-admin";
import { useDaoAdmin, useDaoAdmins, useDaoController, useDaoModuleSupported } from "./useDaoAdmin";

const DAO_ADDRESS = "bze1sx6ep2vtlzsdj73tseeq3ydahqyt0ey2gs3tg0";
const PLAIN = "bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l";
const DAO = { id: "7", name: "Honey Guild", type: "DAO_TYPE_STATIC_LIST" } as unknown as Dao;

const make = (over: Partial<DaoAdminServices> = {}): DaoAdminServices => ({
    isSupported: vi.fn(async () => true),
    byAddress: vi.fn(async (a: string) => (a === DAO_ADDRESS ? DAO : null)),
    controller: vi.fn(async () => null),
    ...over,
});

beforeEach(() => localStorage.clear());

describe("useDaoAdmin", () => {
    it("a DAO's address gives the DAO", async () => {
        const { result } = renderHook(() => useDaoAdmin(DAO_ADDRESS, make()));
        expect(result.current.isLoading).toBe(true);
        await waitFor(() => expect(result.current.dao).toEqual(DAO));
        expect(result.current.lookup?.status).toBe("dao");
        expect(result.current.isLoading).toBe(false);
    });

    it("a plain address (404 → null) gives none", async () => {
        const { result } = renderHook(() => useDaoAdmin(PLAIN, make()));
        await waitFor(() => expect(result.current.lookup?.status).toBe("none"));
        expect(result.current.dao).toBeUndefined();
    });

    it("a 501 node gives unsupported", async () => {
        const { result } = renderHook(() => useDaoAdmin(PLAIN, make({ isSupported: async () => false })));
        await waitFor(() => expect(result.current.lookup?.status).toBe("unsupported"));
        expect(result.current.dao).toBeUndefined();
    });

    it("a network error gives failed, never a throw", async () => {
        const { result } = renderHook(() => useDaoAdmin(PLAIN, make({ byAddress: async () => { throw new Error("network"); } })));
        await waitFor(() => expect(result.current.lookup?.status).toBe("failed"));
        expect(result.current.dao).toBeUndefined();
    });

    it("no address (renounced, still loading) makes no query", () => {
        const services = make();
        const { result } = renderHook(() => useDaoAdmin(undefined, services));
        expect(result.current.isLoading).toBe(false);
        expect(services.isSupported).not.toHaveBeenCalled();
    });
});

describe("useDaoAdmin racing lookups", () => {
    it("follows the address typed last, not the slower earlier answer", async () => {
        let releaseA: (d: Dao | null) => void = () => {};
        const services = make({
            byAddress: vi.fn((a: string) => a === DAO_ADDRESS ? new Promise<Dao | null>((r) => { releaseA = r; }) : Promise.resolve(null)),
        });
        const { result, rerender } = renderHook(({ a }) => useDaoAdmin(a, services), { initialProps: { a: DAO_ADDRESS as string } });
        rerender({ a: PLAIN });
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
        const { result } = renderHook(() => useDaoAdmins([DAO_ADDRESS, PLAIN, DAO_ADDRESS, undefined, ""], services));
        await waitFor(() => expect(Object.keys(result.current.lookups).sort()).toEqual([DAO_ADDRESS, PLAIN].sort()));
        expect(services.byAddress).toHaveBeenCalledTimes(2);
    });
});

describe("useDaoController", () => {
    const OWN = { id: "9", address: PLAIN };
    const ctrl = (end_reason: "ACCOUNT" | "SELF_OWNED", controller: string, path: string[]) => ({ controller, end_reason, path });

    it("a DAO with no admin above it: no name lookup", async () => {
        const services = make({ controller: vi.fn(async () => ctrl("SELF_OWNED", PLAIN, [PLAIN])) });
        const { result } = renderHook(() => useDaoController(OWN, services));
        await waitFor(() => expect(result.current).toBeDefined());
        expect(result.current).toEqual({ controller: ctrl("SELF_OWNED", PLAIN, [PLAIN]) });
        expect(services.controller).toHaveBeenCalledWith("9");
        expect(services.byAddress).not.toHaveBeenCalled();
    });

    it("another DAO at the end of the chain is looked up before the answer is given", async () => {
        let release: (d: Dao | null) => void = () => {};
        const services = make({
            controller: vi.fn(async () => ctrl("SELF_OWNED", DAO_ADDRESS, [PLAIN, "bze1mid", DAO_ADDRESS])),
            byAddress: vi.fn(() => new Promise<Dao | null>((r) => { release = r; })),
        });
        const { result } = renderHook(() => useDaoController(OWN, services));
        await waitFor(() => expect(services.byAddress).toHaveBeenCalledWith(DAO_ADDRESS));
        expect(result.current).toBeUndefined();
        release(DAO);
        await waitFor(() => expect(result.current?.controllerDao).toEqual(DAO));
    });

    it("a failed name lookup still gives the controller", async () => {
        const services = make({
            controller: vi.fn(async () => ctrl("SELF_OWNED", DAO_ADDRESS, [PLAIN, DAO_ADDRESS])),
            byAddress: vi.fn(async () => { throw new Error("network"); }),
        });
        const { result } = renderHook(() => useDaoController(OWN, services));
        await waitFor(() => expect(result.current).toBeDefined());
        expect(result.current).toEqual({ controller: ctrl("SELF_OWNED", DAO_ADDRESS, [PLAIN, DAO_ADDRESS]), controllerDao: undefined });
    });

    it("a new services object on every render does not ask for the controller again", async () => {
        const controller = vi.fn(async () => ctrl("ACCOUNT", DAO_ADDRESS, [PLAIN]));
        const { result, rerender } = renderHook(() => useDaoController(OWN, make({ controller })));
        await waitFor(() => expect(result.current?.controller.end_reason).toBe("ACCOUNT"));
        rerender();
        rerender();
        await new Promise((r) => setTimeout(r, 20));
        expect(controller).toHaveBeenCalledTimes(1);
    });

    it("an account in control needs no lookup; a failed controller query gives nothing", async () => {
        const services = make({ controller: vi.fn(async () => ctrl("ACCOUNT", DAO_ADDRESS, [PLAIN])) });
        const { result } = renderHook(() => useDaoController(OWN, services));
        await waitFor(() => expect(result.current?.controller.end_reason).toBe("ACCOUNT"));
        expect(services.byAddress).not.toHaveBeenCalled();

        const failing = make({ controller: vi.fn(async () => { throw new Error("boom"); }) });
        const { result: failed } = renderHook(() => useDaoController(OWN, failing));
        await waitFor(() => expect(failing.controller).toHaveBeenCalled());
        await new Promise((r) => setTimeout(r, 20));
        expect(failed.current).toBeUndefined();
    });
});

describe("useDaoModuleSupported", () => {
    it("asks once, whatever services object each render passes", async () => {
        const isSupported = vi.fn(async () => true);
        const { result, rerender } = renderHook(() => useDaoModuleSupported(make({ isSupported })));
        expect(result.current).toBeUndefined();
        await waitFor(() => expect(result.current).toBe(true));
        rerender();
        rerender();
        await new Promise((r) => setTimeout(r, 20));
        expect(isSupported).toHaveBeenCalledTimes(1);
    });

    it("a failed check stays unknown", async () => {
        const isSupported = vi.fn(async (): Promise<boolean> => { throw new Error("network"); });
        const { result } = renderHook(() => useDaoModuleSupported(make({ isSupported })));
        await waitFor(() => expect(isSupported).toHaveBeenCalledTimes(1));
        await new Promise((r) => setTimeout(r, 20));
        expect(result.current).toBeUndefined();
    });
});
