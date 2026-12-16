import {describe, expect, it} from "vitest";
import type {Dao} from "@bze/bze-ui-kit";
import {pageDao} from "@/test/dao-page-fixtures";
import {loadNominationNotices, noticeRole, noticeTitle, type NominationNoticeDeps} from "./dao-nominations";

const SELF = pageDao();

describe("noticeRole", () => {
    it("a wallet that can propose gets Propose accepting; one that cannot, nothing", () => {
        for (const kind of ["allowed", "maybe", "unknown"] as const) expect(noticeRole(SELF, "bze1me", {kind})).toBe("propose");
        for (const kind of ["blocked", "not-a-voter"] as const) expect(noticeRole(SELF, "bze1me", {kind})).toBeNull();
        expect(noticeRole(SELF, null, {kind: "allowed"})).toBeNull();
        expect(noticeRole(SELF, "bze1me", null)).toBeNull();
    });

    it("the DAO's own account admin is sent to the Admin console, whatever else it may do", () => {
        const run = pageDao({admin: "bze1boss"});
        expect(noticeRole(run, "bze1boss", {kind: "allowed"})).toBe("console");
        expect(noticeRole(run, "bze1BOSS", null)).toBe("console");
        // a self-owned DAO has no admin console: its own address never counts as one
        expect(noticeRole(SELF, SELF.address, {kind: "blocked"})).toBeNull();
    });
});

describe("loadNominationNotices", () => {
    const wax = pageDao({id: "9", address: "bze1wax", admin: "bze1wax", name: "Wax Works", pending_admin: SELF.address});
    const deps = (over: Partial<NominationNoticeDeps["nominations"]> = {}): NominationNoticeDeps => ({
        nominations: {chain: {getDao: async (id: string): Promise<Dao | null> => (id === "9" ? wax : null)}, scan: {daosNominating: async () => [{id: "9"}]}, ...over},
        staleness: {getController: async () => null, getDaoByAddress: async () => null},
    });

    it("one notice per confirmed nomination", async () => {
        expect(await loadNominationNotices(deps(), SELF)).toEqual([{dao: {id: "9", name: "Wax Works"}, stale: null}]);
    });

    it("a read that fails is no notice, never an error", async () => {
        expect(await loadNominationNotices(deps({chain: {getDao: async () => { throw new Error("HTTP 500"); }}}), SELF)).toEqual([]);
        expect(await loadNominationNotices(deps({scan: {daosNominating: async () => { throw new Error("odd"); }}}), SELF)).toEqual([]);
    });

    it("titles a notice the way the board does", () => {
        expect(noticeTitle("Wax Works", "Hive Council")).toBe("Wax Works nominated Hive Council to run it");
    });
});
