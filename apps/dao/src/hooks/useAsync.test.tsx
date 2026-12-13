import {describe, expect, it} from "vitest";
import {act, renderHook, waitFor} from "@testing-library/react";
import {useAsync} from "./useAsync";

/** A promise the test settles by hand. */
function deferred<T>() {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return {promise, resolve, reject};
}

describe("useAsync", () => {
    it("a reread runs the loader again for the same key and keeps what is shown until the new answer", async () => {
        const answers = [deferred<string>(), deferred<string>()];
        let call = 0;
        const {result, rerender} = renderHook(({reread}) => useAsync("k", () => answers[call++].promise, reread), {initialProps: {reread: 0}});
        expect(result.current.loading).toBe(true);
        await act(async () => answers[0].resolve("first"));
        expect(result.current).toEqual({data: "first", error: undefined, loading: false});

        rerender({reread: 1});
        expect(call).toBe(2);
        // the re-read is pending: no loading state, the old value stays
        expect(result.current).toEqual({data: "first", error: undefined, loading: false});
        await act(async () => answers[1].resolve("second"));
        await waitFor(() => expect(result.current.data).toBe("second"));
    });

    it("a failed reread keeps the value already shown and sets no error", async () => {
        const answers = [deferred<string>(), deferred<string>()];
        let call = 0;
        const {result, rerender} = renderHook(({reread}) => useAsync("k", () => answers[call++].promise, reread), {initialProps: {reread: 0}});
        await act(async () => answers[0].resolve("first"));
        rerender({reread: 1});
        await act(async () => answers[1].reject(new Error("down")));
        expect(result.current).toEqual({data: "first", error: undefined, loading: false});
    });

    it("a new key still starts from loading and never shows the old key's value", async () => {
        const answers = [deferred<string>(), deferred<string>()];
        let call = 0;
        const {result, rerender} = renderHook(({key}) => useAsync(key, () => answers[call++].promise), {initialProps: {key: "a"}});
        await act(async () => answers[0].resolve("a-value"));
        rerender({key: "b"});
        expect(result.current).toEqual({data: undefined, error: undefined, loading: true});
        await act(async () => answers[1].reject(new Error("down")));
        expect(result.current.error).toBeInstanceOf(Error);
        expect(result.current.loading).toBe(false);
    });
});
