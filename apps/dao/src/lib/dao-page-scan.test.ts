import {describe, expect, it, vi} from "vitest";
import {createDaoPageScan} from "./dao-page-scan";
import {ScanUnavailableError, type ScanGetter} from "./dao-scan";

const getter = (status: number, body: unknown): ScanGetter => vi.fn(async () => ({status, body}));

describe("createDaoPageScan", () => {
    it("daoDetail: the body, null for a DAO Scan does not know, an error for anything else", async () => {
        expect(await createDaoPageScan(getter(200, {id: 2, creator: "bze1c"})).daoDetail("2")).toMatchObject({creator: "bze1c"});
        expect(await createDaoPageScan(getter(404, {})).daoDetail("2")).toBeNull();
        await expect(createDaoPageScan(getter(502, {})).daoDetail("2")).rejects.toBeInstanceOf(ScanUnavailableError);
        await expect(createDaoPageScan(vi.fn(async () => { throw new Error("offline"); })).daoDetail("2")).rejects.toBeInstanceOf(ScanUnavailableError);
    });

    it("history: reads the path, the cursor and the next cursor; no total by cursor", async () => {
        const get = getter(200, {items: [{type: "EventDaoCreated"}], next_cursor: "c2"});
        const page = await createDaoPageScan(get).history("2", {cursor: "c1"}, 20);
        expect(get).toHaveBeenCalledWith("daos/2/history", [["cursor", "c1"], ["limit", "20"], ["include", "proposals"]]);
        expect(page).toEqual({items: [{type: "EventDaoCreated"}], next_cursor: "c2", total: null});
    });

    it("history: a numbered page (never with a cursor) and its total", async () => {
        const get = getter(200, {items: [], next_cursor: null, total: 23});
        const page = await createDaoPageScan(get).history("2", {page: 2, cursor: "ignored"}, 20);
        expect(get).toHaveBeenCalledWith("daos/2/history", [["page", "2"], ["limit", "20"], ["include", "proposals"]]);
        expect(page.total).toBe(23);
    });

    it("history: an error answer or a body without items is unavailable", async () => {
        await expect(createDaoPageScan(getter(500, {})).history("2")).rejects.toBeInstanceOf(ScanUnavailableError);
        await expect(createDaoPageScan(getter(200, {oops: 1})).history("2")).rejects.toBeInstanceOf(ScanUnavailableError);
    });

    it("history: Scan merges the proposals in (rows with `message`); every page keeps asking for them", async () => {
        const settle = {type: "ProposalSettled", attrs: {proposal_id: 8, status: "executed"}, message: {sender: "bze1s", proposal_id: "8"}, proposal_id: 8};
        const get = vi.fn(async () => ({status: 200, body: {items: [settle], next_cursor: "c6", total: 30}}));
        const scan = createDaoPageScan(get);
        expect((await scan.history("2", {page: 1}, 20)).items).toEqual([settle]);
        await scan.history("2", {page: 2}, 20);
        expect(get).toHaveBeenCalledTimes(2);
        expect(get).toHaveBeenLastCalledWith("daos/2/history", [["page", "2"], ["limit", "20"], ["include", "proposals"]]);
    });

    it("history: a Scan that refuses include=proposals (400) is asked again without it, and never again with it", async () => {
        const get = vi.fn(async (_path: string, query: [string, string][] = []) => (query.some(([k]) => k === "include")
            ? {status: 400, body: {error: "include is not valid"}}
            : {status: 200, body: {items: [{type: "EventDaoCreated"}], next_cursor: null, total: 1}}));
        const scan = createDaoPageScan(get);
        expect(await scan.history("2", {page: 1}, 20)).toEqual({items: [{type: "EventDaoCreated"}], next_cursor: null, total: 1});
        expect(get).toHaveBeenNthCalledWith(1, "daos/2/history", [["page", "1"], ["limit", "20"], ["include", "proposals"]]);
        expect(get).toHaveBeenNthCalledWith(2, "daos/2/history", [["page", "1"], ["limit", "20"]]);
        await scan.history("2", {page: 2}, 20);
        expect(get).toHaveBeenCalledTimes(3);
        expect(get).toHaveBeenLastCalledWith("daos/2/history", [["page", "2"], ["limit", "20"]]);
    });

    it("history: a Scan that ignores include=proposals (rows without `message`) is read as the plain history from then on", async () => {
        const get = vi.fn(async () => ({status: 200, body: {items: [{type: "EventDaoCreated"}], next_cursor: "c1"}}));
        const scan = createDaoPageScan(get);
        expect((await scan.history("2", {}, 20)).items).toEqual([{type: "EventDaoCreated"}]);
        // its answer is the page: no second request
        expect(get).toHaveBeenCalledTimes(1);
        await scan.history("2", {cursor: "c1"}, 20);
        expect(get).toHaveBeenLastCalledWith("daos/2/history", [["cursor", "c1"], ["limit", "20"]]);
    });

    it("history: once the proposals were served, a 400 is an error, not a switch to the plain history", async () => {
        const get = vi.fn()
            .mockResolvedValueOnce({status: 200, body: {items: [{type: "EventDaoCreated", message: null, proposal_id: null}], next_cursor: "c6"}})
            .mockResolvedValueOnce({status: 400, body: {error: "cursor is not valid"}});
        const scan = createDaoPageScan(get);
        await scan.history("2", {}, 20);
        await expect(scan.history("2", {cursor: "c6"}, 20)).rejects.toBeInstanceOf(ScanUnavailableError);
        expect(get).toHaveBeenCalledTimes(2);
    });

    it("history: an empty answer says nothing about include=proposals: the next page still asks for it", async () => {
        const get = vi.fn()
            .mockResolvedValueOnce({status: 200, body: {items: [], next_cursor: null, total: 0}})
            .mockResolvedValueOnce({status: 200, body: {items: [{type: "EventDaoCreated", message: null}], next_cursor: null, total: 1}});
        const scan = createDaoPageScan(get);
        await scan.history("2", {page: 3}, 20);
        await scan.history("2", {page: 1}, 20);
        expect(get).toHaveBeenLastCalledWith("daos/2/history", [["page", "1"], ["limit", "20"], ["include", "proposals"]]);
    });

    it("votesByVoter: asks for the voter's votes", async () => {
        const get = getter(200, {items: [], next_cursor: null, supported: true});
        await createDaoPageScan(get).votesByVoter("bze1me", null, 100);
        expect(get).toHaveBeenCalledWith("dao-votes", [["voter", "bze1me"], ["limit", "100"]]);
    });
});
