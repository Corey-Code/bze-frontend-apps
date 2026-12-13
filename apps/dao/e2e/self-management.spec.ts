import {expect, SPENDABLE_BALANCES_QUERY, test, type MockNetwork} from "./support/mock-network";
import {connectWallet as connect, installFakeKeplr} from "./support/fake-keplr";
import type {Page} from "@playwright/test";
import {bzeWallets} from "./support/wallets";
import daoTwo from "./fixtures/lcd/dao.dao.2.json";
import adminedByDaoTwo from "./fixtures/lcd/dao.daos_by_admin.dao2.json";
import daoFour from "./fixtures/lcd/dao.dao.4.json";

// The DAO's self-management actions in the composer (BFE-376) against hand-written chain and Scan answers (see
// fixtures/README.md). DAO 2 "Founders" is a self-owned member list the e2e wallet belongs to. Every spec stops
// before signing: the fake wallet refuses to sign.
const WALLET = "bze1qqqpkg3fxqmnu32v2ddxz6r0we7cfzuju395lw";
const DAO_2_ADDRESS = "bze1qpnpkg3fxqmnu32v2ddxz6r0we7cfzuju9qjws";
const [, , , STRANGER, SUB_ADDRESS, MEADOW_ADDRESS] = bzeWallets(6);

const config = {
    ...daoTwo.body.dao.config,
    allow_expedite: true,
    expedited_period: "86400s",
    expedite_quorum: "0.600000000000000000",
    expedite_threshold: "0.700000000000000000",
};

/** A DAO 2 whose rules the chain would accept as they are (the stored fixture has zeros in the expedite fields). */
const founders = (over: Record<string, unknown> = {}) => ({dao: {...daoTwo.body.dao, config, ...over}});

async function connectWallet(page: Page): Promise<void> {
    await connect(page);
    const backdrop = page.getByTestId("sidebar-backdrop");
    await expect(async () => {
        if ((await backdrop.count()) > 0) await backdrop.click({position: {x: 5, y: 5}});
        await expect(backdrop).toHaveCount(0, {timeout: 1000});
    }).toPass({timeout: 15_000});
}

async function openComposer(page: Page): Promise<void> {
    await installFakeKeplr(page, WALLET);
    await page.goto("/dao/2/propose");
    await connectWallet(page);
    await page.getByTestId("proposal-title").fill("A change");
}

/** Opens the picker dialog and picks an entry: its form card opens. */
const add = async (page: Page, id: string) => {
    await page.getByTestId("add-action").click();
    await page.getByTestId("action-picker").getByTestId(`add-${id}`).click();
};

/** "Add to proposal": the open form card joins the list as a card. */
const commit = (page: Page) => page.getByTestId("action-commit").last().click();

test.describe("members", () => {
    test("propose adding a member: checked, read back, ready to submit", async ({page, network}) => {
        network.use("lcd", {path: "/bze/dao/dao/2", status: 200, body: founders()});
        await openComposer(page);
        await add(page, "update-members");

        await expect(page.getByTestId("action-editor")).toContainText("Member lists only");
        // the addresses to add are a text box (as in creation); the members to remove are rows, none to start with
        await expect(page.getByTestId(/^member-row-\d+$/)).toHaveCount(0);
        await page.getByTestId("members-add").fill(WALLET);
        await expect(page.getByTestId("members-add-error")).toContainText("Line 1:");
        await expect(page.getByTestId("members-add-error")).toContainText("Already a member");

        await page.getByTestId("members-add").fill(STRANGER);
        await page.getByTestId("member-row-add").click();
        await page.getByTestId("member-row-address-0").fill(STRANGER);
        await expect(page.getByTestId("member-row-error-0")).toHaveText("Not a member.");

        await page.getByTestId("member-row-remove-0").click();
        await expect(page.getByTestId(/^member-row-\d+$/)).toHaveCount(0);
        await expect(page.getByTestId("action-error")).toHaveCount(0);
        await expect(page.getByTestId("members-add-error")).toHaveCount(0);
        await expect(page.getByTestId("members-result")).toHaveText("Result: 3 members (1–128)");
        await expect(page.getByTestId("action-warning")).toContainText("only on proposals submitted after");
        await commit(page);

        const row = page.getByTestId("action-row");
        await expect(row.getByTestId("action-card-title")).toHaveText("Change the members");
        await expect(row.getByTestId("action-preview")).toContainText("Add bze1");
        await expect(page.getByTestId("actions-header")).toHaveText("Actions");
        await expect(page.getByTestId("actions-editor")).not.toContainText("in this order");
        await expect(page.getByTestId("submit-proposal")).toBeEnabled();
    });

    test("removing every member is refused", async ({page}) => {
        await openComposer(page);
        await add(page, "update-members");
        await page.getByTestId("member-row-add").click();
        await page.getByTestId("member-row-address-0").fill(WALLET);
        await page.getByTestId("member-row-add").click();
        await page.getByTestId("member-row-address-1").fill("bze1qqq3kg3fxqmnu32v2ddxz6r0we7cfzujuzps7g");
        await expect(page.getByTestId("action-error")).toContainText("at least one member");
    });

    test("Import CSV adds the first column, skips the header and warns about the invalid lines", async ({page}) => {
        await openComposer(page);
        await add(page, "update-members");
        await page.getByTestId("import-csv-file").setInputFiles({
            name: "members.csv",
            mimeType: "text/csv",
            buffer: Buffer.from(`address,name\n${STRANGER},Stranger\nnobody,x\n${WALLET},Me\n`),
        });
        await expect(page.getByTestId("members-add")).toHaveValue(STRANGER);
        await expect(page.getByTestId("import-csv-warning")).toContainText("left out: line 3.");
        await expect(page.getByTestId("members-add-error")).toHaveCount(0);
        await expect(page.getByTestId("members-result")).toHaveText("Result: 3 members (1–128)");
    });
});

test.describe("rename and rules", () => {
    test("rename: the form starts from today's name, an empty name is refused", async ({page}) => {
        await openComposer(page);
        await add(page, "update-metadata");

        await expect(page.getByTestId("meta-name")).toHaveValue("Founders");
        await page.getByTestId("meta-name").fill("");
        await expect(page.getByTestId("action-error")).toContainText("Enter a name.");
        await page.getByTestId("meta-name").fill("x".repeat(65));
        await expect(page.getByTestId("action-error")).toContainText("at most 64 bytes");
        await expect(page.getByTestId("meta-name-count")).toHaveText("65 / 64 characters. Too long: accents and emoji count as 2–4 characters.");

        await page.getByTestId("meta-name").fill("Founders of the hive");
        await expect(page.getByTestId("meta-name-count")).toHaveText("20 / 64 characters");
        await commit(page);
        await expect(page.getByTestId("action-preview")).toContainText("Name: Founders of the hive");
        await expect(page.getByTestId("submit-proposal")).toBeEnabled();
    });

    test("rules: what changes is shown before and after, and open proposals keep theirs", async ({page, network}) => {
        network.use("lcd", {path: "/bze/dao/dao/2", status: 200, body: founders()});
        await openComposer(page);
        await add(page, "update-rules");

        await expect(page.getByTestId("rules-note")).toHaveCount(0);
        await expect(page.getByTestId("rules-sentence")).toHaveCount(0);
        await expect(page.getByTestId("rules-applies")).toHaveText("Applies to proposals submitted after this one passes.");
        // "Current rules" is the first preset, picked, with nothing marked as changed
        await expect(page.getByTestId("preset-current")).toHaveAttribute("aria-checked", "true");
        await expect(page.getByTestId("rules-edited")).toHaveCount(0);
        // a member list has no token, so no Token community preset: three cards in one row
        const cards = page.getByRole("radiogroup", {name: "Rules preset"}).getByRole("radio");
        await expect(cards).toHaveText([/^Current rules/, /^Small council/, /^Simple majority/]);
        const tops = await Promise.all([0, 1, 2].map(async (i) => (await cards.nth(i).boundingBox())?.y));
        expect(new Set(tops).size).toBe(1);
        await page.getByRole("button", {name: "About Turnout", exact: true}).first().click();
        await expect(page.getByTestId("rules-form").getByRole("status")).toHaveText("Quorum: the share of all members that must vote.");
        await page.getByTestId("rules-quorumPct-input").fill("0");
        await expect(page.getByTestId("action-error")).toContainText("quorum must be above 0%");
        await expect(page.getByTestId("rules-quorumPct").getByTestId("rules-field-error")).toHaveText("Above 0 % and at most 100 %.");

        await page.getByTestId("rules-quorumPct-input").fill("45");
        await expect(page.getByTestId("rules-edited")).toContainText("Changed from the current rules · 1 field");
        await expect(page.getByTestId("rules-quorumPct")).toContainText("Edited · was 40 %");
        const change = page.getByTestId("rules-diff").getByTestId("config-change");
        await expect(change).toHaveCount(1);
        await expect(change).toContainText(/quorum40%45%/i);
        await commit(page);
        await expect(page.getByTestId("action-preview")).toContainText("1 setting change");
        await expect(page.getByTestId("submit-proposal")).toBeEnabled();
    });

    test("rules: a deposit shows when it is returned, and the Chakra select picks Never", async ({page, network}) => {
        network.use("lcd", {path: "/bze/dao/dao/2", status: 200, body: founders()});
        await openComposer(page);
        await add(page, "update-rules");

        // no deposit: nothing to return, so the field is hidden
        await expect(page.getByTestId("rules-refundPolicy")).toHaveCount(0);
        await page.getByLabel("Proposal deposit amount").fill("10");
        const returned = page.getByTestId("rules-refundPolicy-select");
        await expect(returned).toContainText("Always");
        await returned.click();
        await page.getByRole("option", {name: "Never"}).click();
        await expect(returned).toContainText("Never");
        // a deposit that can be kept asks where it goes
        await expect(page.getByTestId("rules-keptDepositDestination")).toBeVisible();
        await expect(page.getByTestId("rules-diff")).toContainText("never refunded");
    });
});

test.describe("the admin", () => {
    test("nominate an admin: for the DAO, who has to accept, with what an external admin can do", async ({page, network}) => {
        network.use("lcd", {path: `/bze/dao/dao_by_address/${STRANGER}`, status: 404, body: {code: 5, message: "dao not found: key not found", details: []}});
        await openComposer(page);
        await add(page, "nominate-admin");

        await page.getByTestId("nominee").fill("cosmos1nope");
        await expect(page.getByTestId("action-error")).toContainText("not a valid BeeZee address");
        await page.getByTestId("nominee").fill(DAO_2_ADDRESS);
        await expect(page.getByTestId("action-error")).toContainText("cannot nominate itself");

        await page.getByTestId("nominee").fill(STRANGER);
        await expect(page.getByTestId("action-error")).toHaveCount(0);
        await expect(page.getByTestId("action-editor")).toContainText("Change admin");
        await expect(page.getByTestId("action-editor")).toContainText("they become a superuser");
        await expect(page.getByTestId("action-warning")).toContainText("spending the whole treasury");
        await commit(page);
        await expect(page.getByTestId("action-preview")).toContainText("Nominate bze1");
        await expect(page.getByTestId("submit-proposal")).toBeEnabled();
    });

    test("nominate a DAO found by name: its name, its address and that its voters have to accept", async ({page, network}) => {
        const stakersClub = daoFour.body.dao;
        network.use("scan", {path: "/api/scan/daos", query: {q: "Stakers", limit: "8"}, status: 200, body: {
            items: [{id: 4, name: stakersClub.name, type: "stake", address: stakersClub.address, admin: stakersClub.admin, self_governed: false, created_time: null, proposals_open: 0}],
            next_cursor: null, supported: true,
        }});
        network.use("lcd", {path: `/bze/dao/dao_by_address/${stakersClub.address}`, status: 200, body: {dao: stakersClub}});
        await openComposer(page);
        await add(page, "nominate-admin");

        await page.getByTestId("nominee").fill("Stakers");
        const result = page.getByTestId("nominee-result-4");
        await expect(result).toContainText("Stakers club");
        await expect(result).toContainText("Governed by stakers");
        await result.click();
        await expect(page.getByTestId("nominee-picked-name")).toHaveText("Stakers club");
        await expect(page.getByTestId("nominee-dao-line")).toHaveText("Stakers club is a DAO: its voters will need to pass a proposal to accept.");
        await expect(page.getByTestId("action-error")).toHaveCount(0);
        await commit(page);
        await expect(page.getByTestId("action-preview")).toContainText("Nominate");
    });

    test("a DAO with an admin is not offered the handover", async ({page, network}) => {
        network.use("lcd", {path: "/bze/dao/dao/2", status: 200, body: founders({admin: STRANGER})});
        network.use("lcd", {path: `/bze/dao/dao_by_address/${STRANGER}`, status: 404, body: {code: 5, message: "dao not found: key not found", details: []}});
        await openComposer(page);
        await page.getByTestId("add-action").click();
        await expect(page.getByTestId("add-update-members")).toBeVisible();
        await expect(page.getByTestId("picker-subtitle")).toHaveText("Founders · Member list · has an admin");
        await expect(page.getByTestId("add-nominate-admin")).toHaveCount(0);
        await expect(page.getByTestId("add-withdraw-nomination")).toHaveCount(0);
        await expect(page.getByTestId("withdraw-nothing-pending")).toHaveCount(0);
    });
});

test.describe("the DAOs this DAO administers", () => {
    test("hand a sub-DAO to its voters and run a payment as it", async ({page, network}) => {
        const sub = {
            ...daoTwo.body.dao, id: "12", address: SUB_ADDRESS, admin: DAO_2_ADDRESS, name: "Garden club", members: [WALLET],
        };
        network.use("lcd", {
            path: `/bze/dao/daos_by_admin/${DAO_2_ADDRESS}`,
            query: {"pagination.limit": "50"},
            status: 200,
            body: {...adminedByDaoTwo.body, daos: [...adminedByDaoTwo.body.daos, sub]},
        });
        network.use("lcd", {
            path: `/cosmos/bank/v1beta1/spendable_balances/${SUB_ADDRESS}`,
            query: SPENDABLE_BALANCES_QUERY,
            status: 200,
            body: {balances: [{denom: "ubze", amount: "90000000"}], pagination: {next_key: null, total: "1"}},
        });
        await openComposer(page);

        await page.getByTestId("add-action").click();
        const manage = page.getByTestId("manage-sub-dao-12");
        await expect(manage).toContainText("Manage Garden club (SubDAO)");
        await expect(manage).toContainText("Hand over, or run actions as it.");
        await manage.click();
        await expect(page.getByTestId("action-editor")).toContainText("Manage Garden club");
        await expect(page.getByTestId("action-editor")).toContainText("Founders is its admin");
        await page.getByTestId("sub-way-voters").click();
        await expect(page.getByTestId("sub-way-voters")).toHaveAttribute("aria-pressed", "true");
        await expect(page.getByTestId("action-error")).toHaveCount(0);
        await expect(page.getByTestId("action-warning")).toContainText("becomes self-owned");
        await commit(page);
        await expect(page.getByTestId("action-preview")).toContainText("Hand it to its own voters");

        await page.getByTestId("add-action").click();
        await page.getByTestId("manage-sub-dao-12").click();
        await expect(page.getByTestId("sub-way-execute")).toHaveAttribute("aria-pressed", "true");
        const nested = page.getByTestId("nested-actions");
        await nested.getByTestId("add-action").click();
        await page.getByTestId("action-picker").getByTestId("add-pay").click();
        await expect(nested.getByTestId("pay-held")).toHaveText("Treasury holds 90 TBZE.");
        await nested.getByTestId("pay-amount").fill("12.5");
        await nested.getByTestId("pay-to").fill(STRANGER);
        await nested.getByTestId("action-commit").click();
        await expect(nested.getByTestId("action-card-title")).toHaveText("As Garden club: pay from its treasury");
        await expect(nested.getByTestId("action-preview")).toContainText("12.5 TBZE to");
        await commit(page);
        await expect(page.getByTestId("action-row")).toHaveCount(2);
        await expect(page.getByTestId("action-preview").last()).toContainText("1 action as Garden club");
        await expect(page.getByTestId("submit-proposal")).toBeEnabled();
    });

    test("without a sub-DAO the actions are not offered", async ({page}) => {
        await openComposer(page);
        await page.getByTestId("add-action").click();
        await expect(page.getByTestId("add-update-members")).toBeVisible();
        await expect(page.locator('[data-testid^="add-sub-dao-"]')).toHaveCount(0);
        await expect(page.locator('[data-testid^="manage-sub-dao-"]')).toHaveCount(0);
        await expect(page.locator('[data-testid^="add-accept-nomination"]')).toHaveCount(0);
        await expect(page.getByTestId("picker-group-other-daos")).toHaveCount(0);
    });
});

test.describe("creating a SubDAO", () => {
    test("the wizard in a dialog: Founders runs it, no voters yet, the fee from the treasury, then one card", async ({page, network}) => {
        network.use("lcd", {
            path: `/cosmos/bank/v1beta1/spendable_balances/${DAO_2_ADDRESS}`,
            query: SPENDABLE_BALANCES_QUERY,
            status: 200,
            body: {balances: [{denom: "ubze", amount: "250000000000"}], pagination: {next_key: null, total: "1"}},
        });
        await openComposer(page);
        await page.getByTestId("add-action").click();
        const group = page.getByTestId("action-picker").getByTestId("picker-group-subdaos");
        await expect(group.getByTestId("add-create-sub-dao")).toContainText("A new DAO that Founders runs.");
        await group.getByTestId("add-create-sub-dao").click();

        const dialog = page.getByTestId("sub-dao-dialog");
        await expect(dialog).toContainText("Create a SubDAO");
        await expect(dialog).toContainText("Added to this proposal. Created when it passes.");
        await expect(dialog.getByTestId("subdao-run-by")).toContainText("Run by Founders");
        await expect(dialog.getByTestId("step-admin")).toHaveCount(0);
        await dialog.getByTestId("type-stake").click();
        await dialog.getByRole("button", {name: /^Continue$/}).click();
        await dialog.getByPlaceholder("Hive Council").fill("Bounty Board");
        await dialog.getByRole("button", {name: /^Continue$/}).click();
        await expect(dialog.getByTestId("voters-later")).toContainText("None yet, Founders runs it");
        await dialog.getByRole("button", {name: /^Continue$/}).click();
        await dialog.getByRole("button", {name: /Continue to review/}).click();

        await expect(dialog.getByTestId("review-voters")).toHaveText("None yet, Founders runs it");
        await expect(dialog.getByTestId("fee-amount")).toHaveText("Paid from Founders's treasury: 50,000 TBZE, burned");
        await expect(dialog.getByTestId("fee-balance")).toHaveText("Treasury holds enough TBZE");
        await dialog.getByRole("button", {name: "Add to proposal"}).click();
        await expect(page.getByTestId("sub-dao-dialog")).toHaveCount(0);

        const row = page.getByTestId("action-row");
        await expect(row.getByTestId("action-card-title")).toHaveText("Create a SubDAO");
        await expect(row.getByTestId("action-preview")).toContainText("Bounty Board · Stakers · no voters yet");
        await expect(row.getByTestId("sub-dao-run-by")).toHaveText("Run by Founders · 50,000 TBZE fee from the treasury");

        // Edit reopens the wizard on its Review
        await row.getByTestId("action-edit").click();
        await expect(page.getByTestId("sub-dao-dialog").getByTestId("review")).toBeVisible();
        await page.getByTestId("sub-dao-dialog").getByRole("button", {name: "Save changes"}).click();
        await expect(page.getByTestId("action-row")).toHaveCount(1);
        await expect(page.getByTestId("submit-proposal")).toBeEnabled();
    });

    test("closing a filled-in wizard asks first", async ({page}) => {
        await openComposer(page);
        await add(page, "create-sub-dao");
        const dialog = page.getByTestId("sub-dao-dialog");
        await dialog.getByTestId("type-static").click();
        await dialog.getByRole("button", {name: /^Continue$/}).click();
        await dialog.getByPlaceholder("Hive Council").fill("Grants Desk");
        await dialog.getByTestId("sub-dao-dialog-close").click();
        await expect(page.getByTestId("sub-dao-discard")).toContainText("Discard this SubDAO?");
        await page.getByTestId("sub-dao-discard-confirm").click();
        await expect(page.getByTestId("sub-dao-dialog")).toHaveCount(0);
        await expect(page.getByTestId("action-row")).toHaveCount(0);
    });
});

test.describe("accepting a nomination as this DAO", () => {
    // DAO 4 "Stakers club" nominated Founders; it is run by "Meadow DAO", which changed its admin (sequence 3) after
    // the nomination was made (sequence 2): the chain would refuse the acceptance (1135)
    const nominatedBy = (network: MockNetwork, meadowSeq: string) => {
        network.use("scan", {path: "/api/scan/daos", query: {pending_admin: DAO_2_ADDRESS, limit: "20"}, status: 200, body: {items: [{id: 4}], next_cursor: null, supported: true}});
        network.use("lcd", {path: "/bze/dao/dao/4", status: 200, body: {dao: {...daoFour.body.dao, admin: MEADOW_ADDRESS, pending_admin: DAO_2_ADDRESS, pending_admin_seq: "2"}}});
        network.use("lcd", {path: "/bze/dao/dao_controller/4", status: 200, body: {controller: MEADOW_ADDRESS, end_reason: "SELF_OWNED", path: [daoFour.body.dao.address, MEADOW_ADDRESS]}});
        network.use("lcd", {path: `/bze/dao/dao_by_address/${MEADOW_ADDRESS}`, status: 200, body: {dao: {...daoTwo.body.dao, id: "12", name: "Meadow DAO", address: MEADOW_ADDRESS, admin: MEADOW_ADDRESS, admin_seq: meadowSeq}}});
    };

    test("a stale nomination is listed greyed out and disabled, with why", async ({page, network}) => {
        nominatedBy(network, "3");
        await openComposer(page);
        await page.getByTestId("add-action").click();
        const stale = page.getByTestId("stale-nomination-4");
        await expect(stale).toBeVisible();
        await expect(stale).toBeDisabled();
        await expect(stale).toContainText("Accept: become the admin of Stakers club");
        await expect(stale.getByTestId("stale-pill")).toHaveText("Stale");
        await expect(stale).toContainText("Out of date: Meadow DAO, which runs Stakers club, changed its admin. Meadow DAO has to nominate again.");
        await expect(page.getByTestId("add-accept-nomination-4")).toHaveCount(0);
    });

    test("a nomination that is still valid is offered, and picking it adds its card at once", async ({page, network}) => {
        nominatedBy(network, "2");
        await openComposer(page);
        await page.getByTestId("add-action").click();
        await expect(page.getByTestId("add-accept-nomination-4")).toContainText("Accept: become the admin of Stakers club");
        await expect(page.getByTestId("stale-nomination-4")).toHaveCount(0);
        await page.getByTestId("add-accept-nomination-4").click();
        await expect(page.getByTestId("action-editor")).toHaveCount(0);
        await expect(page.getByTestId("action-card-title")).toHaveText("Become the admin of Stakers club");
        await expect(page.getByTestId("action-preview")).toHaveText("Founders's proposals will act for Stakers club, its treasury included.");
        await expect(page.getByTestId("action-edit")).toHaveCount(0);
        await expect(page.getByTestId("action-row")).not.toContainText("DAO 4");
    });

    test("the DAO page's notice: Propose accepting opens the composer with the accept action and the title", async ({page, network}) => {
        nominatedBy(network, "2");
        await installFakeKeplr(page, WALLET);
        await page.goto("/dao/2");
        await connectWallet(page);
        const notice = page.getByTestId("nomination-notice-4");
        await expect(notice).toContainText("Stakers club nominated Founders to run it");
        await expect(notice.getByTestId("nomination-notice-pill")).toHaveText("Nominated");
        await expect(notice).toContainText("Accepting needs a proposal.");
        await expect(notice.getByTestId("nomination-notice-view")).toHaveAttribute("href", "/dao/4");
        await notice.getByTestId("nomination-notice-propose").click();

        await expect(page).toHaveURL(/\/dao\/2\/propose$/);
        await expect(page.getByTestId("action-card-title")).toHaveText("Become the admin of Stakers club");
        await expect(page.getByTestId("proposal-title")).toHaveValue("Accept the admin role of Stakers club");
        await expect(page.getByText("Form prefilled to accept Stakers club's nomination. Review it and submit.")).toBeVisible();
    });

    test("the DAO page's notice of a stale nomination: the out-of-date line and View only", async ({page, network}) => {
        nominatedBy(network, "3");
        await installFakeKeplr(page, WALLET);
        await page.goto("/dao/2");
        await connectWallet(page);
        const notice = page.getByTestId("nomination-notice-4");
        await expect(notice.getByTestId("nomination-notice-pill")).toHaveText("Stale");
        await expect(notice).toContainText("Out of date: Meadow DAO, which runs Stakers club, changed its admin. Meadow DAO has to nominate again.");
        await expect(notice.getByTestId("nomination-notice-view")).toBeVisible();
        await expect(notice.getByTestId("nomination-notice-propose")).toHaveCount(0);
    });
});

// The DAO page no longer links them (leaving and joining are proposal actions), but the composer still takes the shortcut links.
test.describe("the join / leave shortcuts", () => {
    test("the DAO page shows a member neither Leave nor Request to join", async ({page}) => {
        await installFakeKeplr(page, WALLET);
        await page.goto("/dao/2");
        await connectWallet(page);
        await expect(page.getByTestId("voters-panel")).toBeVisible();
        await expect(page.getByTestId("member").first()).toBeVisible();
        await expect(page.getByRole("link", {name: /^Leave/})).toHaveCount(0);
        await expect(page.getByRole("button", {name: /^Leave/})).toHaveCount(0);
        await expect(page.getByTestId("request-to-join")).toHaveCount(0);
    });

    test("the DAO page offers Request to join to a wallet that is not a member of an open DAO, opening the composer with it", async ({page, network}) => {
        network.use("lcd", {path: "/bze/dao/dao/2", status: 200, body: founders({members: [STRANGER], config: {...config, open_submission: true}})});
        await installFakeKeplr(page, WALLET);
        await page.goto("/dao/2");
        await connectWallet(page);
        await expect(page.getByTestId("join-note")).toContainText("You're not a member. Proposals here are open to anyone");
        await expect(page.getByTestId("request-to-join")).toHaveAttribute("href", "/dao/2/propose?shortcut=join");
    });

    test("the DAO page offers no Request to join when only members can submit", async ({page, network}) => {
        network.use("lcd", {path: "/bze/dao/dao/2", status: 200, body: founders({members: [STRANGER]})});
        await installFakeKeplr(page, WALLET);
        await page.goto("/dao/2");
        await connectWallet(page);
        await expect(page.getByTestId("member").first()).toBeVisible();
        await expect(page.getByTestId("request-to-join")).toHaveCount(0);
    });

    test("the composer offers Leave to a member, and filling it in shows it prefilled", async ({page}) => {
        await openComposer(page);
        // the shortcuts are their own section above the form, not part of it
        await expect(page.getByTestId("shortcuts-section")).toContainText("Shortcuts");
        await expect(page.getByTestId("proposal-card").getByTestId("shortcut-leave")).toHaveCount(0);
        await page.getByTestId("shortcut-leave").click();
        await expect(page.getByText("Form prefilled to leave Founders. Review it and submit.")).toBeVisible();
        await expect(page.getByTestId("shortcuts-section")).toHaveCount(0);
        await expect(page.getByTestId("action-preview")).toContainText("Remove bze1");
        await expect(page.getByTestId("action-preview")).toContainText("(you)");
        await expect(page.getByTestId("shortcut-applied")).toContainText("Leave Founders");
        await expect(page.getByTestId("shortcut-applied")).toContainText("Prefilled");
        await expect(page.getByTestId("shortcut-join")).toHaveCount(0);
    });

    test("the only member is not offered Leave, and the leave link fills nothing in", async ({page, network}) => {
        network.use("lcd", {path: "/bze/dao/dao/2", status: 200, body: founders({members: [WALLET]})});
        await installFakeKeplr(page, WALLET);
        await page.goto("/dao/2/propose?shortcut=leave");
        await connectWallet(page);
        await expect(page.getByTestId("proposal-title")).toBeVisible();
        await expect(page.getByTestId("proposal-title")).toHaveValue("");
        await expect(page.getByTestId("action-row")).toHaveCount(0);
        await expect(page.getByTestId("shortcut-leave")).toHaveCount(0);
        await expect(page.getByTestId("shortcuts")).toHaveCount(0);
    });

    test("Leave opens the composer with the wallet's removal once: it can be cleared, and a reload starts blank", async ({page}) => {
        await installFakeKeplr(page, WALLET);
        await page.goto("/dao/2/propose?shortcut=leave");
        await connectWallet(page);

        await expect(page.getByTestId("proposal-title")).toHaveValue(/^Remove bze1.* as a member$/);
        await expect(page.getByTestId("action-preview")).toContainText("Remove bze1");
        await expect(page.getByTestId("action-preview")).not.toContainText("Add");
        await expect(page).toHaveURL(/\/dao\/2\/propose$/);
        await expect(page.getByTestId("submit-proposal")).toBeEnabled();

        // everything the link filled in can go
        await page.getByTestId("proposal-title").fill("");
        await page.getByTestId("action-remove").click();
        await expect(page.getByTestId("proposal-title")).toHaveValue("");
        await expect(page.getByTestId("action-row")).toHaveCount(0);
        await expect(page.getByTestId("shortcut-leave")).toBeVisible();

        await page.reload();
        await expect(page.getByTestId("proposal-title")).toBeVisible();
        await expect(page.getByTestId("proposal-title")).toHaveValue("");
        await expect(page.getByTestId("action-row")).toHaveCount(0);
        await expect(page.getByTestId("draft-restored")).toHaveCount(0);
    });

    test("Request to join is for a wallet that is not a member of an open DAO", async ({page, network}) => {
        network.use("lcd", {path: "/bze/dao/dao/2", status: 200, body: founders({members: [STRANGER], config: {...config, open_submission: true}})});
        await installFakeKeplr(page, WALLET);
        await page.goto("/dao/2/propose?shortcut=join");
        await connectWallet(page);

        await expect(page.getByTestId("proposal-title")).toHaveValue(/^Add bze1.* as a member$/);
        await expect(page.getByText("Form prefilled to request joining Founders. Review it and submit.")).toBeVisible();
        await expect(page.getByTestId("action-preview")).toContainText("Add bze1");
        await expect(page.getByTestId("action-preview")).toContainText("(you)");
        await expect(page.getByTestId("shortcut-applied")).toContainText("Request to join Founders");
        // the shortcut keeps its rules, but the form does not explain them
        await expect(page.getByTestId("shortcut-note")).toHaveCount(0);
        await expect(page.getByText(/^Shown /)).toHaveCount(0);
    });

    test("Request to join is not offered when only members can submit", async ({page, network}) => {
        network.use("lcd", {path: "/bze/dao/dao/2", status: 200, body: founders({members: [STRANGER]})});
        await installFakeKeplr(page, WALLET);
        await page.goto("/dao/2/propose");
        await connectWallet(page);
        await expect(page.getByTestId("gate-not-a-voter")).toBeVisible();
        await expect(page.getByTestId("shortcut-join")).toHaveCount(0);
    });

    test("a draft saved by an older version of the page never wins over the shortcut", async ({page}) => {
        await installFakeKeplr(page, WALLET);
        await page.addInitScript(() => window.localStorage.setItem("bze-dao:proposal-draft:2", JSON.stringify({v: 1, title: "Keep me", summary: "", expedited: false, actions: []})));
        await page.goto("/dao/2/propose?shortcut=leave");
        await connectWallet(page);
        await expect(page.getByTestId("proposal-title")).toHaveValue(/^Remove bze1.* as a member$/);
        await expect(page.getByText("Form prefilled to leave Founders. Review it and submit.")).toBeVisible();
        await expect(page.getByTestId("draft-restored")).toHaveCount(0);
    });

    test("without a wallet the link waits for one", async ({page}) => {
        await page.goto("/dao/2/propose?shortcut=join");
        await expect(page.getByTestId("shortcut-needs-wallet")).toBeVisible();
        await expect(page.getByTestId("proposal-title")).toHaveCount(0);
    });
});
