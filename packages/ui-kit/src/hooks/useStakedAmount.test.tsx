// @vitest-environment jsdom
import {describe, expect, it, vi} from "vitest";
import {act, renderHook, waitFor} from "@testing-library/react";
import type {StakedAmountQueries} from "../query/staked_amount";
import {useStakedAmount} from "./useStakedAmount";

const A = "factory/bze1creator/aaa";
const B = "factory/bze1creator/bbb";

const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => { resolve = r; });
    return {promise, resolve};
};

// Every chain read is a mock behind the injected queries.
const queries = (overrides: Partial<StakedAmountQueries> = {}): StakedAmountQueries => ({
    getDenomReward: vi.fn(async () => ({staked_amount: '100'})),
    getStakingRewards: vi.fn(async () => ({list: [{staking_denom: A, staked_amount: '5', payouts: 10, duration: 10}]})),
    ...overrides,
});

describe("useStakedAmount", () => {
    it("is loading, then returns the amount", async () => {
        const q = queries();
        const {result} = renderHook(() => useStakedAmount(A, q));

        expect(result.current.isLoading).toBe(true);
        expect(result.current.stakedAmount).toBeUndefined();
        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.stakedAmount?.total.toString()).toBe('105');
        expect(result.current.hasError).toBe(false);
        expect(q.getDenomReward).toHaveBeenCalledWith(A);
    });

    it("reports hasError when the DR cannot be read", async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const q = queries({getDenomReward: vi.fn(async () => { throw new Error('node down'); })});
        const {result} = renderHook(() => useStakedAmount(A, q));

        await waitFor(() => expect(result.current.hasError).toBe(true));
        expect(result.current.isLoading).toBe(false);
        expect(result.current.stakedAmount).toBeUndefined();
    });

    it("drops a late answer for the previous denom", async () => {
        const lateA = deferred<{ staked_amount: string }>();
        const q = queries({
            getDenomReward: vi.fn((denom: string) => (denom === A ? lateA.promise : Promise.resolve({staked_amount: '7'}))),
            getStakingRewards: vi.fn(async () => ({list: []})),
        });
        const {result, rerender} = renderHook(({denom}) => useStakedAmount(denom, q), {initialProps: {denom: A}});

        rerender({denom: B});
        await waitFor(() => expect(result.current.stakedAmount?.total.toString()).toBe('7'));

        await act(async () => { lateA.resolve({staked_amount: '999'}); await lateA.promise; });
        expect(result.current.stakedAmount?.total.toString()).toBe('7');
        expect(result.current.isLoading).toBe(false);
    });

    it("reload reads the amount again", async () => {
        let staked = '100';
        const q = queries({
            getDenomReward: vi.fn(async () => ({staked_amount: staked})),
            getStakingRewards: vi.fn(async () => ({list: []})),
        });
        const {result} = renderHook(() => useStakedAmount(A, q));
        await waitFor(() => expect(result.current.stakedAmount?.total.toString()).toBe('100'));

        staked = '250';
        await act(async () => { await result.current.reload(); });
        expect(result.current.stakedAmount?.total.toString()).toBe('250');
        expect(q.getDenomReward).toHaveBeenCalledTimes(2);
    });

    it("a failed reload keeps the amount already shown", async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        let fail = false;
        const q = queries({
            getDenomReward: vi.fn(async () => {
                if (fail) throw new Error('node down');
                return {staked_amount: '100'};
            }),
            getStakingRewards: vi.fn(async () => ({list: []})),
        });
        const {result} = renderHook(() => useStakedAmount(A, q));
        await waitFor(() => expect(result.current.stakedAmount?.total.toString()).toBe('100'));

        fail = true;
        await act(async () => { await result.current.reload(); });
        expect(result.current.stakedAmount?.total.toString()).toBe('100');
        expect(result.current.hasError).toBe(true);
        expect(result.current.isLoading).toBe(false);
    });
});
