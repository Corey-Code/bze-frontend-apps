import {describe, expect, it, vi} from "vitest";
import {closeSourceOf, createCloseTimes, loadRowCloseTimes, rowNeedsCloseTime, type CloseSource, type CloseTimes} from "./close-times";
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

    it("reads where a proposal closed from its own answer and keeps it; a failed read is asked again", async () => {
        const detail = vi.fn<DaoProposalScan["detail"]>()
            .mockRejectedValueOnce(new ScanUnavailableError("down"))
            .mockResolvedValue({status: "cancelled", cancelled_height: 300} as ScanProposalDetail);
        const reads = createCloseTimes(blockAt({}), {detail});
        expect(await reads.closeSource("9")).toBeNull();
        expect(await reads.closeSource("9")).toEqual({height: 300});
        expect(await reads.closeSource("9")).toEqual({height: 300});
        expect(detail).toHaveBeenCalledTimes(2);
        expect(detail).toHaveBeenCalledWith("9");
    });

    it("a settled proposal's own answer: the first settle (its time, else its block), else the settle block of an older Scan", async () => {
        const answer = (over: Partial<ScanProposalDetail>) => createCloseTimes(blockAt({}), {detail: vi.fn(async () => ({status: "executed", settled_height: 2000, ...over}) as ScanProposalDetail)});
        const settle = (height: number, time: string) => ({height, tx_hash: null, time, status: "execution_failed", executed: false, execution_error: null, expedited_early: true});
        expect(await answer({settles: [settle(1980, "2026-11-28T09:00:00Z"), settle(2000, "2026-12-02T10:00:00Z")]}).closeSource("1")).toEqual({time: "2026-11-28T09:00:00Z"});
        expect(await answer({settles: [settle(1980, ""), settle(2000, "2026-12-02T10:00:00Z")]}).closeSource("1")).toEqual({height: 1980});
        expect(await answer({}).closeSource("1")).toEqual({height: 2000});
        expect(await answer({status: "voting"}).closeSource("1")).toBeNull();
    });
});

describe("closeSourceOf", () => {
    it("the first settle's time, else its block (never the retry's), else an older Scan's settle block, else the cancel block", () => {
        const settles = [attempt({status: "EXECUTION_FAILED", executed: false}), attempt({height: 1700, time: "2026-12-02T10:00:00Z"})];
        expect(closeSourceOf({status: "EXECUTED", outcome: outcome({settledHeight: 1700, settles})})).toEqual({time: "2026-11-28T09:00:00Z"});
        expect(closeSourceOf({status: "EXECUTED", outcome: outcome({settledHeight: 1700, settles: [attempt({time: null}), settles[1]]})})).toEqual({height: 1500});
        expect(closeSourceOf({status: "REJECTED", outcome: outcome({settledHeight: 1500})})).toEqual({height: 1500});
        expect(closeSourceOf({status: "CANCELLED", outcome: outcome({cancelledHeight: 300})})).toEqual({height: 300});
    });

    it("nothing while it votes, without Scan's outcome, or when Scan has no block", () => {
        expect(closeSourceOf({status: "VOTING", outcome: outcome({settledHeight: 1500})})).toBeNull();
        expect(closeSourceOf({status: "EXECUTED", outcome: null})).toBeNull();
        expect(closeSourceOf({status: "CANCELLED", outcome: outcome({})})).toBeNull();
        expect(closeSourceOf({status: "EXECUTED", outcome: outcome({})})).toBeNull();
    });
});

const reader = (times: Record<number, string>, sources: Record<string, CloseSource> = {}) => ({
    blockTime: vi.fn<CloseTimes["blockTime"]>(async (h) => times[h] ?? null),
    closeSource: vi.fn<CloseTimes["closeSource"]>(async (id) => sources[id] ?? null),
});

describe("loadRowCloseTimes: the list's close times", () => {
    const row = (over: Partial<ProposalRow>): ProposalRow => ({
        id: "1", title: "T", status: "EXECUTED", proposer: "bze1p", votingEnd: "2026-12-01T12:00:00Z", expedited: false, tally: null, settledHeight: null, ...over,
    });

    it("a cancelled row reads the proposal's own answer for its cancel block, then that block's time", async () => {
        const reads = reader({300: "2026-11-27T08:00:00Z"}, {"7": {height: 300}});
        expect(await loadRowCloseTimes(reads, [row({id: "7", status: "CANCELLED"})])).toEqual({"7": "2026-11-27T08:00:00Z"});
        expect(reads.closeSource).toHaveBeenCalledWith("7");
        expect(reads.blockTime).toHaveBeenCalledWith(300);
    });

    it("a row whose reads fail is left out (a cancelled cell then says just 'Cancelled')", async () => {
        expect(await loadRowCloseTimes(reader({}), [row({id: "7", status: "CANCELLED"})])).toEqual({});
        expect(await loadRowCloseTimes(reader({}, {"7": {height: 300}}), [row({id: "7", status: "CANCELLED"})])).toEqual({});
    });

    it("an expedited settled row after a retry is dated by its first settle, never by the list's settled_height (the retry's)", async () => {
        const get = blockAt({1980: "2026-11-28T09:00:00Z", 2000: "2026-12-02T10:00:00Z"});
        const settle = (height: number) => ({height, tx_hash: null, time: "", status: "execution_failed", executed: false, execution_error: null, expedited_early: true});
        const detail = vi.fn<DaoProposalScan["detail"]>(async () => ({status: "executed", settled_height: 2000, settles: [settle(1980), settle(2000)]}) as unknown as ScanProposalDetail);
        const reads = createCloseTimes(get, {detail});
        expect(await loadRowCloseTimes(reads, [row({id: "1", expedited: true, settledHeight: 2000})])).toEqual({"1": "2026-11-28T09:00:00Z"});
        expect(get).toHaveBeenCalledWith("blocks/1980", []);
        expect(get).not.toHaveBeenCalledWith("blocks/2000", []);
    });

    it("a settle time from the answer needs no block read; rows that need no close time read nothing", async () => {
        const reads = reader({}, {"1": {time: "2026-11-28T09:00:00Z"}});
        const rows = [
            row({id: "1", expedited: true, settledHeight: 1500}),
            row({id: "2", settledHeight: 1600}),
            row({id: "3", status: "VOTING", expedited: true}),
            row({id: "4", status: "REJECTED", expedited: true, settledHeight: null}),
        ];
        expect(await loadRowCloseTimes(reads, rows)).toEqual({"1": "2026-11-28T09:00:00Z"});
        expect(reads.blockTime).not.toHaveBeenCalled();
        expect(reads.closeSource).toHaveBeenCalledTimes(1);
        expect(rows.map(rowNeedsCloseTime)).toEqual([true, false, false, false]);
    });

    it("through the cached reader a page read again asks Scan nothing new", async () => {
        const get = blockAt({300: "2026-11-27T08:00:00Z"});
        const detail = vi.fn<DaoProposalScan["detail"]>(async () => ({status: "cancelled", cancelled_height: 300}) as ScanProposalDetail);
        const reads = createCloseTimes(get, {detail});
        const rows = [row({id: "7", status: "CANCELLED"})];
        await loadRowCloseTimes(reads, rows);
        expect(await loadRowCloseTimes(reads, rows)).toEqual({"7": "2026-11-27T08:00:00Z"});
        expect(detail).toHaveBeenCalledTimes(1);
        expect(get).toHaveBeenCalledTimes(1);
    });
});
