import {beforeEach, describe, expect, it, vi} from "vitest";
import {act, render, screen, waitFor, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import type {Dao, DaoProposalMessage, DaoProposalResponse} from "@bze/bze-ui-kit";

const wallet = vi.hoisted(() => ({address: undefined as string | undefined}));
const clock = vi.hoisted(() => ({now: 0}));

vi.mock("@interchain-kit/react", () => ({useChain: () => ({address: wallet.address})}));
vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...(await importActual<typeof import("@bze/bze-ui-kit")>()),
    getChainName: () => "beezee",
    useAssets: () => ({
        getAsset: (denom: string) => (denom === "ubze" ? {denom, decimals: 6} : undefined),
        denomTicker: (denom: string) => (denom === "ubze" ? "BZE" : denom),
    }),
    useAssetsValue: () => ({denomUsdValue: () => new BigNumber(0)}),
    useSDKTx: () => ({tx: vi.fn(), progressTrack: ""}),
    useTxFeeDenom: () => ({denom: "ubze", nativeDenom: "ubze", isNative: true, isLoading: false}),
    useBalance: (denom: string) => ({balance: {denom, amount: new BigNumber(1000)}, isLoading: false, hasAmount: () => true}),
}));
vi.mock("@/lib/dao-chain", () => ({liveProposalDeps: {}}));
vi.mock("@/hooks/useNow", () => ({useNow: () => clock.now}));

import type {DaoProposalScan} from "@/lib/dao-proposal-scan";
import type {ProposalChain, ProposalDeps} from "@/lib/proposal-loader";
import {PROPOSAL, RESPONSE, SCAN} from "@/test/proposal-fixtures";
import {ProposalPage} from "./proposal-page";

// The treasury warning before every transaction that settles a proposal: a settle, an early settle and a vote-and-settle,
// with the date a failed execution could be retried until (voting end 30 Oct 2026 11:20 UTC + the 14-day window).

const ME = "bze1me";
const DAO_ADDRESS = "bze1daoaccountxxxxxxxxxxxxxxxxxxxxxxxx4dao";
const DAO = {id: "4", name: "Stakers club", type: "DAO_TYPE_STAKE", address: DAO_ADDRESS, electorate: {sr_ids: ["000000000017"], dr_denom: ""}} as unknown as Dao;
const MSGS: DaoProposalMessage[] = [
    {"@type": "/cosmos.bank.v1beta1.MsgSend", from_address: DAO_ADDRESS, to_address: "bze1desk", amount: [{denom: "ubze", amount: "50000000"}]},
];
const PARAMS = {min_expedite_delay: "86400s", execution_window: "1209600s"};
/** Submitted 27 Oct 10:00 UTC, voting ends 30 Oct 11:20 UTC: after the expedite delay, before voting end. */
const BEFORE_END = Date.UTC(2026, 9, 29, 12);
const SHORT = "The treasury holds 20 BZE and this proposal pays 50 BZE. Settling now records the result, but the payment fails.";
const OPEN = "It can be retried until 13 Nov, 11:20 UTC once the treasury has the funds.";

function deps(response: DaoProposalResponse, treasury: ProposalDeps["treasury"], chain: Partial<ProposalChain> = {}): ProposalDeps {
    const full: ProposalChain = {
        getProposal: vi.fn(async () => response),
        getDao: vi.fn(async (id: string) => (id === "4" ? DAO : null)),
        getParams: vi.fn(async () => PARAMS as never),
        getBallot: vi.fn(async () => null),
        getBallots: vi.fn(async () => ({items: [], nextKey: null})),
        getVotingPower: vi.fn(async () => ({current: "11", proposals: [{proposal_id: "7", eligible_weight: "11", shares: [{source: "sr/000000000017", amount: "11"}]}]})),
        getDaoProposals: vi.fn(async () => ({items: [], nextKey: null})),
        getStakingDenom: vi.fn(async () => "ubze"),
        getStakes: vi.fn(async () => [{source: "sr/000000000017", amount: "11"}]),
        ...chain,
    };
    const scan: DaoProposalScan = {
        listForDao: vi.fn(),
        detail: vi.fn(async () => ({...SCAN, status: "voting", settled_height: null, executed: null})),
        votes: vi.fn(async () => ({items: [], next_cursor: null, weight_denom: null, total: 0, option_counts: {yes: 0, no: 0, abstain: 0}})),
    };
    return {chain: full, scan, treasury};
}

const renderPage = (d: ProposalDeps) =>
    render(
        <ChakraProvider value={defaultSystem}>
            <ProposalPage id="7" deps={d} />
        </ChakraProvider>,
    );

const short = () => vi.fn(async () => [{denom: "ubze", amount: "20000000"}]);

/** Waits until the latest treasury read has answered and its answer is in the page's state. */
async function treasuryApplied(treasury: {mock: {results: Array<{value: unknown}>}}) {
    await waitFor(() => expect(treasury).toHaveBeenCalled());
    await act(async () => {
        await treasury.mock.results[treasury.mock.results.length - 1].value;
    });
}

beforeEach(() => {
    wallet.address = undefined;
    clock.now = BEFORE_END;
});

describe("the treasury warning and the retry date", () => {
    it("an early settle: the warning carries voting end + the execution window, in the banner and the Settle dialog", async () => {
        wallet.address = ME;
        const early = {...RESPONSE, expedite_settleable: true, proposal: {...PROPOSAL, expedited: true, msgs: MSGS}};
        renderPage(deps(early, short()));
        const banner = await screen.findByTestId("settle-banner");
        await waitFor(() => expect(within(banner).getByTestId("treasury-short")).toHaveTextContent(`${SHORT} ${OPEN}`));
        await userEvent.click(screen.getByTestId("settle-button"));
        expect(within(screen.getByTestId("dialog-settle")).getByTestId("treasury-short")).toHaveTextContent(`${SHORT} ${OPEN}`);
        expect(screen.getByTestId("settle-confirm")).toBeEnabled();
    });

    it("vote yes and settle: the treasury is read, and only the dialog warns, with the same date; it never blocks", async () => {
        wallet.address = ME;
        const offered = {...RESPONSE, proposal: {...PROPOSAL, expedited: true, msgs: MSGS, yes: "690", no: "0", abstain: "0"}};
        const treasury = short();
        renderPage(deps(offered, treasury));
        const button = await screen.findByTestId("vote-and-settle-button");
        // the read waits for the DAO (its address), which can land after the button: wait for it, never assert at once
        await treasuryApplied(treasury);
        expect(treasury).toHaveBeenCalledWith(DAO_ADDRESS);
        // no extra note on the voting page, with the short answer applied
        expect(screen.queryByTestId("treasury-short")).toBeNull();
        await userEvent.click(button);
        const dialog = screen.getByTestId("vote-and-settle-dialog");
        const notice = within(dialog).getByTestId("treasury-short");
        expect(notice).toHaveTextContent(`${SHORT} ${OPEN}`);
        expect(within(notice).getByTestId("notice")).toHaveAttribute("data-status", "warning");
        expect(screen.getByTestId("vote-and-settle-confirm")).toBeEnabled();
    });

    it("vote yes and settle: no warning when the treasury covers the actions", async () => {
        wallet.address = ME;
        const offered = {...RESPONSE, proposal: {...PROPOSAL, expedited: true, msgs: MSGS, yes: "690", no: "0", abstain: "0"}};
        const treasury = vi.fn(async () => [{denom: "ubze", amount: "50000000"}]);
        renderPage(deps(offered, treasury));
        const button = await screen.findByTestId("vote-and-settle-button");
        await treasuryApplied(treasury);
        await userEvent.click(button);
        expect(within(screen.getByTestId("vote-and-settle-dialog")).queryByTestId("treasury-short")).toBeNull();
    });

    it("vote yes and settle on a proposal without actions: the treasury is not read", async () => {
        wallet.address = ME;
        const textOnly = {...RESPONSE, proposal: {...PROPOSAL, expedited: true, msgs: [], yes: "690", no: "0", abstain: "0"}};
        const treasury = vi.fn(async () => [{denom: "ubze", amount: "0"}]);
        renderPage(deps(textOnly, treasury));
        await userEvent.click(await screen.findByTestId("vote-and-settle-button"));
        expect(screen.getByTestId("vote-and-settle-dialog")).toBeInTheDocument();
        expect(treasury).not.toHaveBeenCalled();
        expect(screen.queryByTestId("treasury-short")).toBeNull();
    });

    it("a settle after the retry window closed: it can't be retried, with the same date text; it never blocks", async () => {
        clock.now = Date.UTC(2026, 10, 20);
        wallet.address = ME;
        const ended = {...RESPONSE, voting_ended: true, proposal: {...PROPOSAL, msgs: MSGS}};
        renderPage(deps(ended, short()));
        const banner = await screen.findByTestId("settle-banner");
        await waitFor(() => expect(within(banner).getByTestId("treasury-short")).toHaveTextContent(`${SHORT} It can't be retried: the retry window closed on 13 Nov, 11:20 UTC.`));
        expect(within(banner).getByTestId("treasury-short")).not.toHaveTextContent("once the treasury has the funds");
        expect(screen.getByTestId("settle-button")).toBeEnabled();
    });

    it("a settle that keeps the deposit in the treasury counts it as held before the actions run", async () => {
        const config = {...PROPOSAL.pinned_config, deposit_refund_policy: "NEVER" as const, kept_deposit_destination: "TREASURY" as const};
        // 20 BZE held + the 30 BZE deposit pays the 50 BZE
        const ended = {...RESPONSE, voting_ended: true, proposal: {...PROPOSAL, msgs: MSGS, pinned_config: config, pinned_deposit: {denom: "ubze", amount: "30000000"}}} as DaoProposalResponse;
        const treasury = short();
        renderPage(deps(ended, treasury));
        await screen.findByTestId("settle-banner");
        // without the deposit these 20 BZE are short of the 50 BZE: once the answer is applied, no warning
        await treasuryApplied(treasury);
        expect(screen.getByTestId("settle-banner")).toBeInTheDocument();
        expect(screen.queryByTestId("treasury-short")).toBeNull();
    });
});
