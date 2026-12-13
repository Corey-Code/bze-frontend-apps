import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

import {addDebounce, cancelDebounce} from "./debounce";

// The debounce keeps its timers in module state: each test uses its own name.
describe("addDebounce", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe("without maxWait (unchanged trailing debounce)", () => {
        it("runs once, delay ms after the last call", () => {
            const callback = vi.fn();
            addDebounce("plain-once", 1000, callback);
            vi.advanceTimersByTime(600);
            addDebounce("plain-once", 1000, callback);
            vi.advanceTimersByTime(999);
            expect(callback).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1);
            expect(callback).toHaveBeenCalledTimes(1);
        });

        it("never runs while a steady stream of calls keeps coming", () => {
            const callback = vi.fn();
            for (let i = 0; i < 50; i++) {
                addDebounce("plain-stream", 1000, callback);
                vi.advanceTimersByTime(500);
            }
            expect(callback).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1000);
            expect(callback).toHaveBeenCalledTimes(1);
        });

        it("is dropped by cancelDebounce", () => {
            const callback = vi.fn();
            addDebounce("plain-cancel", 1000, callback);
            cancelDebounce("plain-cancel");
            vi.advanceTimersByTime(5000);
            expect(callback).not.toHaveBeenCalled();
        });
    });

    describe("with maxWait", () => {
        it("runs once after the quiet period when the calls stop early", () => {
            const callback = vi.fn();
            addDebounce("max-quiet", 2000, callback, {maxWait: 10_000});
            vi.advanceTimersByTime(500);
            addDebounce("max-quiet", 2000, callback, {maxWait: 10_000});
            vi.advanceTimersByTime(1999);
            expect(callback).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1);
            expect(callback).toHaveBeenCalledTimes(1);
            vi.advanceTimersByTime(20_000);
            expect(callback).toHaveBeenCalledTimes(1);
        });

        it("runs at most every maxWait under a steady stream, and at least that often", () => {
            const callback = vi.fn();
            // A call every second for 30 s: the 2 s quiet period never comes.
            for (let i = 0; i < 30; i++) {
                addDebounce("max-stream", 2000, callback, {maxWait: 10_000});
                vi.advanceTimersByTime(1000);
            }
            // Fired at 10 s, 20 s and 30 s (the last call's cap), nothing in between.
            expect(callback).toHaveBeenCalledTimes(3);
            vi.advanceTimersByTime(20_000);
            expect(callback).toHaveBeenCalledTimes(3);
        });

        it("fires exactly maxWait after the first call of the burst", () => {
            const callback = vi.fn();
            addDebounce("max-exact", 2000, callback, {maxWait: 5000});
            for (let i = 0; i < 4; i++) {
                vi.advanceTimersByTime(1000);
                addDebounce("max-exact", 2000, callback, {maxWait: 5000});
            }
            // 4 s since the first call: the cap is 1 s away, sooner than the 2 s quiet period.
            vi.advanceTimersByTime(999);
            expect(callback).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1);
            expect(callback).toHaveBeenCalledTimes(1);
        });

        it("starts a new burst after cancelDebounce", () => {
            const callback = vi.fn();
            // A burst kept open for 4 s (a call every second), so its cap is 1 s away.
            for (let i = 0; i < 4; i++) {
                addDebounce("max-cancel", 2000, callback, {maxWait: 5000});
                vi.advanceTimersByTime(1000);
            }
            expect(callback).not.toHaveBeenCalled();
            cancelDebounce("max-cancel");
            addDebounce("max-cancel", 2000, callback, {maxWait: 5000});
            vi.advanceTimersByTime(1999);
            expect(callback).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1);
            expect(callback).toHaveBeenCalledTimes(1);
        });
    });
});
