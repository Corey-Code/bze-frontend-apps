import {describe, expect, it, vi} from "vitest";
import {createdByTx, findCreatedSubDaos, proposalSubDaos, type SubDaoLookup} from "./sub-dao-created";

const PARENT = "bze1parent";
const event = (id: string, admin = PARENT) => ({
    type: "bze.dao.EventDaoCreated",
    attributes: [{key: "id", value: `"${id}"`}, {key: "address", value: '"bze1new"'}, {key: "admin", value: `"${admin}"`}, {key: "type", value: '"DAO_TYPE_STAKE"'}],
});
const lookup = (over: Partial<SubDaoLookup> = {}): SubDaoLookup => ({
    txEvents: vi.fn(async () => []),
    daosByAdmin: vi.fn(async () => []),
    getDao: vi.fn(async () => null),
    ...over,
});

describe("findCreatedSubDaos", () => {
    it("trusts the transaction's events when they name one new DAO per action", async () => {
        const deps = lookup({txEvents: vi.fn(async () => [event("21"), event("22")])});
        expect(await findCreatedSubDaos(deps, {parent: PARENT, names: ["A", "B"], txHash: "H", since: 100})).toEqual([{id: "21"}, {id: "22"}]);
        expect(deps.daosByAdmin).not.toHaveBeenCalled();
    });

    it("counts only the DAOs created with the parent as admin, in order, skipping other events", async () => {
        const deps = lookup({txEvents: vi.fn(async () => [event("21"), {type: "transfer"}, event("22", "bze1other"), event("23")])});
        expect(await findCreatedSubDaos(deps, {parent: PARENT, names: ["A", "B"], txHash: "H", since: 100})).toEqual([{id: "21"}, {id: "23"}]);
        expect(deps.daosByAdmin).not.toHaveBeenCalled();
    });

    it("does not trust events that name another number of new DAOs: the parent's DAOs are read instead", async () => {
        const deps = lookup({
            txEvents: vi.fn(async () => [event("21")]),
            daosByAdmin: vi.fn(async () => [{id: "30", name: "A", created_at: "150"}, {id: "31", name: "B", created_at: "150"}]),
        });
        expect(await findCreatedSubDaos(deps, {parent: PARENT, names: ["A", "B"], txHash: "H", since: 100})).toEqual([{id: "30"}, {id: "31"}]);
        // events that are not a list name nothing
        const none = lookup({txEvents: vi.fn(async () => null), daosByAdmin: vi.fn(async () => [])});
        expect(await findCreatedSubDaos(none, {parent: PARENT, names: ["A"], txHash: "H", since: null})).toEqual([null]);
    });

    it("falls back to the parent's DAOs, by name and creation time, linking only a single match", async () => {
        const deps = lookup({
            txEvents: vi.fn(async () => { throw new Error("pruned"); }),
            daosByAdmin: vi.fn(async () => [
                {id: "5", name: "Bounty Board", created_at: "50"},
                {id: "21", name: "Bounty Board", created_at: "150"},
                {id: "22", name: "Twin", created_at: "150"},
                {id: "23", name: "Twin", created_at: "160"},
            ]),
        });
        expect(await findCreatedSubDaos(deps, {parent: PARENT, names: ["Bounty Board", "Twin", "Gone"], txHash: "H", since: 100})).toEqual([{id: "21"}, null, null]);
    });

    it("uses the fallback when Scan gave no hash, and never throws", async () => {
        const deps = lookup({daosByAdmin: vi.fn(async () => { throw new Error("down"); })});
        expect(await findCreatedSubDaos(deps, {parent: PARENT, names: ["A"], txHash: null, since: null})).toEqual([null]);
        expect(deps.txEvents).not.toHaveBeenCalled();
    });
});

describe("createdByTx", () => {
    it("names what an admin's run created, without a name when it cannot be read", async () => {
        const deps = lookup({
            txEvents: vi.fn(async () => [event("21"), event("22")]),
            getDao: vi.fn(async (id: string) => { if (id === "22") throw new Error("x"); return {id, name: "Bounty Board"}; }),
        });
        expect(await createdByTx(deps, "H", PARENT)).toEqual([{id: "21", name: "Bounty Board"}, {id: "22", name: null}]);
    });
});

describe("proposalSubDaos", () => {
    const actions = [{type: "send"}, {type: "create_sub_dao", parent: PARENT, name: "Bounty Board"}, {type: "create_sub_dao", parent: PARENT, name: "Grants Desk"}];
    const model = (status: string) => ({status, submitTime: "2026-11-20T12:00:00Z", outcome: {settledTxHash: "H"}});

    it("is null for a proposal that creates no SubDAO", () => {
        expect(proposalSubDaos(model("VOTING"), [{type: "send"}])).toBeNull();
    });

    it("names the SubDAOs in order, with the settle hash and the submit time", () => {
        expect(proposalSubDaos(model("EXECUTED"), actions)).toEqual({parent: PARENT, names: ["Bounty Board", "Grants Desk"], state: "executed", txHash: "H", since: 1795176000});
        expect(proposalSubDaos(model("EXECUTION_FAILED"), actions)?.state).toBe("failed");
        expect(proposalSubDaos(model("VOTING"), actions)?.state).toBe("pending");
        expect(proposalSubDaos({status: "VOTING", submitTime: null, outcome: null}, actions)).toMatchObject({txHash: null, since: null});
    });
});
