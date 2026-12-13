# e2e fixtures

One JSON file per request the e2e build makes to a mocked host, in the envelope the communities suite documents (`apps/communities/e2e/fixtures/README.md`): `method`, `path` and `query` are the key the mock matches, `status` and `body` the answer. `lcd/` answers `https://lcd.e2e.test`, `agg/` `https://agg.e2e.test`, and `scan/` the app's own `/api/scan/*` route (BZE Scan).

## Origin

- The shell fixtures (bank supply and metadata, epochs, IBC, tradebin, txfeecollector, staking and denom rewards, aggregator tickers and prices) are copies of the communities suite's recordings: the app's assets provider asks for the same.
- `lcd/dao.params.json` is recorded from testnet (chain v8.3.0).
- **Hand-written, not recorded** (testnet has no DAOs yet, and the BFE-368 Scan routes are not deployed): every file in `scan/`, and `lcd/dao.daos*.json`, `lcd/rewards.*.wallet.json`. They follow the Scan DTOs of BFE-353 / BFE-354 / BFE-368 / BFE-423 and the chain's REST shape. When BFE-368 is on testnet, re-record them with `e2e/support/record-fixture.mjs` and diff.

## The data the specs rely on

Four DAOs, ids 4 to 1, newest first (Scan's page size in the app is 20, so the four are one page; the specs that need more pages override the first answer with `network.use` and a larger `total`):

| id | name | type | owner | open proposals |
|---|---|---|---|---|
| 4 | Stakers club | stake | admin-run | 2 |
| 3 | Treasury council | static list | admin-run (admin = the e2e wallet) | 0 |
| 2 | Founders | static list | self-owned | 1 |
| 1 | Beekeepers | stake | admin-run (admin = the e2e wallet) | 0 |

The e2e wallet `bze1qqqpkg3fxqmnu32v2ddxz6r0we7cfzuju395lw` administers DAOs 3 and 1, is a member of 3 and 2, and stakes in staking reward `000000000017`, which DAO 4's electorate uses.

| File | Request |
|---|---|
| `scan/daos.probe-filters.json` | the probe: an invalid `member` address answers 400 on a Scan that has the BFE-368 filters |
| `scan/daos.page-1.json` | the unfiltered list as a numbered page (`page=1&limit=20`, BFE-423): the four DAOs, `total: 4` |
| `scan/daos.cursor-2.json` | the second cursor page (`cursor=c1&limit=20`), what a Scan without BFE-423 answers after a first page with `next_cursor: c1` (the spec overrides the first page to say so) |
| `scan/daos.type-stake.json`, `daos.search-club.json` | `type=stake`, `q=club`, each as page 1 with its `total` |
| `scan/daos.member.wallet.json`, `daos.source.wallet.json` | `member=<wallet>`, `source=sr/000000000017` |
| `scan/daos.pending-admin.wallet.json` | `pending_admin=<wallet>` (My DAOs, "Nominated"): empty; the admin console spec overrides it |
| `lcd/tradebin.market_history.ulmn_testusd.json` | trade history of the one order-book market (copied from the communities suite; the price calculation asks for it depending on timing) |
| `lcd/bank.spendable_balances.wallet.json` | the e2e wallet's balances (none) |
| `lcd/dao.params.json` | x/dao params |
| `lcd/dao.daos_by_admin.wallet.json` | DAOs administered by the wallet |
| `lcd/dao.daos.fallback.json` | the chain's DAO list, newest first (the Scan-down fallback) |
| `lcd/rewards.staking_reward_participant.wallet.json`, `rewards.denom_reward_participations.wallet.json` | the wallet's x/rewards positions |
| `lcd/rewards.all_staking_rewards.dao_sources.json` | hand-written: every staking reward, read with `pagination.limit=500` by the composer's stake sources (one short lock, one other token) |

## The DAO page (BFE-372)

Hand-written as well (testnet still has no DAO): `lcd/dao.dao.{2,4,9}.json` (9 answers the chain's NotFound), `dao.controller.*`, `dao.dao_by_address.*` (404: not a DAO), `dao.proposals.{2,4}`, `dao.voting_power.*.wallet`, `bank.spendable_balances.dao{2,4}`, `rewards.staking_reward.17`, `rewards.staking_reward_participant.dao4` (the DAO account's own stake, left out of the total); `scan/daos.{2,4}` (creation info and the Proposals tab counter: DAO 2 has `proposals_open` + `proposals_total`, DAO 4 only `proposals_open`, as an older Scan), `daos.2.history.page-1` + `daos.2.history.page-2` (numbered, `total` 21, asked with `include=proposals`: every row has `message` and `proposal_id`, page 1 a settle of proposal 8), `accounts.dao2.activity.page-1` + `accounts.dao2.activity.incoming` (the Treasury tab: DAO 2's account activity, all and money in only), `daos.2.history.page2` (cursor `c1`: the page after an older Scan's first one, which the spec answers inline), `dao-votes.wallet` (a vote in DAO 2 and one in DAO 4, to prove the page keeps only its own). DAO 2 "Founders" is a self-owned static list with the e2e wallet and one other member; DAO 4 "Stakers club" is a stake DAO (staking reward 17) run by an outside account that nominated DAO 1's account as successor. Re-record them (and the ui-kit `dao.fixtures.ts`) once testnet has DAOs on v8.3.0.

## The proposal pages (BFE-373)

Hand-written as well: `lcd/dao.proposal.{8,9,10}` (8 a static-list proposal of DAO 2 in voting, 9 an expedited stake proposal of DAO 4 that can be settled early and carries four actions, 10 a passed proposal of DAO 4 whose actions failed, with a retry deadline), `dao.proposal.{11,99}` (the chain's NotFound: 11 is the cleaned-up proposal Scan still has), `dao.ballot.{8,9,10,11}.wallet` (a vote, and the NotFound of none), `dao.ballots.9` (the chain's ballots, read when Scan is down), `dao.join_record.sr17.wallet` (the e2e wallet joined staking reward 17 at block 150, after proposal 9 started at 100: its stake there does not count), `dao.proposals.4.active` (the Scan-down Active filter: both statuses in one request, newest first; the page orders them active first); `scan/dao-proposals.5` and `scan/blocks.1420` (the cancelled proposal 5 of the DAO 4 tab, read by the tab only for its `cancelled_height` 1420, and that block, trimmed to what the app reads: its `time`, 28 Oct 2026, gives "Cancelled on 28 Oct 2026"); `scan/dao-proposals.{8,9,10,11,99}` (the indexed proposal; 10 lists two failed `settles`, the first settle and a retry; 11 has `cleaned_height` and one rejected settle; 8 and 9 send no `settles`, as an older Scan does; 99 is the NotFound), `dao-proposals.{8,9,10,11}.votes` and `.9.votes.yes` (the option filter), each as numbered page 1 with `total` and `option_counts` (the specs answer further pages and an older Scan's cursor pages inline), `daos.4.proposals.{page-1,active,rejected}` (the DAO 4 tab as numbered pages: All active first, `status=active`, `status=rejected`, each with `total` and `status_counts`), `daos.4.proposals.{voting,failed}` (what an older Scan answers one status at a time by cursor, read for the Active fallback when it refuses `active`; the spec answers that Scan's first page inline, with a placeholder row the page leaves out). Re-record them when testnet has DAOs on v8.3.0.

## The self-management actions (BFE-376)

The composer reads a DAO's relations before it opens: `lcd/dao.daos_by_admin.{dao2,dao4}` (the DAOs the DAO account administers; a self-owned DAO lists itself, so DAO 2's answer carries DAO 2 and the composer leaves it out), `scan/daos.pending-admin.{dao2,dao4}` (Scan's `pending_admin` filter: nobody nominated them) and `lcd/rewards.denom_reward_participations.dao4` (the DAO account's own Denom Reward stake, read with the staking rewards for the voters action). Hand-written like the rest; a spec that needs a sub-DAO or a nomination answers these with `network.use`.

| `lcd/circuit.disable_list.json` | x/circuit disable list (the paused-actions guard in `useTx` and the form notices) | synthetic empty list: nothing is paused |
