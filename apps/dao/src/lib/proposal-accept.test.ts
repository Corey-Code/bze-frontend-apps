import {describe, expect, it, vi} from "vitest";
import type {Dao, DaoControllerResponse} from "@bze/bze-ui-kit";
import type {NominationChain} from "./admin/nomination";
import type {MsgAction} from "./proposal-describe";
import {loadStaleAccepts, RETRY_OFF, staleRetryText, type StaleAcceptDeps} from "./proposal-accept";

// Hive Council (the proposing DAO) accepts Pollen Fund (9), which Meadow DAO (12) runs; Pollen nominated at sequence 5
const HIVE = "bze1hivecouncil";
const POLLEN = "bze1pollenfund";
const MEADOW = "bze1meadowdao";
const dao = (over: Partial<Dao>): Dao => ({
    id: "9", address: POLLEN, admin: MEADOW, pending_admin: HIVE, pending_admin_seq: "5", admin_seq: "1", type: "DAO_TYPE_STATIC_LIST", name: "Pollen Fund",
    description: "", config: {} as Dao["config"], members: [], electorate: null, created_at: "0", ...over,
});
const accept: MsgAction = {type: "accept_admin", daoId: "9", nominee: HIVE};

const deps = (meadowSeq: string, over: Partial<StaleAcceptDeps> = {}, chain: Partial<NominationChain> = {}): StaleAcceptDeps => ({
    getDao: vi.fn(async () => dao({})),
    nominations: {
        getController: vi.fn(async (): Promise<DaoControllerResponse | null> => ({controller: "bze1person", end_reason: "ACCOUNT", path: [POLLEN, MEADOW]})),
        getDaoByAddress: vi.fn(async (address: string) => (address === MEADOW ? dao({id: "12", address: MEADOW, name: "Meadow DAO", admin_seq: meadowSeq}) : null)),
        ...chain,
    },
    ...over,
});

describe("loadStaleAccepts", () => {
    it("finds a failed accept whose nomination went out of date: the DAO that runs the nominating DAO changed its admin", async () => {
        expect(await loadStaleAccepts(deps("6"), "EXECUTION_FAILED", [accept])).toEqual(new Map([["9", {parent: {id: "12", name: "Meadow DAO"}, changed: {id: "12", name: "Meadow DAO"}}]]));
    });

    it("leaves a nomination that is still valid alone", async () => {
        expect((await loadStaleAccepts(deps("5"), "EXECUTION_FAILED", [accept])).size).toBe(0);
    });

    it("checks only a failed proposal", async () => {
        const d = deps("6");
        expect((await loadStaleAccepts(d, "VOTING", [accept])).size).toBe(0);
        expect(d.getDao).not.toHaveBeenCalled();
    });

    it("treats as live what cannot be told: a nomination that no longer names this DAO, a failed read", async () => {
        expect((await loadStaleAccepts(deps("6", {getDao: async () => dao({pending_admin: "bze1someoneelse"})}), "EXECUTION_FAILED", [accept])).size).toBe(0);
        expect((await loadStaleAccepts(deps("6", {getDao: async () => { throw new Error("HTTP 500"); }}), "EXECUTION_FAILED", [accept])).size).toBe(0);
        expect((await loadStaleAccepts(deps("6", {}, {getController: async () => { throw new Error("down"); }}), "EXECUTION_FAILED", [accept])).size).toBe(0);
    });
});

describe("staleRetryText", () => {
    it("says who changed its admin, that retrying won't help, and who has to nominate again", () => {
        expect(staleRetryText("Pollen Fund", {parent: {id: "12", name: "Meadow DAO"}, changed: {id: "12", name: "Meadow DAO"}}))
            .toBe("It passed, but the nomination went out of date: Meadow DAO, which runs Pollen Fund, changed its admin. Retrying won't help; Meadow DAO has to nominate again.");
        expect(staleRetryText("Pollen Fund", {parent: {id: "12", name: "Meadow DAO"}, changed: {id: "15", name: "Guild"}}))
            .toBe("It passed, but the nomination went out of date: Guild, which controls Meadow DAO, changed its admin. Retrying won't help; Meadow DAO has to nominate again.");
        expect(RETRY_OFF).toBe("Retry is off: it would fail the same way.");
    });

    it("tells two DAOs that share a name apart by id: the one above the parent is named as such", () => {
        expect(staleRetryText("Pollen Fund", {parent: {id: "12", name: "Meadow DAO"}, changed: {id: "15", name: "Meadow DAO"}}))
            .toBe("It passed, but the nomination went out of date: Meadow DAO, which controls Meadow DAO, changed its admin. Retrying won't help; Meadow DAO has to nominate again.");
    });
});
