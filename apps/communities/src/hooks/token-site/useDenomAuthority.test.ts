import {beforeEach, describe, expect, it, vi} from "vitest";
import {act, renderHook, waitFor} from "@testing-library/react";
import {forbidNetwork} from "@bze/vitest-preset/no-network";

const getFactoryDenomAuthority = vi.fn();
vi.mock("@bze/bze-ui-kit", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@bze/bze-ui-kit")>()),
    getFactoryDenomAuthority: (denom: string) => getFactoryDenomAuthority(denom),
}));

import {useDenomAuthority} from "./useDenomAuthority";

forbidNetwork();

const OLD = "factory/bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l/old";
const NEW = "factory/bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l/new";
const ADMIN = "bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l";

/** A promise with its resolve handed out, to answer in the order a test picks. */
function deferred<T>() {
    let resolve: (value: T) => void = () => {};
    const promise = new Promise<T>((r) => { resolve = r; });
    return {promise, resolve};
}

describe("useDenomAuthority", () => {
    beforeEach(() => {
        getFactoryDenomAuthority.mockReset();
    });

    it("is undefined while loading, then gives the chain's admin and minting flag", async () => {
        const answer = deferred<unknown>();
        getFactoryDenomAuthority.mockReturnValue(answer.promise);
        const {result} = renderHook(() => useDenomAuthority(OLD));

        expect(result.current).toBeUndefined();
        await act(async () => answer.resolve({admin: ADMIN, mintable: false, mintableKnown: true}));
        expect(result.current).toEqual({denom: OLD, admin: ADMIN, mintable: false});
    });

    it("gives an authority without an admin when the node didn't answer", async () => {
        getFactoryDenomAuthority.mockResolvedValue(undefined);
        const {result} = renderHook(() => useDenomAuthority(OLD));

        await waitFor(() => expect(result.current).toEqual({denom: OLD, admin: undefined, mintable: undefined}));
    });

    it("ignores a late answer for the denom it showed before", async () => {
        const oldAnswer = deferred<unknown>();
        const newAnswer = deferred<unknown>();
        getFactoryDenomAuthority.mockImplementation((denom: string) => (denom === OLD ? oldAnswer.promise : newAnswer.promise));
        const {result, rerender} = renderHook(({denom}) => useDenomAuthority(denom), {initialProps: {denom: OLD}});

        rerender({denom: NEW});
        await act(async () => newAnswer.resolve({admin: "", mintable: false, mintableKnown: true}));
        await act(async () => oldAnswer.resolve({admin: ADMIN, mintable: true, mintableKnown: true}));

        expect(result.current).toEqual({denom: NEW, admin: "", mintable: false});
    });

    it("asks nothing for an empty denom", () => {
        const {result} = renderHook(() => useDenomAuthority(""));

        expect(result.current).toBeUndefined();
        expect(getFactoryDenomAuthority).not.toHaveBeenCalled();
    });
});
