import {describe, expect, it, vi} from "vitest";
import {closeSourceOf, closeTimeOf, createCloseTimes, loadRowCloseTimes, rowNeedsCloseTime, type CloseTimes} from "./close-times";
import {ScanUnavailableError, type ScanGetter} from "./dao-scan";
import type {DaoProposalScan} from "./dao-proposal-scan";
import type {ProposalRow, ScanOutcome, SettleAttempt} from "./proposal-model";
import type {ScanProposalDetail} from "./proposal-types";

const outcome = (over: Partial<ScanOutcome>): ScanOutcome => ({
    settledHeight: null, settledTxHash: null, executed: null, executionError: null, expeditedEarly: null, depositRefunded: null,
    depositDestination: null, cancelledHeight: null, cleanedHeight: null, votesCount: 0, weightDenom: null, submitTxHash: null, ...over,
});
const attempt = (over: Partial<SettleAttempt>): SettleAttempt => ({
    height: 1500, txHash: "AB", time: "2026-11-28T09:00:00Z", status: "EXECUTED", executed: true, executionError: null, expeditedEarly: true, ...over,
});

const blockAt = (times: Record<number, string>): ReturnType<typeof vi.fn<ScanGetter>> =>
    vi.fn<ScanGetter>(async (path) => {
        const height = Number(path.replace("blocks/", ""));
        return times[height] ? {status: 200, body: {height, time: times[height]}} : {status: 404, body: {error: "not indexed"}};
    });
const noDetail = {detail: vi.fn<DaoProposalScan["detail"]>(async () => null)};

describe("createCloseTimes: block times from BZE Scan", () => {
    it("reads the block's time from blocks/{height} and keeps it: a second ask is a cache hit", async () => {
        const get = blockAt({1500: "2026-11-28T09:00:00Z"});
        const reads = createCloseTimes(get, noDetail);
        expect(await reads.blockTime(1500)).toBe("2026-11-28T09:00:00Z");
        expect(await reads.blockTime(1500)).toBe("2026-11-28T09:00:00Z");
        expect(get).toHaveBeenCalledTimes(1);
        expect(get).toHaveBeenCalledWith("blocks/1500", []);
    });

    it("shares a read in flight", async () => {
        const get = blockAt({1500: "2026-11-28T09:00:00Z"});
        const reads = createCloseTimes(get, noDetail);
        await Promise.all([reads.blockTime(1500), reads.blockTime(1500)]);
        expect(get).toHaveBeenCalledTimes(1);
    });

    it("Scan unreachable, a block not indexed or an unreadable answer is null, never thrown, and asked again next time", async () => {
        const get = vi.fn<ScanGetter>()
            .mockRejectedValueOnce(new Error("offline"))
            .mockResolvedValueOnce({status: 502, body: null})
            .mockResolvedValueOnce({status: 200, body: {height: 1500, time: "not a time"}})
            .mockResolvedValueOnce({status: 404, body: {}})
            .mockResolvedValueOnce({status: 200, body: {height: 1500, time: "2026-11-28T09:00:00Z"}});
        const reads = createCloseTimes(get, noDetail);
        for (let i = 0; i < 4; i++) expect(await reads.blockTime(1500)).toBeNull();
        expect(await reads.blockTime(1500)).toBe("2026-11-28T09:00:00Z");
        expect(get).toHaveBeenCalledTimes(5);
        expect(await reads.blockTime(0)).toBeNull();
        expect(get).toHaveBeenCalledTimes(5);
    });

    it("reads a cancel block from the proposal's own answer and keeps it; a failed read is asked again", async () => {
        const detail = vi.fn<DaoProposalScan["detail"]>()
            .mockRejectedValueOnce(new ScanUnavailableError("down"))
            .mockResolvedValue({cancelled_height: 300} as ScanProposalDetail);
        const reads = createCloseTimes(blockAt({}), {detail});
        expect(await reads.cancelledHeight("9")).toBeNull();
        expect(await reads.cancelledHeight("9")).toBe(300);
        expect(await reads.cancelledHeight("9")).toBe(300);
        expect(detail).toHaveBeenCalledTimes(2);
        expect(detail).toHaveBeenCalledWith("9");
    });
});

const reader = (times: Record<number, string>, cancels: Record<string, number> = {}) => {
    const reads = {
        blockTime: vi.fn<CloseTimes["blockTime"]>(async (h) => times[h] ?? null),
        cancelledHeight: vi.fn<CloseTimes["cancelledHeight"]>(async (id) => cancels[id] ?? null),
    };
    return reads;
};

describe("closeTimeOf: a proposal page's close time", () => {
    it("settled early: Scan's time of the settle, without reading a block", async () => {
        const reads = reader({});
        const p = {status: "EXECUTED" as const, outcome: outcome({settledHeight: 1500, settles: [attempt({})]})};
        expect(await closeTimeOf(reads, p)).toBe("2026-11-28T09:00:00Z");
        expect(reads.blockTime).not.toHaveBeenCalled();
    });

    it("a retried execution keeps the first settle's date; the retry's block is never read", async () => {
        const reads = reader({1700: "2026-12-02T10:00:00Z"});
        const settles = [attempt({status: "EXECUTION_FAILED", executed: false}), attempt({height: 1700, time: "2026-12-02T10:00:00Z", expeditedEarly: false})];
        const p = {status: "EXECUTED" as const, outcome: outcome({settledHeight: 1700, settles})};
        expect(await closeTimeOf(reads, p)).toBe("2026-11-28T09:00:00Z");
        expect(reads.blockTime).not.toHaveBeenCalled();
        // a first settle without its time reads the first settle's block, still not the retry's
        const untimed = {status: "EXECUTED" as const, outcome: outcome({settledHeight: 1700, settles: [attempt({time: null}), settles[1]]})};
        await closeTimeOf(reads, untimed);
        expect(reads.blockTime).toHaveBeenCalledWith(1500);
        expect(reads.blockTime).not.toHaveBeenCalledWith(1700);
    });

    it("an older Scan without the settles: the settle block's time", async () => {
        const reads = reader({1500: "2026-11-28T09:00:00Z"});
        expect(await closeTimeOf(reads, {status: "REJECTED", outcome: outcome({settledHeight: 1500})})).toBe("2026-11-28T09:00:00Z");
    });

    it("cancelled: the cancel block's time", async () => {
        const reads = reader({300: "2026-12-01T08:00:00Z"});
        expect(await closeTimeOf(reads, {status: "CANCELLED", outcome: outcome({cancelledHeight: 300})})).toBe("2026-12-01T08:00:00Z");
        expect(reads.blockTime).toHaveBeenCalledWith(300);
    });

    it("nothing while it votes, without Scan's outcome, or when the block cannot be read", async () => {
        const reads = reader({});
        expect(await closeTimeOf(reads, {status: "VOTING", outcome: outcome({settledHeight: 1500})})).toBeNull();
        expect(await closeTimeOf(reads, {status: "EXECUTED", outcome: null})).toBeNull();
        expect(await closeTimeOf(reads, {status: "CANCELLED", outcome: outcome({})})).toBeNull();
        expect(await closeTimeOf(reads, {status: "EXECUTED", outcome: outcome({settledHeight: 1500})})).toBeNull();
        expect(closeSourceOf({status: "CANCELLED", outcome: outcome({cancelledHeight: 300})})).toEqual({height: 300});
    });
});

describe("loadRowCloseTimes: the list's close times", () => {
    const row = (over: Partial<ProposalRow>): ProposalRow => ({
        id: "1", title: "T", status: "EXECUTED", proposer: "bze1p", votingEnd: "2026-12-01T12:00:00Z", expedited: false, tally: null, settledHeight: null, ...over,
    });

    it("a cancelled row reads the proposal's own answer for its cancel block, then that block's time", async () => {
        const reads = reader({300: "2026-11-27T08:00:00Z"}, {"7": 300});
        expect(await loadRowCloseTimes(reads, [row({id: "7", status: "CANCELLED"})])).toEqual({"7": "2026-11-27T08:00:00Z"});
        expect(reads.cancelledHeight).toHaveBeenCalledWith("7");
        expect(reads.blockTime).toHaveBeenCalledWith(300);
    });

    it("a cancelled row whose reads fail is left out (the cell then says just 'Cancelled')", async () => {
        expect(await loadRowCloseTimes(reader({}), [row({id: "7", status: "CANCELLED"})])).toEqual({});
        expect(await loadRowCloseTimes(reader({}, {"7": 300}), [row({id: "7", status: "CANCELLED"})])).toEqual({});
    });

    it("an expedited settled row reads its settle block; other rows read nothing", async () => {
        const reads = reader({1500: "2026-11-28T09:00:00Z"});
        const rows = [
            row({id: "1", expedited: true, settledHeight: 1500}),
            row({id: "2", settledHeight: 1600}),
            row({id: "3", status: "VOTING", expedited: true}),
            row({id: "4", status: "REJECTED", expedited: true, settledHeight: null}),
        ];
        expect(await loadRowCloseTimes(reads, rows)).toEqual({"1": "2026-11-28T09:00:00Z"});
        expect(reads.blockTime).toHaveBeenCalledTimes(1);
        expect(reads.cancelledHeight).not.toHaveBeenCalled();
        expect(rows.map(rowNeedsCloseTime)).toEqual([true, false, false, false]);
    });

    it("through the cached reader a page read again asks Scan nothing new", async () => {
        const get = blockAt({300: "2026-11-27T08:00:00Z"});
        const detail = vi.fn<DaoProposalScan["detail"]>(async () => ({cancelled_height: 300}) as ScanProposalDetail);
        const reads = createCloseTimes(get, {detail});
        const rows = [row({id: "7", status: "CANCELLED"})];
        await loadRowCloseTimes(reads, rows);
        expect(await loadRowCloseTimes(reads, rows)).toEqual({"7": "2026-11-27T08:00:00Z"});
        expect(detail).toHaveBeenCalledTimes(1);
        expect(get).toHaveBeenCalledTimes(1);
    });
});
