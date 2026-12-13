# BZE Communities (communities.getbze.com)

Next.js frontend giving every Token Factory token (`factory/` denoms) a dedicated page on the BeeZee blockchain. React 19, Chakra UI v3. Accent color: **green**.

> Commands, env vars, patches, deploy: the **repo root README.md** owns all of that. This file is architecture only.
> Product/business/technical docs: Confluence space `B` → "Communities dApp" page tree. Jira epic: BZE-55.

## Architecture

All shared code comes from `@bze/bze-ui-kit`; this app only contains communities-specific logic and UI. Same pattern as dex/burner/staking: an app-specific `AssetsProvider` extends the lib's base `AssetsContextType`. Storage key version: `'5'`.

### What's local (app-specific)

```
src/
  app/              # Next.js pages (token directory at /, token pages at /token?denom=…) + api/skip proxy
  components/
    directory/      # Token directory (home): search, filters, sort, pages, brand-coloured cards
    token-site/     # The token page as a standalone site; kit/ = communities-only design kit (--ts-* vars),
                    # wallet/ = the token's own wallet drawer (Get/Send/Burn tabs; Get is trade/'s SwapForm) and its settings view (state in hooks/token-site/useTokenWallet)
                    # trade/ = the Trade section: pool price chart (hooks/token-site/usePoolChart, aggregator candles) + Buy/Sell panel; SwapForm (swaps via hooks/token-site/useTokenSwap) is shared with the wallet's Get tab
                    #         + "Liquidity pools" (hooks/token-site/useTokenPools): table of T's pools, inline Add/Remove liquidity forms (math in lib/token-site/liquidity)
                    # stake/ = the Stake section: holders pool (hooks/token-site/useHoldersPool), fixed-term programs (hooks/token-site/useFixedTermPrograms) + the StakeDialog both share
                    # earn/ = "Ways to earn T": programs paying T + other tokens' pools paying T (hooks/token-site/useEarnOpportunities, read by token-site.tsx
                    #         so the header links it only when it renders) as a compact list (5 rows, then "Show all"); the viewer's stakes come first
                    #         (hooks/token-site/useEarnPositions: two address-wide reads + one claimable read per staked holders pool), each with what it lets them claim;
                    #         Stake / Manage (Stake, Claim — disabled with nothing to claim —, Unstake) open the StakeDialog on the *other* token
                    # burn/ = the Burn section (hooks/token-site/useTokenBurn) + BurnForm, shared by the Burn dialog and the wallet's Burn tab;
                    #         raffle.tsx = the burn raffle in its slot (hooks/token-site/useTokenRaffle: joins + per-ticket results, kept in localStorage per wallet+denom for 1h after the last draw, checked on each NewBlock of the shared chain feed with a timer fallback; the slot shows a per-block ticket strip, toasts once the dialog is closed)
                    # fee mode (R12/R13): hooks/token-site/useTokenFeeMode (TokenFeeModeProvider in token-site.tsx) pays fees in T when it's eligible unless opted out
                    #         (communities:feeOptOut:<denom>), applied as a page-only override (ui-kit usePageFeeDenom), never written to the saved setting, dropped on leaving; low-liquidity mode = wallet/bze-fee.tsx notices + wallet/get-bze-panel.tsx (ui-kit useBuyBze)
    ui/             # BeeZee navbar (directory only), color mode, Chakra provider
  contexts/
    assets_context.tsx  # Communities AssetsProvider — extends lib's base AssetsContextType
  hooks/
    useCommunitiesContext.tsx  # Typed wrapper over useAssetsContext() (like staking's useStakingContext)
    useNavigation.tsx          # Route helpers
    useBlockchainListener.tsx  # WebSocket event subscriptions
```

## Release gate

`NEXT_PUBLIC_COMMUNITIES_ENABLED` (`src/lib/app-gate.ts`, hidden by default — only the literal `true` enables the app). `src/app/layout.tsx` swaps the whole app — providers included — for `src/components/under-construction/` when it is off, and the Skip proxy route returns 404. Mainnet (`.env.mainnet.dist`) ships with `false` until the public launch; testnet and local dev leave it on. Baked in at build time.

## Domain rules (short version — Confluence is the authority)

- Only `factory/` denoms get pages; the token page URL carries the denom URL-encoded in the `?denom=` query param (never in the path).
- The token page is a standalone site in the token's on-chain brand kit (`DEFAULT_DENOM_BRANDING` without one): no BeeZee navbar, logo or app links. Its visuals are communities-only components in `components/token-site/` — never restyle ui-kit visual components for it. The directory keeps the shared BeeZee top bar.
- Fee-eligibility (ui-kit `useFeeTokens().isValidFeeDenom`): an AMM pool paired with BZE whose BZE reserve exceeds tradebin `min_native_liquidity_for_module_swap`, and the token not halted. Eligible tokens pay network fees in themselves on their page (switch in the settings panel); the others show the BZE notices, the wallet's BZE row, "Runs on BeeZee" and Get BZE (Skip only).
