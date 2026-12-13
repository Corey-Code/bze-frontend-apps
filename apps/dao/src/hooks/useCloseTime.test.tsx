import {describe, expect, it, vi} from "vitest";
import {renderHook, waitFor} from "@testing-library/react";
import type {CloseTimes} from "@/lib/close-times";
import type {ProposalModel, ScanOutcome, SettleAttempt} from "@/lib/proposal-model";
import {useCloseTime} from "./useCloseTime";

const outcome = (over: Partial<ScanOutcome>): ScanOutcome => ({
    settledHeight: null, settledTxHash: null, executed: null, executionError: null, expeditedEarly: null, depositRefunded: null,
    depositDestination: null, cancelledHeight: null, cleanedHeight: null, votesCount: 0, weightDenom: null, submitTxHash: null, ...over,
});
const attempt = (over: Partial<SettleAttempt>): SettleAttempt => ({
    height: 1500, txHash: "AB", time: "2026-11-28T09:00:00Z", status: "EXECUTED", executed: true, executionError: null, expeditedEarly: true, ...over,
});
const reads = (times: Record<number, string>) => ({
    blockTime: vi.fn<CloseTimes["blockTime"]>(async (h) => times[h] ?? null),
    closeSource: vi.fn<CloseTimes["closeSource"]>(async () => null),
});
type Model = Pick<ProposalModel, "id" | "status" | "outcome">;
const run = (r: CloseTimes | undefined, model: Model) => renderHook(() => useCloseTime(r, model));

describe("useCloseTime: when a finished proposal really closed", () => {
    it("settled early: Scan's time of the settle, without reading a block", () => {
        const r = reads({});
        const {result} = run(r, {id: "1", status: "EXECUTED", outcome: outcome({settledHeight: 1500, settles: [attempt({})]})});
        expect(result.current).toBe("2026-11-28T09:00:00Z");
        expect(r.blockTime).not.toHaveBeenCalled();
    });

    it("a retried execution keeps the first settle's date; the retry's block is never read", async () => {
        const r = reads({1500: "2026-11-28T09:00:00Z", 1700: "2026-12-02T10:00:00Z"});
        const retry = attempt({height: 1700, time: "2026-12-02T10:00:00Z", expeditedEarly: false});
        expect(run(r, {id: "1", status: "EXECUTED", outcome: outcome({settledHeight: 1700, settles: [attempt({status: "EXECUTION_FAILED"}), retry]})}).result.current)
            .toBe("2026-11-28T09:00:00Z");
        // a first settle without its time reads the first settle's block, still not the retry's
        const {result} = run(r, {id: "2", status: "EXECUTED", outcome: outcome({settledHeight: 1700, settles: [attempt({time: null}), retry]})});
        await waitFor(() => expect(result.current).toBe("2026-11-28T09:00:00Z"));
        expect(r.blockTime).toHaveBeenCalledWith(1500);
        expect(r.blockTime).not.toHaveBeenCalledWith(1700);
    });

    it("an older Scan without the settles, and a cancel: the block's time", async () => {
        const r = reads({1500: "2026-11-28T09:00:00Z", 300: "2026-12-01T08:00:00Z"});
        const settled = run(r, {id: "1", status: "REJECTED", outcome: outcome({settledHeight: 1500})});
        await waitFor(() => expect(settled.result.current).toBe("2026-11-28T09:00:00Z"));
        const cancelled = run(r, {id: "2", status: "CANCELLED", outcome: outcome({cancelledHeight: 300})});
        await waitFor(() => expect(cancelled.result.current).toBe("2026-12-01T08:00:00Z"));
    });

    it("nothing while it votes, without the reads, or when Scan cannot say (no crash)", async () => {
        const r = reads({});
        expect(run(r, {id: "1", status: "VOTING", outcome: outcome({settledHeight: 1500})}).result.current).toBeNull();
        expect(run(undefined, {id: "1", status: "CANCELLED", outcome: outcome({cancelledHeight: 300})}).result.current).toBeNull();
        const {result} = run(r, {id: "1", status: "CANCELLED", outcome: outcome({cancelledHeight: 300})});
        await waitFor(() => expect(r.blockTime).toHaveBeenCalledWith(300));
        expect(result.current).toBeNull();
    });
});
