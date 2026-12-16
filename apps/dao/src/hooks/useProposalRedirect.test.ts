import {describe, expect, it, vi} from "vitest";
import {renderHook} from "@testing-library/react";
import {useProposalRedirect} from "./useProposalRedirect";
import type {SubmitState} from "./useProposalSubmit";

const run = (state: SubmitState) => {
    const push = vi.fn();
    renderHook(() => useProposalRedirect(state, push));
    return push;
};

describe("useProposalRedirect", () => {
    it("lands on the new proposal once it is created", () => {
        expect(run({phase: "done", hash: "AB", proposalId: "31"})).toHaveBeenCalledWith("/proposal/31");
    });

    it("a proposal whose id could not be read stays put", () => {
        expect(run({phase: "done", hash: "AB", proposalId: null})).not.toHaveBeenCalled();
    });

    it.each<SubmitState>([
        {phase: "idle"},
        {phase: "working"},
        {phase: "failed", message: "no"},
        {phase: "unconfirmed", message: "later", hash: "AB"},
    ])("%j goes nowhere", (state) => {
        expect(run(state)).not.toHaveBeenCalled();
    });
});
