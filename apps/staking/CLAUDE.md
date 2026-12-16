# BZE Staking (staking.getbze.com)

Next.js staking frontend for the BeeZee blockchain. React 19, Chakra UI v3.

> Commands, env vars, patches, deploy: the **repo root README.md** owns all of that. This file is architecture only.

## Architecture

All shared code comes from `@bze/bze-ui-kit`; this app only contains staking-specific logic and UI. Same pattern as dex/burner: an app-specific `AssetsProvider` extends the lib's base `AssetsContextType`.

### What's local (app-specific)

```
src/
  app/              # Next.js pages (staking dashboard, /governance, /governance/[id]) + app/api routes (skip proxy, scan proxy)
  components/
    staking/        # Staking-specific UI
    governance/     # Governance UI: list (tally bar, cards, finished list, rules), markdown, vote-flow (dialog / phone sheet), proposal/ (page panels)
    ui/             # Small local UI pieces
  contexts/
    assets_context.tsx  # Staking AssetsProvider — extends lib's base AssetsContextType
  hooks/
    useStakingContext.tsx      # Typed wrapper over useAssetsContext() (like burner's useBurnerContext)
    useNativeStakingData.tsx   # Validator delegation and staking data
    useNavigation.tsx          # Staking route helpers
    useBlockchainListener.tsx  # WebSocket event subscriptions
    useGovernance.ts           # Gov params, open proposals + live tallies (60 s poll while visible), finished pages
    useProposal.ts             # One proposal + params + bonded tokens; live tally polled only while voting
    useVoter.ts                # Connected wallet: voting power (bonded validators only), its vote + its validators' votes per open proposal
    useIsPhone.ts              # Below `md`, for markup that differs by width (dialog vs bottom sheet)
    useOpenProposalsSummary.ts # Open proposals + the wallet's own votes and power for the nav badge / dashboard banner; module-wide store, one load per 60 s shared by all consumers, invalidated by the vote flow
  components/guardian/ + lib/guardian/ + query/guardian.ts
                    # Unlisted /guardian page (noindex, no nav link): one form per x/guardian emergency message, pure builders
                    # mirroring the chain's checks, review step, direct signing via useBZETx; locks forms only on a confirmed guardian mismatch.
                    # Its last section (gov-undo-form.tsx + lib/guardian/undo.ts) builds one x/gov v1 MsgSubmitProposal undoing what is in
                    # effect (circuit reset first, unblock, reopen, resume, tradebin unhalt, ratelimit update), signed by the gov module
                    # account; any wallet may submit it, deposit rules from the gov params, proposal id from the submit_proposal event
  lib/
    scan-proxy.ts   # Server side of /api/scan: forwards Scan's proposal list + pages, keeps decided ones forever
    governance/     # Pure gov helpers: scan (Scan's proposal API mapped onto the chain's shapes), tally + checks, kind/title, dates, describe/ (Scan's message describers), details (deposit, final checks, timeline), voter (power, votes, vote choices), summary (badge count, banner copy), safeUrl
  query/
    proposals.ts    # Proposal list + pages: BZE Scan first, the chain as fallback; decided proposals kept for the session
```

### Look (Hive Glow)

- The dashboard opens with the home hero ("Stake BZE, earn N% APR", `HeroGlow` + `HomeHero`) and the open-proposal card on its right (`governance-callout.tsx`, a `FeaturedCard`); inner pages start with `components/ui/layout/inner-hero.tsx`. Loading draws shimmer (`validators-loading.tsx`, the overview's skeleton tiles), never a spinner on a blank page.
- Every icon is the Staking colour. Stake / Delegate / Claim are the soft button, Undelegate / Redelegate the neutral outline (`components/ui/staking/parts.tsx`); each dialog's main action is the `primary` button (the deeper Staking pair from the system). The four delegation dialogs share `components/ui/staking/dialog.tsx` (frame, inset row, amount field, quick amounts).
- Validator logos get a 1 px Staking-tinted ring; without one, a neutral disc with the moniker's initials (`validator-avatar.tsx`).
- Tally colours (`tally-bar.tsx` `TALLY_COLORS`): Yes `hg.up`, No `hg.down`, No with veto `hg.warning` (amber, never orange), Abstain `hg.flat`. Amber also marks the unbonding "Nd left" tag, the undelegate lock-up notice and the veto warning. Proposal statuses map to `app` / `success` / `danger` / `neutral` (`statusInfo`, `governance/pills.tsx`).

Proposals (the open and finished lists, a proposal page) come from BZE Scan's API through the app's own `/api/scan` route (Scan sends no CORS headers for this app): the chain's `proposal_status` filter scans a node's whole proposal archive and took 15 s on mainnet. A decided proposal never changes, so the route keeps it in memory for good and marks it immutable; anything open is always read fresh. When Scan is down, the open proposals and a proposal page fall back to the chain's REST, so voting never depends on Scan; the finished list shows a retry. Everything else (params, tallies, votes, delegations) reads x/gov v1 through ui-kit's `query/gov.ts`, which returns the chain's REST JSON as is (`types/gov.ts`: string ids, RFC 3339 times, enum names). Deposit-period proposals are never shown. BZE Scan links use ui-kit's `getExplorerProposal*URL` (`NEXT_PUBLIC_EXPLORER_URL`). A proposal's summary is untrusted: it only goes through `components/governance/markdown.tsx` (no raw HTML, `safeUrl`, images as links). `lib/governance/describe/` and `markdown.tsx` are ports of BZE Scan's `ui/src/render/proposals` and markdown component; keep them in step. Test fixtures are real mainnet proposals (`lib/governance/fixtures/`).

Voting: `useVoter` layers the wallet's data on top of the wallet-free `useGovernance` / `useProposal`; a validator votes from its own account (`valoperToAccountAddress` in ui-kit). `vote-flow.tsx` sends one gov v1 `MsgVote` through `useSDKTx` (amino by default) and, on success, the page re-reads the vote and the tally, and `invalidateOpenProposalsSummary()` refreshes the nav badge and the dashboard banner (`governance-callout.tsx`, rendered in `StakingOverview`'s `callout` slot).
