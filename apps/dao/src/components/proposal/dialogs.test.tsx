import {beforeEach, describe, expect, it, vi} from "vitest";
import {render, screen, waitFor, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import {useState} from "react";
import type {DaoBallot, DaoParams} from "@bze/bze-ui-kit";

const txMock = vi.hoisted(() => vi.fn());

vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...(await importActual<typeof import("@bze/bze-ui-kit")>()),
    useSDKTx: () => ({tx: txMock, progressTrack: ""}),
    useTxFeeDenom: () => ({denom: "ubze", nativeDenom: "ubze", isNative: true, isLoading: false}),
    useBalance: (denom: string) => ({balance: {denom, amount: new BigNumber(1000)}, isLoading: false, hasAmount: () => true}),
}));

import {useProposalActions, type ProposalDialog} from "./actions-slot";
import {ProposalDialogs} from "./dialogs";
import type {AsyncValue} from "@/hooks/useAsync";
import {modelFromChain} from "@/lib/proposal-model";
import type {MyVote, ProposalDeps, ProposalPageData} from "@/lib/proposal-loader";
import {PROPOSAL, RESPONSE, SCAN} from "@/test/proposal-fixtures";

const ME = "bze1me";
const NOW = Date.parse("2026-11-26T12:00:00Z");
const PARAMS = {min_expedite_delay: "86400s", cleanup_batch_size: "100"} as DaoParams;
const PAY = {"@type": "/cosmos.bank.v1beta1.MsgSend", from_address: "bze1dao", to_address: "bze1desk", amount: [{denom: "ubze", amount: "80000000"}]};

const dataOf = (over: Parameters<typeof modelFromChain>[0], scan: Parameters<typeof modelFromChain>[1] = null): ProposalPageData => ({
    model: modelFromChain(over, scan, "Club", "DAO_TYPE_STATIC_LIST"),
    dao: {ok: true, value: null}, params: {ok: true, value: PARAMS}, scanDetail: null, scanFailed: false, weightDenom: null,
});
const withStatus = (status: typeof PROPOSAL.status, over: Partial<typeof RESPONSE> = {}) =>
    dataOf({...RESPONSE, ...over, proposal: {...PROPOSAL, msgs: [PAY], status}}, {...SCAN, status: status.toLowerCase(), executed: status === "EXECUTED", execution_error: status === "EXECUTION_FAILED" ? "message failed" : null});

const voting = dataOf(RESPONSE);
const ended = dataOf({...RESPONSE, voting_ended: true, proposal: {...PROPOSAL, msgs: [PAY]}});
const expedited = dataOf({...RESPONSE, proposal: {...PROPOSAL, msgs: [PAY], expedited: true, yes: "690", no: "0", abstain: "0"}});
const failed = withStatus("EXECUTION_FAILED", {retry_deadline: "1830000000"});
// the retry window closed before NOW: Mark expired
const pastWindow = withStatus("EXECUTION_FAILED", {retry_deadline: "1790000000"});
const executed = withStatus("EXECUTED");
const rejected = dataOf({...RESPONSE, proposal: {...PROPOSAL, status: "REJECTED"}});

const ballot = (option: DaoBallot["option"]): DaoBallot => ({proposal_id: "7", voter: ME, option, weight: "1", shares: []});
const mineOf = (b: DaoBallot | null, weight = "1"): AsyncValue<MyVote> => ({data: {ballot: b, eligibleWeight: weight, currentWeight: weight, notCounted: []}, error: undefined, loading: false});

interface State {data: ProposalPageData; mine: AsyncValue<MyVote>}

/**
 * The dialogs on one flow, with a page that changes after the transaction as the real one does: `refresh` swaps
 * in the proposal (and ballot) as the chain answers after it.
 */
function Harness({before, after, wallet, getProposal}: {before: State; after: State; wallet: string; getProposal?: () => Promise<unknown>}) {
    const [page, setPage] = useState(before);
    const actions = useProposalActions({
        deps: {chain: {getProposal: getProposal ?? (async () => RESPONSE)}} as unknown as ProposalDeps,
        data: page.data,
        wallet,
        nowMs: NOW,
        mine: page.mine,
        refresh: async () => { setPage(after); return "ok"; },
        fingerprint: () => "same",
        lookupTx: async () => "notfound",
    });
    const opener = (dialog: ProposalDialog, id: string) => (
        <button type="button" data-testid={id} onClick={() => actions.open(dialog)}>{id}</button>
    );
    return (
        <>
            {opener({kind: "vote", option: "YES"}, "open-vote")}
            {opener({kind: "vote-settle"}, "open-vote-settle")}
            {opener({kind: "settle"}, "open-settle")}
            {opener({kind: "cancel"}, "open-cancel")}
            {opener({kind: "cleanup"}, "open-cleanup")}
            <ProposalDialogs actions={actions} model={page.data.model} effects={[]} mine={page.mine} formatWeight={(a) => `${a} votes`} formatCoin={(c) => `${c.amount} ${c.denom}`} nowMs={NOW} />
        </>
    );
}

function renderDialogs(before: ProposalPageData, after: ProposalPageData, over: {wallet?: string; mineBefore?: AsyncValue<MyVote>; mineAfter?: AsyncValue<MyVote>; getProposal?: () => Promise<unknown>} = {}) {
    return render(
        <ChakraProvider value={defaultSystem}>
            <Harness
                before={{data: before, mine: over.mineBefore ?? mineOf(null)}}
                after={{data: after, mine: over.mineAfter ?? over.mineBefore ?? mineOf(null)}}
                wallet={over.wallet ?? ME}
                getProposal={over.getProposal}
            />
        </ChakraProvider>,
    );
}

const confirmed = () => { txMock.mockImplementation(async (_msgs, o) => { o.onBroadcast("H1"); o.onSuccess({height: 5, txhash: "H1", code: 0}); return true; }); };

/** The dialog's title and the line under it. */
const titleOf = (kind: string) => {
    const heading = within(screen.getByTestId(`dialog-${kind}`)).getByRole("heading");
    return {title: heading.textContent ?? "", sub: heading.nextElementSibling?.textContent ?? ""};
};

beforeEach(() => {
    txMock.mockReset();
});

describe("the dialog keeps the title it opened with", () => {
    it("a first vote stays 'Vote on this proposal' after the ballot is read back, not 'Change your vote'", async () => {
        confirmed();
        renderDialogs(voting, voting, {mineBefore: mineOf(null), mineAfter: mineOf(ballot("YES"))});
        await userEvent.click(screen.getByTestId("open-vote"));
        expect(titleOf("vote")).toEqual({title: "Vote on this proposal", sub: "#7 · Fund the festival"});
        await userEvent.click(screen.getByTestId("vote-confirm"));
        await waitFor(() => expect(screen.getByTestId("action-sent")).toHaveTextContent("Your vote is recorded."));
        expect(titleOf("vote")).toEqual({title: "Vote on this proposal", sub: "#7 · Fund the festival"});
    });

    it("a revote stays 'Change your vote'", async () => {
        confirmed();
        renderDialogs(voting, voting, {mineBefore: mineOf(ballot("YES")), mineAfter: mineOf(ballot("NO"))});
        await userEvent.click(screen.getByTestId("open-vote"));
        expect(titleOf("vote").title).toBe("Change your vote");
        await userEvent.click(screen.getByTestId("dialog-option-no"));
        await userEvent.click(screen.getByTestId("vote-confirm"));
        await waitFor(() => expect(screen.getByTestId("action-sent")).toBeInTheDocument());
        expect(titleOf("vote").title).toBe("Change your vote");
    });

    it("vote and settle stays 'Vote yes and settle now?' once it executed", async () => {
        confirmed();
        renderDialogs(expedited, executed, {mineBefore: mineOf(null, "11"), mineAfter: mineOf(ballot("YES"), "11")});
        await userEvent.click(screen.getByTestId("open-vote-settle"));
        expect(titleOf("vote-settle")).toEqual({title: "Vote yes and settle now?", sub: "#7 · Fund the festival"});
        await userEvent.click(screen.getByTestId("vote-and-settle-confirm"));
        await waitFor(() => expect(screen.getByTestId("action-sent")).toHaveTextContent("Settled: the proposal passed and its actions ran."));
        expect(titleOf("vote-settle")).toEqual({title: "Vote yes and settle now?", sub: "#7 · Fund the festival"});
    });

    it("'Only vote yes' turns the vote-and-settle dialog into the vote's as soon as it is sent, and it stays so", async () => {
        let finish: (sent: boolean) => void = () => {};
        txMock.mockImplementation((_msgs, o) => new Promise<boolean>((resolve) => { finish = (sent) => { o.onBroadcast("H2"); o.onSuccess({height: 5, txhash: "H2", code: 0}); resolve(sent); }; }));
        renderDialogs(expedited, expedited, {mineBefore: mineOf(null, "11"), mineAfter: mineOf(ballot("YES"), "11")});
        await userEvent.click(screen.getByTestId("open-vote-settle"));
        expect(titleOf("vote-settle").title).toBe("Vote yes and settle now?");
        await userEvent.click(screen.getByTestId("vote-only-yes"));
        // sent, the wallet still open: the title already names the vote
        expect(titleOf("vote-settle")).toEqual({title: "Vote on this proposal", sub: "#7 · Fund the festival"});
        expect(txMock.mock.calls[0][0].map((m: {typeUrl: string}) => m.typeUrl)).toEqual(["/bze.dao.MsgVote"]);
        finish(true);
        await waitFor(() => expect(screen.getByTestId("action-sent")).toHaveTextContent("Your vote is recorded."));
        expect(titleOf("vote-settle").title).toBe("Vote on this proposal");
    });

    it("a settle stays 'Settle proposal #7 · voting ended' when its actions fail, not the retry's title", async () => {
        confirmed();
        renderDialogs(ended, failed);
        await userEvent.click(screen.getByTestId("open-settle"));
        expect(titleOf("settle")).toEqual({title: "Settle proposal #7", sub: "Fund the festival · voting ended"});
        await userEvent.click(screen.getByTestId("settle-confirm"));
        await waitFor(() => expect(screen.getByTestId("action-sent")).toHaveTextContent("Settled: it passed, but its actions failed."));
        expect(titleOf("settle")).toEqual({title: "Settle proposal #7", sub: "Fund the festival · voting ended"});
    });

    it("a retry that ran stays 'Retry the actions of #7', not a settle's title", async () => {
        confirmed();
        renderDialogs(failed, executed);
        await userEvent.click(screen.getByTestId("open-settle"));
        expect(titleOf("settle")).toEqual({title: "Retry the actions of #7", sub: "Fund the festival"});
        await userEvent.click(screen.getByTestId("settle-confirm"));
        await waitFor(() => expect(screen.getByTestId("action-sent")).toHaveTextContent("Retried: the actions ran."));
        expect(titleOf("settle")).toEqual({title: "Retry the actions of #7", sub: "Fund the festival"});
    });

    it("mark expired stays 'Mark #7 expired'", async () => {
        confirmed();
        renderDialogs(pastWindow, withStatus("EXPIRED"));
        await userEvent.click(screen.getByTestId("open-settle"));
        expect(titleOf("settle")).toEqual({title: "Mark #7 expired", sub: "Fund the festival"});
        await userEvent.click(screen.getByTestId("settle-confirm"));
        await waitFor(() => expect(screen.getByTestId("action-sent")).toHaveTextContent("Marked as expired."));
        expect(titleOf("settle")).toEqual({title: "Mark #7 expired", sub: "Fund the festival"});
    });

    it("a cancel stays 'Cancel your proposal?'", async () => {
        confirmed();
        renderDialogs(voting, dataOf({...RESPONSE, proposal: {...PROPOSAL, status: "CANCELLED"}}), {wallet: "bze1proposer", mineBefore: mineOf(null, "0")});
        await userEvent.click(screen.getByTestId("open-cancel"));
        expect(titleOf("cancel")).toEqual({title: "Cancel your proposal?", sub: "#7 · Fund the festival"});
        await userEvent.click(screen.getByTestId("cancel-confirm-button"));
        await waitFor(() => expect(screen.getByTestId("action-sent")).toHaveTextContent("The proposal is cancelled."));
        expect(titleOf("cancel")).toEqual({title: "Cancel your proposal?", sub: "#7 · Fund the festival"});
    });

    it("a clean-up keeps its subtitle with the status it opened with", async () => {
        txMock.mockImplementation(async (_msgs, o) => { o.onSuccess({height: 5, txhash: "HC", code: 0}); return true; });
        const reads = [{}, null];
        // the page reads back something else afterwards: the subtitle must not follow it
        renderDialogs(rejected, dataOf({...RESPONSE, proposal: {...PROPOSAL, status: "EXPIRED"}}), {getProposal: async () => reads.shift()});
        await userEvent.click(screen.getByTestId("open-cleanup"));
        expect(titleOf("cleanup")).toEqual({title: "Clean up #7", sub: "Finished · rejected"});
        await userEvent.click(screen.getByTestId("cleanup-confirm"));
        await waitFor(() => expect(screen.getByTestId("action-sent")).toHaveTextContent("Cleaned up in 2 batches."));
        expect(titleOf("cleanup")).toEqual({title: "Clean up #7", sub: "Finished · rejected"});
    });

    it("the next dialog gets its own title: nothing is carried over from the last one", async () => {
        confirmed();
        renderDialogs(ended, failed);
        await userEvent.click(screen.getByTestId("open-settle"));
        await userEvent.click(screen.getByTestId("settle-confirm"));
        await waitFor(() => expect(screen.getByTestId("action-sent")).toBeInTheDocument());
        await userEvent.click(screen.getByRole("button", {name: "Close"}));
        await waitFor(() => expect(screen.queryByTestId("dialog-settle")).not.toBeInTheDocument());
        // the proposal failed meanwhile: opened again, it is the retry's dialog
        await userEvent.click(screen.getByTestId("open-settle"));
        expect(titleOf("settle")).toEqual({title: "Retry the actions of #7", sub: "Fund the festival"});
    });
});

describe("the dialogs' transactions show no success toast", () => {
    const cases: {name: string; data: ProposalPageData; open: string; confirm: string; wallet?: string; mine?: AsyncValue<MyVote>}[] = [
        {name: "vote", data: voting, open: "open-vote", confirm: "vote-confirm"},
        {name: "vote and settle", data: expedited, open: "open-vote-settle", confirm: "vote-and-settle-confirm", mine: mineOf(null, "11")},
        {name: "settle", data: ended, open: "open-settle", confirm: "settle-confirm"},
        {name: "retry", data: failed, open: "open-settle", confirm: "settle-confirm"},
        {name: "cancel", data: voting, open: "open-cancel", confirm: "cancel-confirm-button", wallet: "bze1proposer", mine: mineOf(null, "0")},
    ];
    for (const c of cases) {
        it(`${c.name} passes successToast: false to the signing call, keeping the DAO sign options`, async () => {
            txMock.mockResolvedValue(false);
            renderDialogs(c.data, c.data, {wallet: c.wallet, mineBefore: c.mine});
            await userEvent.click(screen.getByTestId(c.open));
            await userEvent.click(screen.getByTestId(c.confirm));
            await waitFor(() => expect(txMock).toHaveBeenCalledTimes(1));
            const options = txMock.mock.calls[0][1];
            expect(options).toMatchObject({successToast: false, useDirectSign: true, abortOnSimulationError: true});
            // only the success toast goes: the pending and failure toasts stay
            expect(options).not.toHaveProperty("toasts", false);
        });
    }

    it("a clean-up batch too", async () => {
        txMock.mockResolvedValue(false);
        renderDialogs(rejected, rejected);
        await userEvent.click(screen.getByTestId("open-cleanup"));
        await userEvent.click(screen.getByTestId("cleanup-confirm"));
        await waitFor(() => expect(txMock).toHaveBeenCalled());
        expect(txMock.mock.calls[0][1]).toMatchObject({successToast: false});
    });
});
