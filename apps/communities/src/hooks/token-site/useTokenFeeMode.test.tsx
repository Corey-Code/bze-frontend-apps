import {beforeEach, describe, expect, it, vi} from "vitest";
import {act, renderHook} from "@testing-library/react";
import {forbidNetwork} from "@bze/vitest-preset/no-network";

const T = "factory/bze1owner/upage";
const OTHER = "factory/bze1owner/uother";

let feeTokens = {isLoading: false, eligible: new Set<string>([T])};
// What the page asks the ui-kit to pay fees in (usePageFeeDenom); the saved setting is never offered to the hook.
const usePageFeeDenom = vi.fn();
const updatePreferredFeeDenom = vi.fn();
vi.mock("@bze/bze-ui-kit", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@bze/bze-ui-kit")>()),
    useFeeTokens: () => ({
        isLoading: feeTokens.isLoading,
        nativeDenom: "ubze",
        isValidFeeDenom: (denom: string) => denom === "ubze" || feeTokens.eligible.has(denom),
    }),
    useSettings: () => ({feeDenom: "uusdc", updatePreferredFeeDenom}),
    usePageFeeDenom: (denom?: string) => usePageFeeDenom(denom),
}));

import {useTokenFeeMode} from "./useTokenFeeMode";

forbidNetwork();

const renderMode = (denom = T) => renderHook(({denom: current}) => useTokenFeeMode(current), {initialProps: {denom}});
const lastOverride = () => usePageFeeDenom.mock.calls.at(-1)?.[0];

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    feeTokens = {isLoading: false, eligible: new Set([T])};
});

describe("useTokenFeeMode", () => {
    it("pays network fees in an eligible token by default, as a page-only override", () => {
        const {result} = renderMode();

        expect(result.current).toMatchObject({eligible: true, needsBze: false, optOut: false, feeDenom: T});
        expect(lastOverride()).toBe(T);
        expect(updatePreferredFeeDenom).not.toHaveBeenCalled();
    });

    it("pays in BZE for a token that can't pay fees, and says it needs BZE", () => {
        const {result} = renderMode(OTHER);

        expect(result.current).toMatchObject({eligible: false, needsBze: true, feeDenom: "ubze"});
        expect(lastOverride()).toBe("ubze");
        expect(updatePreferredFeeDenom).not.toHaveBeenCalled();
    });

    it("decides nothing while the fee tokens load", () => {
        feeTokens = {isLoading: true, eligible: new Set()};
        const {result} = renderMode();

        expect(result.current).toMatchObject({isLoading: true, eligible: false, needsBze: false});
        expect(lastOverride()).toBeUndefined();
    });

    it("pays in BZE once opted out, and remembers it for that token only", () => {
        const {result, rerender} = renderMode();

        act(() => result.current.setOptOut(true));
        expect(result.current).toMatchObject({optOut: true, feeDenom: "ubze"});
        expect(lastOverride()).toBe("ubze");

        feeTokens = {isLoading: false, eligible: new Set([T, OTHER])};
        rerender({denom: OTHER});
        expect(result.current).toMatchObject({optOut: false, feeDenom: OTHER});
        expect(lastOverride()).toBe(OTHER);

        rerender({denom: T});
        expect(result.current).toMatchObject({optOut: true, feeDenom: "ubze"});

        act(() => result.current.setOptOut(false));
        expect(lastOverride()).toBe(T);
    });

    it("re-applies when eligibility flips", () => {
        const {result, rerender} = renderMode();
        expect(lastOverride()).toBe(T);

        feeTokens = {isLoading: false, eligible: new Set()};
        rerender({denom: T});
        expect(result.current).toMatchObject({eligible: false, needsBze: true, feeDenom: "ubze"});
        expect(lastOverride()).toBe("ubze");

        feeTokens = {isLoading: false, eligible: new Set([T])};
        rerender({denom: T});
        expect(lastOverride()).toBe(T);
    });

    it("never writes the viewer's saved fee token, whatever the page does", () => {
        const {result, unmount} = renderMode();
        act(() => result.current.setOptOut(true));
        act(() => result.current.setOptOut(false));
        unmount();

        expect(updatePreferredFeeDenom).not.toHaveBeenCalled();
    });
});
