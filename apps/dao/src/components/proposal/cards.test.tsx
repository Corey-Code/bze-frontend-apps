import type {ReactNode} from "react";
import {describe, expect, it, vi} from "vitest";
import {render, screen, waitFor, within} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import type {DaoParams} from "@bze/bze-ui-kit";
import {modelFromChain, type ScanOutcome} from "@/lib/proposal-model";
import type {ProposalPageData} from "@/lib/proposal-loader";
import {describeMessages, type MsgAction} from "@/lib/proposal-describe";
import {truncateAddress} from "@bze/bze-ui-kit";
import {CONFIG, PROPOSAL, RESPONSE} from "@/test/proposal-fixtures";
import {TallyPanel} from "./tally-panel";
import {MoneyPanel, TimelinePanel} from "./timeline-money";
import {nominateEntry, withdrawEntry} from "@/lib/actions/admin";
import {electorateEntry} from "@/lib/actions/electorate";
import {membersEntry} from "@/lib/actions/members";
import {metadataEntry} from "@/lib/actions/metadata";
import {actionEffects, WhatItDoes} from "./what-it-does";

const wrap = (ui: ReactNode) => render(<ChakraProvider value={defaultSystem}>{ui}</ChakraProvider>);
// the fixture is submitted on 27 Oct 2026 and votes until 30 Oct
const NOW = Date.parse("2026-10-28T00:00:00Z");

const modelOf = (over: Partial<typeof PROPOSAL>, daoType = "DAO_TYPE_STAKE") => modelFromChain({...RESPONSE, proposal: {...PROPOSAL, ...over}}, null, "Club", daoType);
const dataOf = (over: Partial<typeof PROPOSAL>, daoType = "DAO_TYPE_STAKE"): ProposalPageData => ({
    model: modelOf(over, daoType),
    dao: {ok: true, value: null}, params: {ok: true, value: {min_expedite_delay: "86400s", execution_window: "1209600s"} as DaoParams}, scanDetail: null, scanFailed: false, weightDenom: null,
});

describe("TallyPanel", () => {
    it("a stake proposal: the votes cast as one bar, Turnout and Yes with Met, and what would happen if voting ended now", () => {
        wrap(<TallyPanel model={modelOf({})} formatWeight={(a) => `${a} HONEY`} />);
        // 300 / 100 / 50 of the 450 cast
        expect(Array.from(screen.getByTestId("tally-stack").children).map((c) => c.getAttribute("data-option"))).toEqual(["yes", "no", "abstain"]);
        expect(screen.getByTestId("tally-yes")).toHaveTextContent("Yes 300 HONEY");
        expect(within(screen.getByTestId("bar-quorum")).getByTestId("bar-value")).toHaveTextContent("45%");
        expect(within(screen.getByTestId("bar-quorum")).getByTestId("bar-met")).toHaveTextContent("Met");
        expect(within(screen.getByTestId("bar-quorum")).getByTestId("bar-text")).toHaveTextContent("Needs at least 40% of 1000 HONEY");
        expect(within(screen.getByTestId("bar-threshold")).getByTestId("bar-text")).toHaveTextContent("Needs more than 50% of yes + no");
        expect(screen.getByTestId("tally-verdict")).toHaveTextContent("If voting ended now, this proposal would pass.");
        expect(screen.getByTestId("tally-panel")).toHaveTextContent("Counted against 1000 HONEY, the voting power when it was submitted, and the rules it started with.");
        expect(screen.getByText("Updated every 60 s while voting")).toBeInTheDocument();
    });

    it("an expedited member-list proposal: the expedite pair first, counted in members, then the regular bars", () => {
        const config = {...CONFIG, expedite_threshold: "0.500000000000000000", expedite_quorum: "0.500000000000000000"};
        wrap(<TallyPanel model={modelOf({expedited: true, pinned_config: config, pinned_denominator: "5", yes: "2", no: "0", abstain: "0"}, "DAO_TYPE_STATIC_LIST")} formatWeight={(a) => a} />);
        const panel = screen.getByTestId("tally-panel");
        expect(panel).toHaveTextContent("To settle early (expedite bars, against all 5 members)");
        const ids = Array.from(panel.querySelectorAll("[data-testid^='bar-'][data-met]")).map((e) => e.getAttribute("data-testid"));
        expect(ids).toEqual(["bar-expedite-yes", "bar-expedite-quorum", "bar-quorum", "bar-threshold"]);
        const yes = screen.getByTestId("bar-expedite-yes");
        expect(yes).toHaveTextContent("Yes of all members");
        expect(within(yes).getByTestId("bar-value")).toHaveTextContent("2 of 5");
        expect(within(yes).getByTestId("bar-met")).toHaveTextContent("Not met yet");
        expect(within(yes).getByTestId("bar-text")).toHaveTextContent("Needs more than 50%, so 3 of 5");
        expect(within(screen.getByTestId("bar-quorum")).getByTestId("bar-text")).toHaveTextContent("Needs at least 40% of members");
        expect(within(panel).getByText("Expedited")).toBeInTheDocument();
        expect(panel).toHaveTextContent("Counted against 5 members, the voting power when it was submitted");
    });

    it("a member list of one: '1 member', never '1 members'", () => {
        wrap(<TallyPanel model={modelOf({expedited: true, pinned_denominator: "1", yes: "1", no: "0", abstain: "0"}, "DAO_TYPE_STATIC_LIST")} formatWeight={(a) => a} />);
        const panel = screen.getByTestId("tally-panel");
        expect(panel).toHaveTextContent("To settle early (expedite bars, against the 1 member)");
        expect(panel).toHaveTextContent("Counted against 1 member, the voting power when it was submitted, and the rules it started with.");
        expect(panel).not.toHaveTextContent("1 members");
    });

    it("voting time is over but it is not settled yet: what settling will decide, with the same regular bars", () => {
        wrap(<TallyPanel model={modelFromChain({...RESPONSE, voting_ended: true}, null, "Club", "DAO_TYPE_STAKE")} formatWeight={(a) => `${a} HONEY`} />);
        expect(screen.getByTestId("tally-verdict")).toHaveTextContent("When it's settled, this proposal will pass.");
        expect(screen.getByTestId("tally-panel")).not.toHaveTextContent("If voting ended now");
        expect(screen.queryByText("Updated every 60 s while voting")).toBeNull();
    });

    it("voting time is over and the regular bars are not met: it will not pass when settled", () => {
        wrap(<TallyPanel model={modelFromChain({...RESPONSE, voting_ended: true, proposal: {...PROPOSAL, yes: "100", no: "300"}}, null, "Club", "DAO_TYPE_STAKE")} formatWeight={(a) => a} />);
        expect(screen.getByTestId("tally-verdict")).toHaveTextContent("When it's settled, this proposal will not pass.");
    });

    it("settled: whether the tally meets the regular bars", () => {
        wrap(<TallyPanel model={modelOf({status: "REJECTED", yes: "100", no: "300"})} formatWeight={(a) => a} />);
        expect(screen.getByTestId("tally-verdict")).toHaveTextContent("The tally does not meet the regular bars.");
        expect(within(screen.getByTestId("bar-threshold")).getByTestId("bar-met")).toHaveTextContent("Not met");
    });

    it("cancelled: the tally numbers only, with no verdict and no Met / Not met", () => {
        wrap(<TallyPanel model={modelOf({status: "CANCELLED"})} formatWeight={(a) => `${a} HONEY`} />);
        const panel = screen.getByTestId("tally-panel");
        expect(screen.getByTestId("tally-yes")).toHaveTextContent("Yes 300 HONEY");
        expect(within(screen.getByTestId("bar-quorum")).getByTestId("bar-value")).toHaveTextContent("45%");
        expect(screen.queryByTestId("tally-verdict")).toBeNull();
        expect(screen.queryAllByTestId("bar-met")).toHaveLength(0);
        expect(panel).not.toHaveTextContent(/Met|pass|regular bars/);
        expect(panel).toHaveTextContent("Counted against 1000 HONEY, the voting power when it was submitted, and the rules it started with.");
    });
});

describe("WhatItDoes", () => {
    const ctx = {formatCoin: (c: {amount: string; denom: string}) => `${c.amount} ${c.denom}`, nameOf: () => undefined, daoOf: () => undefined};

    it("one numbered card per action in order, with the board's titles, then the raw JSON", () => {
        const actions: MsgAction[] = [
            {type: "send", from: "bze1dao", to: "bze1desk", amount: [{denom: "BZE", amount: "2,000"}], fromDao: true, subDao: null},
            {type: "update_members", add: ["bze1newmember"], remove: []},
        ];
        wrap(<WhatItDoes actions={actions} raw={[{"@type": "a"}, {"@type": "b"}]} memberCount={5} voting status="VOTING" {...ctx} />);
        const cards = screen.getAllByTestId("action");
        expect(cards.map((c) => within(c).getByTestId("action-title").textContent)).toEqual(["Pay from the treasury", "Change the members"]);
        expect(cards[0]).toHaveTextContent(/^1/);
        expect(cards[0]).toHaveTextContent("2,000 BZE");
        expect(cards[1]).toHaveTextContent("Members after: 6. They can vote on proposals submitted after the block they're added in.");
        expect(screen.getByText("Run as the DAO, in this order, in the settle transaction")).toBeInTheDocument();
        expect(JSON.parse(screen.getByTestId("raw-messages-json").textContent ?? "null")).toHaveLength(2);
    });

    it("names what each action does, for the vote-and-settle dialog", () => {
        const effects = actionEffects([
            {type: "send", from: "bze1dao", to: "bze1desk", amount: [{denom: "BZE", amount: "2,000"}], fromDao: true, subDao: null},
            {type: "update_members", add: ["bze1newmember"], remove: []},
            {type: "update_metadata", name: "Hive", description: ""},
        ], ctx);
        expect(effects).toEqual(["2,000 BZE goes to bze1desk", "bze1ne…ember becomes a member", "Edit DAO"]);
    });

    it("titles each action with its one name, the composer's, adding who a handover is about", () => {
        const actions: MsgAction[] = [
            {type: "update_metadata", name: "Hive", description: ""},
            {type: "update_members", add: ["bze1newmember"], remove: []},
            {type: "update_electorate", srIds: ["1"], drDenom: ""},
            {type: "nominate_admin", daoId: "4", nominee: "bze1desk", toVoters: false},
            {type: "nominate_admin", daoId: "4", nominee: "", toVoters: true},
            {type: "withdraw_nomination", daoId: "4"},
        ];
        const names = {...ctx, nameOf: (a: string) => (a === "bze1desk" ? "The desk" : undefined), daoOf: (id: string) => (id === "4" ? {name: "Garden club"} : undefined)};
        wrap(<WhatItDoes actions={actions} raw={[]} memberCount={5} voting status="VOTING" {...names} />);
        const titles = screen.getAllByTestId("action").map((c) => within(c).getByTestId("action-title").textContent);
        expect(titles).toEqual([
            "Edit DAO",
            "Change the members",
            "Change who votes",
            "Change admin of Garden club to The desk",
            "Change admin of Garden club to its own voters",
            "Withdraw the pending admin nomination of Garden club",
        ]);
        expect(titles.slice(0, 3)).toEqual([metadataEntry.label, membersEntry.label, electorateEntry.label]);
        expect(titles[3]?.startsWith(nominateEntry.label)).toBe(true);
        expect(titles[5]?.startsWith(withdrawEntry.label)).toBe(true);
    });

    it("two members changes chain: the second counts from the first", () => {
        const actions: MsgAction[] = [
            {type: "update_members", add: ["bze1a", "bze1b"], remove: []},
            {type: "update_members", add: [], remove: ["bze1c"]},
        ];
        wrap(<WhatItDoes actions={actions} raw={[]} memberCount={5} voting status="VOTING" {...ctx} />);
        const cards = screen.getAllByTestId("action");
        expect(cards[0]).toHaveTextContent("Members after: 7.");
        expect(cards[1]).toHaveTextContent("Members after: 6.");
    });

    it("a finished proposal shows no members figure: today's list already holds its changes", () => {
        wrap(<WhatItDoes actions={[{type: "update_members", add: ["bze1a"], remove: []}]} raw={[]} memberCount={6} voting={false} status="EXECUTED" executed {...ctx} />);
        expect(screen.getByTestId("action")).not.toHaveTextContent("Members after");
        expect(screen.getByTestId("action")).toHaveTextContent("They can vote on proposals submitted after the block they're added in.");
    });

    describe("accepting another DAO's nomination (F7)", () => {
        const accept: MsgAction = {type: "accept_admin", daoId: "9", nominee: "bze1hive"};
        const named = {...ctx, nameOf: (a: string) => (a === "bze1hive" ? "Hive Council" : undefined), daoOf: (id: string) => (id === "9" ? {name: "Wax Works"} : undefined)};

        it("before it runs: Become the admin of <X>, and what that means in one line", () => {
            wrap(<WhatItDoes actions={[accept]} raw={[]} memberCount={null} voting status="VOTING" {...named} />);
            expect(screen.getByTestId("action-title")).toHaveTextContent("Become the admin of Wax Works");
            expect(screen.getByTestId("accept-line")).toHaveTextContent("Hive Council's proposals will act for Wax Works, its treasury included.");
            expect(screen.getByTestId("action")).not.toHaveTextContent(/1135|stale/i);
        });

        it("after it ran: Became the admin of <X>, linked, with Done", () => {
            wrap(<WhatItDoes actions={[accept]} raw={[]} memberCount={null} voting={false} status="EXECUTED" executed {...named} />);
            expect(screen.getByTestId("action-title")).toHaveTextContent("Became the admin of Wax Works");
            expect(screen.getByTestId("accept-dao-link")).toHaveAttribute("href", "/dao/9");
            expect(screen.getByTestId("accept-done")).toHaveTextContent("Done");
            expect(screen.getByTestId("accept-line")).toHaveTextContent("Wax Works is now a SubDAO of Hive Council.");
        });

        it("a nomination that went out of date: a Stale pill, and what it would have done", () => {
            wrap(<WhatItDoes actions={[accept]} raw={[]} memberCount={null} voting={false} status="EXPIRED" staleAccepts={new Map([["9", {parent: {id: "12", name: "Meadow DAO"}, changed: {id: "12", name: "Meadow DAO"}}]])} {...named} />);
            expect(screen.getByTestId("accept-stale")).toHaveTextContent("Stale");
            expect(screen.getByTestId("accept-line")).toHaveTextContent("Hive Council's proposals would act for Wax Works, its treasury included.");
        });
    });

    it.each([
        ["VOTING", "What it does if it passes"],
        ["EXECUTED", "What it did"],
        ["EXECUTION_FAILED", "What it tried to do"],
        ["REJECTED", "What it would have done"],
        ["EXPIRED", "What it would have done"],
        ["CANCELLED", "What it would have done"],
    ] as const)("the heading follows the status: %s reads '%s'", (status, heading) => {
        wrap(<WhatItDoes actions={[]} raw={[]} memberCount={null} voting={status === "VOTING"} executed={status === "EXECUTED"} status={status} {...ctx} />);
        expect(within(screen.getByTestId("actions-panel")).getByRole("heading", {level: 2})).toHaveTextContent(new RegExp(`^${heading}$`));
    });

    it("a text-only proposal says so, with no raw JSON", () => {
        wrap(<WhatItDoes actions={[]} raw={[]} memberCount={null} voting status="VOTING" {...ctx} />);
        expect(screen.getByTestId("text-only")).toBeInTheDocument();
        expect(screen.queryByTestId("raw-messages")).toBeNull();
    });
});

describe("WhatItDoes: a SubDAO", () => {
    const ctx = {formatCoin: (c: {amount: string; denom: string}) => `${c.amount} ${c.denom}`, nameOf: (a: string) => (a === "bze1dao" ? "Hive Council" : undefined), daoOf: () => undefined};
    const create: MsgAction = {type: "create_sub_dao", parent: "bze1dao", name: "Bounty Board", daoType: "DAO_TYPE_STAKE", members: 0, sources: 0, rules: "Simple majority"};
    const fee = "50,000 BZE from the treasury; it is burned";

    it("before it runs: Creates SubDAO <name>, its summary, who runs it and the fee", () => {
        wrap(<WhatItDoes actions={[create]} raw={[]} memberCount={null} voting status="VOTING" subDaos={{state: "pending", fee}} {...ctx} />);
        expect(screen.getByTestId("action-title")).toHaveTextContent("Creates SubDAO Bounty Board");
        expect(screen.getByTestId("sub-dao-summary")).toHaveTextContent("Stakers · no voters yet · Simple majority · run by Hive Council");
        expect(screen.getByTestId("sub-dao-fee")).toHaveTextContent("Fee: 50,000 BZE from the treasury; it is burned");
        expect(screen.queryByTestId("sub-dao-done")).toBeNull();
    });

    it("after it runs: Created SubDAO <name>, linked to the new DAO, with Done", () => {
        const second: MsgAction = {...create, name: "Grants Desk"};
        wrap(<WhatItDoes actions={[create, {type: "update_members", add: ["bze1a"], remove: []}, second]} raw={[]} memberCount={null} voting={false} status="EXECUTED" executed subDaos={{state: "executed", fee, created: [{id: "21"}, null]}} {...ctx} />);
        const [first, , last] = screen.getAllByTestId("action");
        expect(within(first).getByTestId("action-title")).toHaveTextContent("Created SubDAO Bounty Board");
        expect(within(first).getByTestId("created-sub-dao-link")).toHaveAttribute("href", "/dao/21");
        expect(within(first).getByTestId("sub-dao-done")).toHaveTextContent("Done");
        expect(within(first).getByTestId("sub-dao-created")).toHaveTextContent("Now listed under SubDAOs on Hive Council's Overview.");
        // the second one could not be found: no link
        expect(within(last).getByTestId("action-title")).toHaveTextContent("Created SubDAO Grants Desk");
        expect(within(last).queryByTestId("created-sub-dao-link")).toBeNull();
        expect(within(last).getByTestId("sub-dao-created")).toHaveTextContent("Find it under SubDAOs on Hive Council's Overview.");
    });

    it("when it failed: Not run", () => {
        wrap(<WhatItDoes actions={[create]} raw={[]} memberCount={null} voting={false} status="EXECUTION_FAILED" subDaos={{state: "failed", fee}} {...ctx} />);
        expect(screen.getByTestId("action-title")).toHaveTextContent("Creates SubDAO Bounty Board");
        expect(screen.getByTestId("sub-dao-not-run")).toHaveTextContent("Not run");
    });
});

describe("TimelinePanel and MoneyPanel", () => {
    it("the timeline: Submitted by the proposer with its block, the next step marked, the settle and the retry window still to come", () => {
        wrap(<TimelinePanel data={dataOf({msgs: [{"@type": "/cosmos.bank.v1beta1.MsgSend"}] as never})} nowMs={NOW} />);
        const items = screen.getAllByTestId("timeline-item");
        expect(items.map((i) => i.getAttribute("data-kind"))).toEqual(["submitted", "voting-end", "settle-next", "retry-until"]);
        expect(items[0]).toHaveTextContent("Submitted by bze1proposer");
        expect(within(items[0]).getByTestId("timeline-block")).toHaveTextContent("block 100");
        expect(items.map((i) => i.getAttribute("data-dot"))).toEqual(["done", "next", "later", "later"]);
        expect(items[2]).toHaveTextContent("Settled: counted, and if it passed its actions run");
        expect(items[2]).toHaveTextContent("From 30 Oct, 11:20 UTC, by anyone");
        expect(items[3]).toHaveTextContent(/^If the actions fail, anyone can retryUntil 13 Nov, 11:20 UTC/);
    });

    it("a proposal cancelled before its planned end: the cancel's real day from its block, also after that end has passed", async () => {
        const data = dataOf({status: "CANCELLED" as never});
        const model = {...data.model, outcome: {cancelledHeight: 300, settledHeight: null, settles: []} as unknown as ScanOutcome};
        const blockTime = vi.fn(async () => "2026-10-27T08:00:00Z");
        wrap(<TimelinePanel data={{...data, model}} nowMs={Date.parse("2026-11-05T00:00:00Z")} closeTimes={{blockTime, cancelledHeight: vi.fn(async () => null)}} />);
        const end = () => screen.getAllByTestId("timeline-item").find((i) => i.getAttribute("data-kind") === "voting-end")!;
        await waitFor(() => expect(end()).toHaveTextContent("Cancelled on 27 Oct."));
        expect(end()).toHaveTextContent("Planned voting end (not reached)");
        expect(blockTime).toHaveBeenCalledWith(300);
        const cancelled = screen.getAllByTestId("timeline-item").find((i) => i.getAttribute("data-kind") === "cancelled")!;
        expect(within(cancelled).getByTestId("timeline-time")).toHaveTextContent("27 Oct, 08:00 UTC");
    });

    it("the close time cannot be read (Scan unreachable): today's words, no crash", async () => {
        const data = dataOf({status: "CANCELLED" as never});
        const model = {...data.model, outcome: {cancelledHeight: 300, settledHeight: null, settles: []} as unknown as ScanOutcome};
        const blockTime = vi.fn(async () => null);
        wrap(<TimelinePanel data={{...data, model}} nowMs={NOW} closeTimes={{blockTime, cancelledHeight: vi.fn(async () => null)}} />);
        await waitFor(() => expect(blockTime).toHaveBeenCalled());
        const end = screen.getAllByTestId("timeline-item").find((i) => i.getAttribute("data-kind") === "voting-end")!;
        expect(end).toHaveTextContent("It was cancelled before then.");
    });

    it("Deposit and cost as rows", () => {
        wrap(<MoneyPanel data={dataOf({})} formatCoin={(c) => `${Number(c.amount) / 1e6} BZE`} />);
        expect(screen.getByTestId("money-panel")).toHaveTextContent("Deposit and cost");
        expect(screen.getByTestId("money-deposit")).toHaveTextContent("9 BZE, held by the module");
        expect(screen.getByTestId("deposit-if-passes")).toHaveTextContent("Back to the proposer");
        expect(screen.getByTestId("deposit-rule")).toHaveTextContent("Burned");
        expect(screen.getByTestId("money-cost")).toHaveTextContent("5 BZE, sent to the DAO's treasury. Never refunded.");
    });
});

describe("WhatItDoes: token messages", () => {
    const DAO = "bze1h0neydaoaccountxxxxxxxxxxxxxxxxxey7q";
    const BOB = "bze1mmdeskxxxxxxxxxxxxxxxxxxxxxxxxxxd3sk";
    const HONEY = "factory/bze1x/uhoney";
    const formatCoin = (c: {amount: string; denom: string}) => `${c.amount} ${c.denom === HONEY ? "HONEY" : c.denom}`;
    const raw = [
        {"@type": "/bze.tokenfactory.MsgChangeAdmin", creator: DAO, denom: HONEY, newAdmin: BOB},
        {"@type": "/bze.tokenfactory.MsgMint", creator: DAO, coins: `500${HONEY}`},
        {"@type": "/bze.tokenfactory.MsgBurn", creator: DAO, coins: `20${HONEY}`},
        {"@type": "/bze.tokenfactory.MsgSetDenomMetadata", creator: DAO, metadata: {base: HONEY, name: "Honey", symbol: "HONEY", description: "Sweet as it gets", uri: "https://example.org/h.png"}},
    ];

    it("each has its own card and title, with the raw JSON still under the cards", () => {
        const actions = describeMessages(raw, {daoAddress: DAO, before: null, formatCoin, tickerOf: (d) => (d === HONEY ? "HONEY" : d)});
        wrap(<WhatItDoes actions={actions} raw={raw} memberCount={null} voting status="VOTING" formatCoin={formatCoin} nameOf={(a) => (a === DAO ? "Honey DAO" : undefined)} daoOf={() => undefined} />);
        const cards = screen.getAllByTestId("action");
        expect(cards.map((c) => within(c).getByTestId("action-title").textContent)).toEqual([
            `Make ${truncateAddress(BOB)} the admin of HONEY`,
            "Mint 500 HONEY to Honey DAO",
            "Burn 20 HONEY",
            "Change HONEY's name / logo / description",
        ]);
        expect(screen.queryByTestId("action-raw")).toBeNull();
        expect(cards[2]).toHaveTextContent("Burned from the balance of");
        expect(cards[3]).toHaveTextContent("Name: Honey");
        expect(cards[3]).toHaveTextContent("Symbol: HONEY");
        expect(cards[3]).toHaveTextContent("URI: https://example.org/h.png");
        expect(cards[3]).toHaveTextContent("Sweet as it gets");
        // the URI is text: never loaded or linked
        expect(cards[3].querySelector("a, img")).toBeNull();
        expect(JSON.parse(screen.getByTestId("raw-messages-json").textContent ?? "null")).toHaveLength(4);
    });

    it("giving the admin up says only chain governance can name a new one", () => {
        const actions: MsgAction[] = [{type: "token_change_admin", denom: HONEY, token: "HONEY", newAdmin: ""}];
        wrap(<WhatItDoes actions={actions} raw={[]} memberCount={null} voting status="VOTING" formatCoin={formatCoin} nameOf={() => undefined} daoOf={() => undefined} />);
        expect(screen.getByTestId("action-title")).toHaveTextContent("Give up the admin of HONEY");
        expect(screen.getByTestId("action")).toHaveTextContent("The DAO can no longer mint it or change it, and only chain governance can assign a new admin.");
        expect(screen.getByTestId("action")).not.toHaveTextContent(/for good|cannot be undone/);
    });

    it("a metadata change with an empty name and symbol shows no blank label", () => {
        const actions: MsgAction[] = [{type: "token_set_metadata", denom: HONEY, token: "HONEY", name: "", symbol: "", description: "Words only", uri: ""}];
        wrap(<WhatItDoes actions={actions} raw={[]} memberCount={null} voting status="VOTING" formatCoin={formatCoin} nameOf={() => undefined} daoOf={() => undefined} />);
        const card = screen.getByTestId("action");
        expect(card).toHaveTextContent("Words only");
        expect(card).not.toHaveTextContent("Name:");
        expect(card).not.toHaveTextContent("Symbol:");
    });
});
