import {describe, it, expect, vi, beforeEach} from "vitest";
import type {ReactNode} from "react";
import {render, screen, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import type {GuardianParamsResult} from "@/lib/guardian/gate";
import type {GuardianDeps, GuardianState} from "@/query/guardian";
import type {GovParams} from "@bze/bze-ui-kit";

// The page with its reads injected; the wallet, the assets and the tx hook are
// mocked (they need their providers). The builders, the gate, the review and
// the signing registry stay real.
const {useChainMock, txMock, wallet, fee} = vi.hoisted(() => ({
    useChainMock: vi.fn(),
    txMock: vi.fn(),
    wallet: {ubze: "1000000" as string | undefined},
    // the saved fee token (Settings) and the one transactions really pay in (useTxFeeDenom)
    fee: {saved: "ubze", paid: "ubze"},
}));

vi.mock("@interchain-kit/react", () => ({
    useChain: () => useChainMock(),
}));
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    const assets = [{denom: "ubze", ticker: "BZE", decimals: 6}, {denom: "ibc/USDC", ticker: "USDC", decimals: 6}];
    return {
        ...actual,
        Sidebar: ({trigger}: {trigger: ReactNode}) => <>{trigger}</>,
        WalletSidebarContent: () => null,
        useAssets: () => ({assets, getAsset: (d: string) => assets.find((a) => a.denom === d)}),
        useBZETx: () => ({tx: txMock, progressTrack: ""}),
        useGasPrice: () => 0.01,
        useSettings: () => ({feeDenom: fee.saved}),
        useTxFeeDenom: () => ({denom: fee.paid, nativeDenom: "ubze", isNative: fee.paid === "ubze", isLoading: false}),
        // undefined: no balance came back at all (an empty wallet, or a failed read)
        useBalances: () => ({
            balances: wallet.ubze === undefined ? [] : [{denom: "ubze", amount: actual.toBigNumber(wallet.ubze)}],
            getBalanceByDenom: (denom: string) => ({denom, amount: actual.toBigNumber(wallet.ubze ?? 0)}),
            isLoading: false,
        }),
        getChainId: () => "beezee-1",
        getChainNativeAssetDenom: () => "ubze",
    };
});

import {GuardianPage} from "./guardian-page";

const GUARDIAN = "bze1guardian";
const STATE: GuardianState = {blockedDenoms: [], closedChannels: ["channel-9"], automationPaused: false, disabledMessages: [], haltedDenoms: []};

const GOV = "bze1govmodule";
const GOV_PARAMS = {
    min_deposit: [{denom: "ubze", amount: "1000000000"}],
    expedited_min_deposit: [{denom: "ubze", amount: "5000000000"}],
    min_initial_deposit_ratio: "0.250000000000000000",
    expedited_voting_period: "86400s",
} as unknown as GovParams;

const deps = (params: GuardianParamsResult, loadParams?: GuardianDeps["loadParams"], state: GuardianState = STATE): GuardianDeps => ({
    loadParams: loadParams ?? vi.fn(async () => params),
    loadState: vi.fn(async () => state),
    loadRateLimits: vi.fn(async () => [{denom: "ubze", channelId: "channel-0", maxPercentSend: "10", maxPercentRecv: "5", durationHours: "24"}]),
    loadOpenChannels: vi.fn(async () => [{channelId: "channel-0", counterpartyChannelId: "channel-141"}, {channelId: "channel-9", counterpartyChannelId: "channel-1"}]),
    loadGovParams: vi.fn(async () => GOV_PARAMS),
    loadGovAuthority: vi.fn(async () => GOV),
});

function renderPage(params: GuardianParamsResult, address: string | undefined = GUARDIAN, loadParams?: GuardianDeps["loadParams"], state?: GuardianState) {
    useChainMock.mockReturnValue({address});
    return render(
        <ChakraProvider value={defaultSystem}>
            <GuardianPage deps={deps(params, loadParams, state)} />
        </ChakraProvider>,
    );
}

/** Renders the page for the guardian and waits until the reads are in. */
async function renderForGuardian() {
    const user = userEvent.setup();
    renderPage({status: "ok", guardian: GUARDIAN});
    await screen.findByText("The connected wallet is the guardian.");
    await screen.findByRole("option", {name: /on channel-0: 10% out \/ 5% in/});
    return user;
}

/** Signs the review open in a form and returns the messages handed to the tx hook. */
async function signIn(user: ReturnType<typeof userEvent.setup>, f: HTMLElement) {
    await user.click(within(f).getByRole("button", {name: "Simulate and sign"}));
    return txMock.mock.calls.at(-1)?.[0];
}

const form = (id: string) => screen.getByTestId(`guardian-form-${id}`);

beforeEach(() => {
    txMock.mockReset();
    wallet.ubze = "1000000";
    fee.saved = "ubze";
    fee.paid = "ubze";
});

describe("GuardianPage gate", () => {
    it("keeps the forms usable and warns when the params query failed", async () => {
        renderPage({status: "failed", error: "HTTP 501"}, "bze1someone");

        expect(await screen.findByText("Could not read the guardian address.")).toBeInTheDocument();
        expect(screen.getByText(/HTTP 501\. The forms stay usable/)).toBeInTheDocument();
        expect(within(form("halt-chain")).getByLabelText("Halt reason")).toBeEnabled();
        expect(within(form("close-channel")).getByRole("button", {name: "Review"})).toBeEnabled();
        expect(within(form("pause-automation")).getByRole("button", {name: "Review the pause"})).toBeEnabled();
    });

    it("disables every form on a confirmed mismatch", async () => {
        renderPage({status: "ok", guardian: GUARDIAN}, "bze1someone");

        expect(await screen.findByText("This wallet is not the guardian.")).toBeInTheDocument();
        expect(within(screen.getByTestId("guardian-header")).getByText(GUARDIAN)).toBeInTheDocument();
        for (const id of ["close-channel", "block-denom", "tighten-rate-limit", "halt-trading", "pause-automation", "disable-messages", "halt-chain"]) {
            for (const button of within(form(id)).getAllByRole("button")) {
                expect(button).toBeDisabled();
            }
        }
        expect(within(form("halt-chain")).getByLabelText("Halt reason")).toBeDisabled();
    });

    it("locks the forms when governance set no guardian", async () => {
        renderPage({status: "ok", guardian: ""});

        expect(await screen.findByText("No guardian is set.")).toBeInTheDocument();
        expect(within(form("close-channel")).getByRole("button", {name: "Review"})).toBeDisabled();
        expect(within(form("halt-chain")).getByLabelText("Halt reason")).toBeDisabled();
    });

    it("reads the guardian again on request, so a newly set guardian is unlocked without a reload", async () => {
        const loadParams = vi.fn<GuardianDeps["loadParams"]>()
            .mockResolvedValueOnce({status: "ok", guardian: "bze1oldguardian"})
            .mockResolvedValue({status: "ok", guardian: GUARDIAN});
        const user = userEvent.setup();
        renderPage({status: "loading"}, GUARDIAN, loadParams);

        expect(await screen.findByText("This wallet is not the guardian.")).toBeInTheDocument();
        expect(within(form("block-denom")).getByRole("button", {name: "Review"})).toBeDisabled();

        await user.click(screen.getByRole("button", {name: "Read the guardian again"}));

        expect(await screen.findByText("The connected wallet is the guardian.")).toBeInTheDocument();
        expect(within(form("block-denom")).getByRole("button", {name: "Review"})).toBeEnabled();
        expect(loadParams).toHaveBeenCalledTimes(2);
    });

    it("enables the forms for the guardian", async () => {
        renderPage({status: "ok", guardian: GUARDIAN});

        expect(await screen.findByText("The connected wallet is the guardian.")).toBeInTheDocument();
        expect(within(form("block-denom")).getByRole("button", {name: "Review"})).toBeEnabled();
    });
});

describe("GuardianPage review and signing", () => {
    it("shows the exact message before signing, then signs it direct with simulation first", async () => {
        txMock.mockResolvedValue(true);
        const user = userEvent.setup();
        renderPage({status: "ok", guardian: GUARDIAN});

        // channel-9 looks closed: still offered (the state may be stale), but marked
        const picker = within(form("close-channel")).getByLabelText("Channel: pick");
        await screen.findByRole("option", {name: "channel-0 (channel-141 on the other chain)"});
        expect(within(picker).getByRole("option", {name: "channel-9 (channel-1 on the other chain), closed now?"})).toBeInTheDocument();
        await user.selectOptions(picker, "channel-0");
        await user.click(within(form("close-channel")).getByRole("button", {name: "Review"}));

        const review = within(form("close-channel")).getByTestId("guardian-review");
        expect(within(review).getByTestId("guardian-review-sentence")).toHaveTextContent("Emergency: close transfers on channel-0");
        expect(JSON.parse(within(review).getByTestId("guardian-review-json").textContent ?? "")).toEqual({
            "@type": "/bze.guardian.v1.MsgCloseChannel", signer: GUARDIAN, channel_id: "channel-0",
        });
        expect(within(review).getByText(/Undoing this needs a governance vote/)).toBeInTheDocument();

        await user.click(within(review).getByRole("button", {name: "Simulate and sign"}));
        expect(txMock).toHaveBeenCalledWith(
            [{typeUrl: "/bze.guardian.v1.MsgCloseChannel", value: {signer: GUARDIAN, channelId: "channel-0"}}],
            expect.objectContaining({useDirectSign: true, abortOnSimulationError: true, toasts: false}),
        );
        expect(await within(review).findByText("Done. The chain accepted it.")).toBeInTheDocument();
    });

    it("shows the simulation's refusal and signs nothing", async () => {
        txMock.mockImplementation(async (...args) => {
            args[1].onFailure("This channel does not exist.", {stage: "prepare", rawLog: "ABCI query failed (code 5): channel not found: transfer/channel-77"});
            return false;
        });
        const user = userEvent.setup();
        renderPage({status: "ok", guardian: GUARDIAN});
        await screen.findByText("The connected wallet is the guardian.");

        await user.type(within(form("close-channel")).getByLabelText("Channel: or type it"), "channel-77");
        await user.click(within(form("close-channel")).getByRole("button", {name: "Review"}));
        await user.click(within(form("close-channel")).getByRole("button", {name: "Simulate and sign"}));

        expect(await screen.findByText("The chain refuses this: nothing was signed.")).toBeInTheDocument();
        expect(screen.getByText("ABCI query failed (code 5): channel not found: transfer/channel-77")).toBeInTheDocument();
        // a real refusal offers no way around the simulation
        expect(screen.queryByRole("button", {name: /Sign anyway/})).toBeNull();
    });

    it("refuses a raise of a rate limit before the review", async () => {
        const user = userEvent.setup();
        renderPage({status: "ok", guardian: GUARDIAN});
        await screen.findByText("The connected wallet is the guardian.");

        const f = form("tighten-rate-limit");
        await screen.findByRole("option", {name: /on channel-0: 10% out \/ 5% in/});
        await user.selectOptions(within(f).getByLabelText("Rate limit: pick"), "channel-0|ubze");
        expect(within(f).getByTestId("tighten-current")).toHaveTextContent("Now: 10% out / 5% in per 24 h");
        await user.type(within(f).getByLabelText("New outgoing percent"), "11");
        await user.type(within(f).getByLabelText("New incoming percent"), "0");
        await user.click(within(f).getByRole("button", {name: "Review"}));

        expect(within(f).getByRole("alert")).toHaveTextContent("Outgoing can only go down: it is 10% now.");
        expect(within(f).queryByTestId("guardian-review")).toBeNull();
    });

    it("asks for the chain id before the halt can be reviewed", async () => {
        const user = userEvent.setup();
        renderPage({status: "ok", guardian: GUARDIAN});
        await screen.findByText("The connected wallet is the guardian.");

        const f = form("halt-chain");
        await user.type(within(f).getByLabelText("Halt reason"), "exploit");
        expect(within(f).getByRole("button", {name: "Review the halt"})).toBeDisabled();
        await user.type(within(f).getByLabelText("Chain id confirmation"), "beezee-1");
        await user.click(within(f).getByRole("button", {name: "Review the halt"}));
        expect(within(f).getByTestId("guardian-review-sentence")).toHaveTextContent("Emergency: stop the chain at the next block");
        expect(within(f).getByText(/cannot be undone by any message/)).toBeInTheDocument();
    });

    it("reports a halt whose node went away after the broadcast as sent, not refused", async () => {
        txMock.mockImplementation(async (...args) => {
            args[1].onBroadcast("HALTHASH");
            args[1].onFailure("fetch failed", {stage: "chain", txHash: "HALTHASH", rawLog: "fetch failed"});
            return false;
        });
        const user = userEvent.setup();
        renderPage({status: "ok", guardian: GUARDIAN});
        await screen.findByText("The connected wallet is the guardian.");

        const f = form("halt-chain");
        await user.type(within(f).getByLabelText("Halt reason"), "exploit");
        await user.type(within(f).getByLabelText("Chain id confirmation"), "beezee-1");
        await user.click(within(f).getByRole("button", {name: "Review the halt"}));
        await user.click(within(f).getByRole("button", {name: "Simulate and sign"}));

        expect(await within(f).findByText("Sent. The chain is expected to stop at the next block.")).toBeInTheDocument();
        expect(within(f).queryByText(/The chain refused it/)).toBeNull();
        // the halt is on its way: this review can never send a second one
        expect(within(f).queryByRole("button", {name: /Simulate and sign/})).toBeNull();
        expect(within(f).queryByRole("button", {name: /Sign anyway/})).toBeNull();
        expect(txMock).toHaveBeenCalledTimes(1);
    });

    it("offers a fixed-gas signature when no node could run the simulation", async () => {
        txMock.mockImplementationOnce(async (...args) => {
            args[1].onFailure("Request failed: fetch failed", {stage: "prepare", rawLog: "Request failed: fetch failed"});
            return false;
        }).mockResolvedValueOnce(true);
        const user = await renderForGuardian();
        const f = form("pause-automation");

        await user.click(within(f).getByRole("button", {name: "Review the pause"}));
        await user.click(within(f).getByRole("button", {name: "Simulate and sign"}));
        expect(await within(f).findByText("Couldn't reach a node to check this. Nothing was signed.")).toBeInTheDocument();

        await user.click(within(f).getByRole("button", {name: "Sign anyway with a fixed gas limit (400000 gas)"}));
        const [msgs, options] = txMock.mock.calls[1];
        expect(msgs).toEqual([{typeUrl: "/bze.guardian.v1.MsgPauseAutomation", value: {signer: GUARDIAN}}]);
        expect(options).toMatchObject({useDirectSign: true, fee: {amount: [{denom: "ubze", amount: "4000"}], gas: "400000"}});
        expect(options.abortOnSimulationError).toBeUndefined();
        expect(await within(f).findByText("Done. The chain accepted it.")).toBeInTheDocument();
    });

    it("tells a guardian without BZE to top up, and offers no fixed-gas signature", async () => {
        const rawLog = "ABCI query failed (code 5): spendable balance 0ubze is smaller than 1ubze: insufficient funds: insufficient funds";
        txMock.mockImplementation(async (...args) => {
            args[1].onFailure("You don't have enough balance.", {stage: "prepare", rawLog});
            return false;
        });
        const user = await renderForGuardian();
        const f = form("pause-automation");

        await user.click(within(f).getByRole("button", {name: "Review the pause"}));
        await user.click(within(f).getByRole("button", {name: "Simulate and sign"}));

        expect(await within(f).findByText("Not enough BZE to pay the fee. Nothing was signed.")).toBeInTheDocument();
        expect(within(f).getByText("The wallet has 0 BZE. The fee needs at least about 0.004 BZE. Top up the wallet, then try again.")).toBeInTheDocument();
        expect(within(f).queryByRole("button", {name: /Sign anyway/})).toBeNull();
        expect(within(f).getByRole("button", {name: "Simulate and sign again"})).toBeEnabled();
    });

    it("names the fee token the wallet lacks when fees are not paid in BZE", async () => {
        const rawLog = "ABCI query failed (code 5): spendable balance 2500000ibc/USDC is smaller than 3000000ibc/USDC: insufficient funds";
        txMock.mockImplementation(async (...args) => {
            args[1].onFailure("Not enough funds.", {stage: "prepare", rawLog: `${rawLog} ${"y".repeat(600)}`});
            return false;
        });
        const user = await renderForGuardian();
        const f = form("pause-automation");

        await user.click(within(f).getByRole("button", {name: "Review the pause"}));
        await user.click(within(f).getByRole("button", {name: "Simulate and sign"}));

        expect(await within(f).findByText("Not enough USDC to pay the fee. Nothing was signed.")).toBeInTheDocument();
        expect(within(f).getByText("The wallet has 2.5 USDC. Top up USDC, or choose BZE as the fee token in the settings, then try again.")).toBeInTheDocument();
        const shown = within(f).getByText(/^ABCI query failed/).textContent ?? "";
        expect(shown).toHaveLength(501);
    });

    it("warns before simulating when the balance does not cover the fee, and still lets it be tried", async () => {
        wallet.ubze = "0";
        const user = await renderForGuardian();
        const f = form("pause-automation");

        await user.click(within(f).getByRole("button", {name: "Review the pause"}));

        expect(within(f).getByTestId("guardian-review-low-balance")).toHaveTextContent("The fee needs at least about 0.004 BZE");
        expect(within(f).getByRole("button", {name: "Simulate and sign"})).toBeEnabled();
    });

    it("warns about BZE when the saved fee token can't pay fees right now", async () => {
        wallet.ubze = "0";
        fee.saved = "ibc/USDC";
        fee.paid = "ubze";
        const user = await renderForGuardian();
        const f = form("pause-automation");

        await user.click(within(f).getByRole("button", {name: "Review the pause"}));

        expect(within(f).getByTestId("guardian-review-low-balance")).toHaveTextContent("The fee needs at least about 0.004 BZE");
    });

    it("does not warn about BZE when the saved fee token pays the fee", async () => {
        wallet.ubze = "0";
        fee.saved = "ibc/USDC";
        fee.paid = "ibc/USDC";
        const user = await renderForGuardian();
        const f = form("pause-automation");

        await user.click(within(f).getByRole("button", {name: "Review the pause"}));

        expect(within(f).queryByTestId("guardian-review-low-balance")).not.toBeInTheDocument();
    });

    it("does not claim a zero balance when no balance came back at all", async () => {
        wallet.ubze = undefined;
        const user = await renderForGuardian();
        const f = form("pause-automation");

        await user.click(within(f).getByRole("button", {name: "Review the pause"}));

        const warning = within(f).getByTestId("guardian-review-low-balance");
        expect(warning).toHaveTextContent("No balance found for this wallet.");
        expect(warning).not.toHaveTextContent("The wallet has");
    });

    it("labels a signed transaction the node refused before it got a hash as not sent, not as unsigned", async () => {
        txMock.mockImplementation(async (...args) => {
            args[1].onFailure("insufficient fee", {stage: "sign", rawLog: "Broadcast failed: insufficient fee"});
            return false;
        });
        const user = await renderForGuardian();
        const f = form("pause-automation");

        await user.click(within(f).getByRole("button", {name: "Review the pause"}));
        await user.click(within(f).getByRole("button", {name: "Simulate and sign"}));

        expect(await within(f).findByText("Not sent: the wallet or the node stopped it.")).toBeInTheDocument();
        expect(within(f).queryByText(/did not sign/)).toBeNull();
        expect(within(f).getByRole("button", {name: "Simulate and sign again"})).toBeEnabled();
    });

    it("only warns about a channel the (possibly stale) state calls closed, and still lets it be signed", async () => {
        txMock.mockResolvedValue(true);
        const user = await renderForGuardian();
        const f = form("close-channel");

        await user.type(within(f).getByLabelText("Channel: or type it"), "channel-9");
        await user.click(within(f).getByRole("button", {name: "Review"}));

        expect(within(f).getByTestId("guardian-review-warning")).toHaveTextContent("channel-9 looks closed already");
        expect(await signIn(user, f)).toEqual([{typeUrl: "/bze.guardian.v1.MsgCloseChannel", value: {signer: GUARDIAN, channelId: "channel-9"}}]);
    });

    it("drops the review when the form's inputs change", async () => {
        const user = await renderForGuardian();
        const f = form("halt-chain");

        await user.type(within(f).getByLabelText("Halt reason"), "exploit");
        await user.type(within(f).getByLabelText("Chain id confirmation"), "beezee-1");
        await user.click(within(f).getByRole("button", {name: "Review the halt"}));
        expect(within(f).getByTestId("guardian-review")).toBeInTheDocument();

        await user.type(within(f).getByLabelText("Halt reason"), " and more");
        expect(within(f).queryByTestId("guardian-review")).toBeNull();
    });
});

describe("GuardianPage forms build the exact message", () => {
    beforeEach(() => {
        txMock.mockResolvedValue(true);
    });

    it("blocks the picked token", async () => {
        const user = await renderForGuardian();
        const f = form("block-denom");

        await user.selectOptions(within(f).getByLabelText("Token: pick"), "ibc/USDC");
        await user.click(within(f).getByRole("button", {name: "Review"}));

        expect(await signIn(user, f)).toEqual([{typeUrl: "/bze.guardian.v1.MsgBlockDenom", value: {signer: GUARDIAN, denom: "ibc/USDC"}}]);
    });

    it("halts the picked tokens plus the typed ones, in that order", async () => {
        const user = await renderForGuardian();
        const f = form("halt-trading");

        expect(within(f).queryByRole("checkbox", {name: /BZE/})).toBeNull();
        await user.click(within(f).getByRole("checkbox", {name: "USDC (ibc/USDC)"}));
        await user.type(within(f).getByLabelText("Tokens: or type them"), "factory/bze1abc/utoken, uother");
        await user.click(within(f).getByRole("button", {name: "Review"}));

        expect(await signIn(user, f)).toEqual([{
            typeUrl: "/bze.guardian.v1.MsgHaltTradingDenoms",
            value: {signer: GUARDIAN, denoms: ["ibc/USDC", "factory/bze1abc/utoken", "uother"]},
        }]);
    });

    it("pauses the automation", async () => {
        const user = await renderForGuardian();
        const f = form("pause-automation");

        await user.click(within(f).getByRole("button", {name: "Review the pause"}));

        expect(await signIn(user, f)).toEqual([{typeUrl: "/bze.guardian.v1.MsgPauseAutomation", value: {signer: GUARDIAN}}]);
    });

    it("disables the picked message types plus the typed ones, and never offers a protected one", async () => {
        const user = await renderForGuardian();
        const f = form("disable-messages");

        expect(within(f).queryByRole("checkbox", {name: "/cosmos.gov.v1.MsgVote"})).toBeNull();
        expect(within(f).queryByRole("checkbox", {name: "/bze.dao.MsgVote"})).toBeNull();
        await user.click(within(f).getByRole("checkbox", {name: "/bze.tradebin.MsgMultiSwap"}));
        await user.type(within(f).getByLabelText("Message types: or type them"), "/bze.custom.MsgThing");
        await user.click(within(f).getByRole("button", {name: "Review"}));

        expect(await signIn(user, f)).toEqual([{
            typeUrl: "/bze.guardian.v1.MsgDisableMessages",
            value: {signer: GUARDIAN, msgTypeUrls: ["/bze.tradebin.MsgMultiSwap", "/bze.custom.MsgThing"]},
        }]);
    });

    it("tightens the picked rate limit, a 0 % quota included", async () => {
        const user = await renderForGuardian();
        const f = form("tighten-rate-limit");

        await user.selectOptions(within(f).getByLabelText("Rate limit: pick"), "channel-0|ubze");
        await user.type(within(f).getByLabelText("New outgoing percent"), "0");
        await user.type(within(f).getByLabelText("New incoming percent"), "5");
        await user.click(within(f).getByRole("button", {name: "Review"}));

        expect(await signIn(user, f)).toEqual([{
            typeUrl: "/bze.guardian.v1.MsgTightenRateLimit",
            value: {signer: GUARDIAN, denom: "ubze", channelId: "channel-0", maxPercentSend: "0", maxPercentRecv: "5"},
        }]);
        expect(JSON.parse(within(f).getByTestId("guardian-review-json").textContent ?? "")).toMatchObject({max_percent_send: "0", max_percent_recv: "5"});
    });
});

describe("GuardianPage undo proposal", () => {
    const EVERYTHING: GuardianState = {
        blockedDenoms: ["ibc/USDC"], closedChannels: ["channel-9"], automationPaused: true,
        disabledMessages: ["/bze.tradebin.MsgMultiSwap"], haltedDenoms: ["uatone"],
    };
    const gov = () => form("gov-undo");
    const SUBMITTED = (voting: boolean) => ({
        txhash: "PROPHASH", height: 10, code: 0,
        events: [
            {type: "submit_proposal", attributes: [{key: "proposal_id", value: "42"}, {key: "proposal_messages", value: ",/cosmos.circuit.v1.MsgResetCircuitBreaker"}]},
            ...(voting ? [{type: "submit_proposal", attributes: [{key: "voting_period_start", value: "42"}]}] : []),
        ],
    });

    it("lets a wallet that is not the guardian build, review and submit one proposal with every undo", async () => {
        txMock.mockImplementation(async (...args) => {
            args[1].onSuccess(SUBMITTED(true));
            return true;
        });
        const user = userEvent.setup();
        renderPage({status: "ok", guardian: GUARDIAN}, "bze1someone", undefined, EVERYTHING);
        expect(await screen.findByText("This wallet is not the guardian.")).toBeInTheDocument();
        await within(gov()).findByRole("checkbox", {name: /ubze on channel-0/});

        await user.click(within(gov()).getByRole("checkbox", {name: "/bze.tradebin.MsgMultiSwap"}));
        await user.click(within(gov()).getByRole("checkbox", {name: "ibc/USDC"}));
        await user.click(within(gov()).getByRole("checkbox", {name: "channel-9"}));
        await user.click(within(gov()).getByRole("checkbox", {name: "Resume the automation"}));
        await user.click(within(gov()).getByRole("checkbox", {name: "uatone"}));
        await user.click(within(gov()).getByRole("checkbox", {name: /ubze on channel-0/}));
        const out = within(gov()).getByLabelText("ubze on channel-0: % out");
        expect(out).toHaveValue("10");
        await user.clear(out);
        await user.type(out, "50");
        expect(within(gov()).getByLabelText("Deposit")).toHaveValue("1000");
        expect(within(gov()).getByTestId("guardian-gov-deposit-rules")).toHaveTextContent("The vote starts at 1000 BZE. The chain takes the proposal from 250 BZE");
        await user.click(within(gov()).getByRole("button", {name: "Review the proposal"}));

        const review = within(gov()).getByTestId("guardian-review");
        expect(within(review).getByTestId("guardian-review-sentence")).toHaveTextContent("Submit a governance proposal: Undo guardian emergency actions");
        expect(within(review).getByText(/The messages run only if the proposal passes/)).toBeInTheDocument();
        const json = JSON.parse(within(review).getByTestId("guardian-review-json").textContent ?? "");
        expect(json).toMatchObject({
            "@type": "/cosmos.gov.v1.MsgSubmitProposal",
            proposer: "bze1someone",
            title: "Undo guardian emergency actions",
            initial_deposit: [{denom: "ubze", amount: "1000000000"}],
        });
        // re-enabled first, so nothing after it is refused by the circuit breaker
        expect(json.messages).toEqual([
            {"@type": "/cosmos.circuit.v1.MsgResetCircuitBreaker", authority: GOV, msg_type_urls: ["/bze.tradebin.MsgMultiSwap"]},
            {"@type": "/bze.guardian.v1.MsgUnblockDenom", authority: GOV, denom: "ibc/USDC"},
            {"@type": "/bze.guardian.v1.MsgReopenChannel", authority: GOV, channel_id: "channel-9"},
            {"@type": "/bze.guardian.v1.MsgResumeAutomation", authority: GOV},
            {"@type": "/bze.tradebin.MsgUnhaltDenoms", authority: GOV, denoms: ["uatone"]},
            {
                "@type": "/ratelimit.v1.MsgUpdateRateLimit", authority: GOV, denom: "ubze", channel_or_client_id: "channel-0",
                max_percent_send: "50", max_percent_recv: "5", duration_hours: "24",
            },
        ]);
        expect(json.summary).toContain("- Reopen transfers on channel-9");

        await user.click(within(review).getByRole("button", {name: "Simulate and sign"}));
        const [msgs, options] = txMock.mock.calls[0];
        expect(msgs).toHaveLength(1);
        expect(msgs[0].typeUrl).toBe("/cosmos.gov.v1.MsgSubmitProposal");
        expect(options).toMatchObject({useDirectSign: true, abortOnSimulationError: true, toasts: false});
        expect(await within(review).findByText("Submitted: proposal #42.")).toBeInTheDocument();
        expect(within(review).getByTestId("guardian-proposal-link")).toHaveAttribute("href", "/governance/42");
        // a submitted proposal is never signed again from the same review
        expect(within(review).queryByRole("button", {name: /Simulate and sign/})).toBeNull();
    });

    it("links a proposal still in its deposit period to the explorer, as the governance page does not show it", async () => {
        txMock.mockImplementation(async (...args) => {
            args[1].onSuccess(SUBMITTED(false));
            return true;
        });
        const user = userEvent.setup();
        renderPage({status: "ok", guardian: GUARDIAN}, "bze1someone");
        await user.click(await within(gov()).findByRole("checkbox", {name: "channel-9"}));
        await user.clear(within(gov()).getByLabelText("Deposit"));
        await user.type(within(gov()).getByLabelText("Deposit"), "250");
        await user.click(within(gov()).getByRole("button", {name: "Review the proposal"}));

        const review = within(gov()).getByTestId("guardian-review");
        expect(within(review).getByTestId("guardian-review-warning")).toHaveTextContent("The vote starts only once the deposits reach 1000 BZE");
        await user.click(within(review).getByRole("button", {name: "Simulate and sign"}));
        expect(await within(review).findByText("Submitted: proposal #42.")).toBeInTheDocument();
        expect(within(review).getByTestId("guardian-proposal-link").getAttribute("href")).toMatch(/\/proposals\/42$/);
    });

    it("offers only what is in effect, and nothing about a halted chain", async () => {
        renderPage({status: "ok", guardian: GUARDIAN});
        expect(await within(gov()).findByRole("checkbox", {name: "channel-9"})).toBeInTheDocument();
        expect(within(gov()).queryByRole("group", {name: "Re-enable message types"})).toBeNull();
        expect(within(gov()).queryByRole("group", {name: "Unblock tokens for IBC"})).toBeNull();
        expect(within(gov()).queryByRole("checkbox", {name: "Resume the automation"})).toBeNull();
        expect(within(gov()).getByText(/A halted chain is not here/)).toBeInTheDocument();
    });

    it("stays usable when no guardian is set, and locks without a wallet", async () => {
        const first = renderPage({status: "ok", guardian: ""}, "bze1someone");
        expect(await screen.findByText("No guardian is set.")).toBeInTheDocument();
        expect(within(gov()).getByRole("button", {name: "Review the proposal"})).toBeEnabled();
        first.unmount();

        // "" is no wallet (undefined would take the default address)
        renderPage({status: "ok", guardian: GUARDIAN}, "");
        expect(await within(gov()).findByRole("checkbox", {name: "channel-9"})).toBeDisabled();
        expect(within(gov()).getByRole("button", {name: "Review the proposal"})).toBeDisabled();
    });

    it("refuses a deposit below what the chain takes, and nothing ticked", async () => {
        const user = userEvent.setup();
        renderPage({status: "ok", guardian: GUARDIAN}, "bze1someone");
        await within(gov()).findByRole("checkbox", {name: "channel-9"});

        await user.click(within(gov()).getByRole("button", {name: "Review the proposal"}));
        expect(within(gov()).getByRole("alert")).toHaveTextContent("Tick at least one thing to undo.");

        await user.click(within(gov()).getByRole("checkbox", {name: "channel-9"}));
        await user.clear(within(gov()).getByLabelText("Deposit"));
        await user.type(within(gov()).getByLabelText("Deposit"), "100");
        await user.click(within(gov()).getByRole("button", {name: "Review the proposal"}));
        expect(within(gov()).getByRole("alert")).toHaveTextContent("The chain needs a deposit of at least 250 BZE to take the proposal.");
        expect(within(gov()).queryByTestId("guardian-review")).toBeNull();
    });

    it("drops the proposal review when an input changes", async () => {
        const user = userEvent.setup();
        renderPage({status: "ok", guardian: GUARDIAN}, "bze1someone");
        await user.click(await within(gov()).findByRole("checkbox", {name: "channel-9"}));
        await user.click(within(gov()).getByRole("button", {name: "Review the proposal"}));
        expect(within(gov()).getByTestId("guardian-review")).toBeInTheDocument();

        await user.type(within(gov()).getByLabelText("Proposal title"), "!");
        expect(within(gov()).queryByTestId("guardian-review")).toBeNull();
    });
});
