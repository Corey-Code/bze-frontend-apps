# BZE Frontend Apps

[![CI](https://github.com/bze-alphateam/bze-frontend-apps/actions/workflows/ci.yml/badge.svg)](https://github.com/bze-alphateam/bze-frontend-apps/actions/workflows/ci.yml)

Turborepo + pnpm monorepo for the BeeZee frontend apps and their shared library.
One repo, one install, no publishing — edit the shared lib and every app sees it instantly.

```
bze-frontend-apps/
├── apps/
│   ├── dex/          → bze-dapp-v2     (the DEX — orderbook + AMM pools)
│   ├── burner/       → bze-burner      (token burner + raffles)
│   ├── staking/      → bze-staking     (staking UI)
│   ├── factory/      → bze-factory     (Token Factory — create/manage tokens, pools, markets, rewards)
│   ├── communities/  → bze-communities (per-token pages for `factory/` denoms)
│   └── dao/          → bze-dao         (DAOs: list, My DAOs; chain v8.3.0 x/dao)
├── packages/
│   └── ui-kit/       → @bze/bze-ui-kit (shared hooks/utils/query/services/UI)
├── pnpm-workspace.yaml   ← workspace globs + overrides + patches + build approvals
├── turbo.json            ← task pipeline (build order, caching, env hashing)
└── package.json          ← root scripts, pins pnpm version
```

All five apps are **Next.js 16 / React 19 / Chakra UI v3** and all consume `@bze/bze-ui-kit`
through the workspace (`"@bze/bze-ui-kit": "workspace:*"`) — **no npm tag/publish/version bump.**

---

## Prerequisites

- **Node** ≥ 20 (Node 24 is fine; the repo pins `engines.node >=20`).
- **pnpm 11** — installed standalone (NOT via `npm i -g pnpm`). The version is pinned in
  `package.json` (`"packageManager": "pnpm@11.6.0"`).
- You do **not** need npm/yarn. Everything goes through pnpm.

---

## Install

From the repo root:

```sh
pnpm install
```

This installs **all** apps + the lib in one shot and links `@bze/bze-ui-kit` into each app.
Run it again after pulling changes or editing any `package.json` / `pnpm-workspace.yaml`.

---

## Develop

> 🛑 **Memory warning:** running several Next dev servers at once can OOM the machine.
> Start **one app at a time** unless you know you have the RAM.

Run any app from the repo root with `pnpm --filter <name> dev`. The pnpm package name
differs from the folder name — use the **name** column:

| App | Folder | `--filter` name | Dev port |
|---|---|---|---|
| DEX         | `apps/dex`         | `bze-dapp-v2`     | 3000 |
| Burner      | `apps/burner`      | `bze-burner`      | 3001 |
| Staking     | `apps/staking`     | `bze-staking`     | 3002 |
| Factory     | `apps/factory`     | `bze-factory`     | 3003 |
| Communities | `apps/communities` | `bze-communities` | 3004 |
| DAO         | `apps/dao`         | `bze-dao`         | 3005 |

```sh
pnpm --filter bze-dapp-v2     dev   # DEX         → http://localhost:3000
pnpm --filter bze-burner      dev   # Burner      → http://localhost:3001
pnpm --filter bze-staking     dev   # Staking     → http://localhost:3002
pnpm --filter bze-factory     dev   # Factory     → http://localhost:3003
pnpm --filter bze-communities dev   # Communities → http://localhost:3004
pnpm --filter bze-dao         dev   # DAO         → http://localhost:3005
```

Each app's dev script bakes in its own port (`next dev --webpack -p <port>`), so you can run
several at once without passing `-- -p`. Local config comes from each app's own `.env` — copy it
from that app's committed `.env.dist` template, which every app now has.

> **Why `dev` uses `--webpack`:** the dev scripts run `next dev --webpack` on purpose.
> The apps rely on webpack `resolve.alias` (see *“The one real gotcha”* below) to force
> single instances of the wallet/wagmi libraries. Next 16's default dev bundler (turbopack)
> mangles those absolute alias paths, which breaks the wallet React context
> (`useInterChainWalletContext must be used within a InterChainProvider`). Webpack dev avoids
> that and matches how the apps build. Don't remove the flag.

Editing `packages/ui-kit` while an app dev server runs: the app hot-reloads. ui-kit is built
with tsup; if a lib change doesn't show up, run its watch build in a second terminal:

```sh
pnpm --filter @bze/bze-ui-kit dev   # tsup --watch
```

---

## Build

Build everything (Turbo runs ui-kit first, then the apps, and caches results):

```sh
pnpm build                                       # = turbo run build
pnpm exec turbo run build --concurrency=1        # build apps one at a time (lower peak memory)
pnpm exec turbo run build --concurrency=3        # build 3 apps at a time (needs the RAM)
```

> **Don't** write `pnpm build -- --concurrency=1`. The `--` makes turbo pass `--concurrency`
> through to each package's build command (tsup/next), which don't understand it and error.
> `--concurrency` is a **turbo** flag, so call turbo directly: `pnpm exec turbo run build --concurrency=N`.

Build a single app (and only its dependencies):

```sh
pnpm --filter bze-dapp-v2 build
```

Re-running `build` with no changes replays from Turbo's cache instantly. The apps build with
`next build --webpack` and output to each app's `.next/`.

Lint / type-check:

```sh
pnpm lint                       # eslint + tsc across the workspace
pnpm --filter bze-burner lint
```

---

## Tests

Unit tests run on **Vitest**. They are part of the CI merge gate: the `test` job in
`ci.yml` is a **required status check** on `develop` and `main` (alongside `build` and
`lint`), so no code reaches a deploy without passing tests.

### Run them

```sh
pnpm test                                  # = turbo run test (ui-kit + every app)
pnpm --filter @bze/bze-ui-kit test         # just the ui-kit suite
pnpm --filter bze-communities test         # just one app's suite
pnpm --filter @bze/bze-ui-kit test:watch   # watch mode while developing
pnpm --filter @bze/bze-ui-kit exec vitest run src/utils/amount.test.ts   # a single file
```

Turbo caches test runs per package — `pnpm test` with no changes replays from cache.
The `test` task depends on `^build`, so an app's tests always run against a freshly
built ui-kit. Every app defines `"test": "vitest run"`; apps with no tests yet still
pass the gate (`passWithNoTests`), so `turbo run test` covers the whole workspace.

### What's covered today

Only `packages/ui-kit` has a suite so far — test files live next to the code they cover
(`src/**/*.test.{ts,tsx}`, node environment by default — component and hook tests opt into jsdom with a `// @vitest-environment jsdom` first line; config in `packages/ui-kit/vitest.config.ts`):

| File | Covers |
|---|---|
| `src/utils/amount.test.ts` | uAmount ↔ amount conversions, price ↔ uPrice exponent shifts, big-number precision (> `MAX_SAFE_INTEGER`), `prettyAmount` formatting, round-trips |
| `src/utils/liquidity_pool.test.ts` | AMM reserve-ratio math (`calculatePoolOppositeAmount`), pool pricing, user share % / USD value, division-by-zero guards |
| `src/utils/fee_conversion.test.ts` | fee-token engine — chain-mirrored `calculateOptimalInputForOutput` (constant product + swap fee, ceil), `estimateFeeInPreferredDenom` reasons (native / estimated / no-pool / low-liquidity / pool-too-small), `resolveFeePayment` charging order (preferred → native fallback → insufficient) with the gas fee reserved first |
| `src/utils/gas_fee.test.ts` | pre-submit gas engine — `GAS_ESTIMATES` table sanity, `estimateGasUsed` (per-item kinds, multi-message sums), `resolveGasPrice` (chain param vs env fallback), `estimateGasFee` mirroring `useTx.simulateFee` (multipliers, rounding, pool conversion + slippage, never below what `useTx` sends), `maxSpendableAmount` (reserve only on the fee denom, floor 0), `canAffordTx` (spend + gas + module fee per denom, fee-only shortfalls) |
| `src/utils/denom.test.ts` | factory / IBC / LP denom classification (legacy `ulp_` **and** hashed `ulp/` formats), native denom, center-truncation |
| `src/utils/validation.test.ts` | endpoint URL validation — **offline paths only** (empty / malformed / wrong protocol); nothing that opens sockets |
| `src/utils/strings.test.ts` | center truncation, leading-zero stripping |
| `src/constants/ecosystem.test.ts` | ecosystem nav list — `NEXT_PUBLIC_ECOSYSTEM_LINK_*` / `_LABEL_*` overrides, `_EXCLUDED` filtering, `getEcosystemApp()` ignoring exclusions, the menu order and the Explorer entry following `NEXT_PUBLIC_EXPLORER_URL` |
| `src/components/app-identity/app-identity.test.tsx` | jsdom: `AppIcon` small/full cut by size and unique gradient ids, `AppLink` / `AppIconButton` (ghost, accent, external mark, new tab, `data-app`, AA contrast per accent), `AppsMenu` (label, icons, coming soon, exclusions) |
| `src/components/sidebar/tx-details-modal.test.tsx` | jsdom: a bridge tx broadcast on BZE links the BZE Explorer, one on another chain keeps Skip's link |

Conventions:
- Pure functions only, no mocks, no network. Anything that needs a live endpoint or a
  wallet does **not** belong in this suite.
- ui-kit targets ES2017, so **no BigInt literals** in tests — write `BigInt(1000)`, not `1000n`.

The **apps** additionally have a component-test harness (jsdom + React Testing Library).
`apps/communities` is the reference suite:

| File | Covers |
|---|---|
| `src/lib/token-directory.test.ts` | pure directory logic — factory-denom filter, alphabetical-by-ticker sort, `getTotalPages` / `pageSlice` (20/page) client-side pagination, `clampPage`, `tokenPagePath()` URL-encoding |
| `src/app/page.test.tsx` | the directory page renders loading / empty / list states, paginates at 20 and advances on **Next**, and links each card to the URL-encoded token page |

Gas-fee-aware MAX buttons (shared engine, see "Gas fees, MAX buttons and balance checks" below) are covered in `apps/dex`:

| File | Covers |
|---|---|
| `src/app/page.test.tsx` | the swap page's **MAX** and percentage presets fill the *spendable* amount (balance minus gas when selling the fee token, full balance otherwise), sized for a 3-hop route |
| `src/components/wallet-send-form.test.tsx` | ui-kit's `WalletSendForm` running the **real** engine (`GAS_ESTIMATES` → `useMaxSpendable` / `useCanAffordTx`): Max keeps the send gas back for BZE, fills the full balance for another token, and an amount that leaves no room for gas shows the fee error |

`apps/staking/src/lib/delegate-amount.test.ts` covers the delegate modal's helpers on top of the engine (`no-fee-reserve` validation, `exceedsSpendable`, rounded-down quick amounts).

### App tests (Vitest + React Testing Library)

Every app under `apps/*` shares one preset, `@bze/vitest-preset` (`packages/vitest-preset`),
so the config never drifts. An app's `vitest.config.ts` is just:

```ts
import { fileURLToPath } from "node:url";
import { createAppVitestConfig } from "@bze/vitest-preset";
export default createAppVitestConfig(fileURLToPath(new URL(".", import.meta.url)));
```

The preset provides: the React plugin (JSX/TSX), a **jsdom** DOM, the `@/*` → `src/*`
alias, test discovery (`src/**/*.test.{ts,tsx}`), `passWithNoTests`, and a shared setup
that registers `@testing-library/jest-dom` matchers and auto-`cleanup()`s between tests.
Tool versions live in one place — the `catalog:` block in `pnpm-workspace.yaml` — and are
referenced by both the preset and each app, so vitest stays a single physical instance.

Guidelines for writing app tests:
- **Extract logic, then test it.** Pull inline page/component logic into a pure,
  React-free `src/lib/*.ts` helper and unit-test that (see `communities/src/lib/token-directory.ts`).
  Keep those helpers free of `next/*` imports so they test in isolation.
- **Import test globals explicitly** — `import { describe, it, expect } from "vitest"` (no
  `globals: true`). This matches ui-kit and keeps ESLint / `next build`'s type-check happy.
- **Component tests** wrap the tree in a minimal `<ChakraProvider value={defaultSystem}>`
  and `vi.mock` the app's context hook (e.g. `useCommunitiesContext`) to feed state —
  no wallet / chain providers needed. See `communities/src/app/page.test.tsx`.
- Test files (`*.test.ts[x]`) and `vitest.config.ts` are excluded from each app's
  `tsconfig.json`, so `next build` never type-checks them.
- **Rendering a ui-kit component in an app test**: apps import the built `dist`, so a
  `vi.mock` of one of *its* dependencies (`@bze/bzejs`, `@interchain-kit/react`, …) does
  not reach the code inside the bundle. Feed it through the real seams instead — wrap it
  in `<SettingsProvider>` + `<AssetsContext.Provider value={…}>` for assets / balances /
  pools, and seed the query layer's localStorage caches with `setInLocalStorage(key, json, ttl)`
  so the param hooks never open a socket. Use the exact key and shape the query reads
  (`CACHE_KEY` and the cache check in `packages/ui-kit/src/query/*_params.ts`, e.g.
  `tradebin_params_v2`, and `txfeecollector_params` with `blockedIbcInbound`): a stale key
  silently falls through to a real request. Call `forbidNetwork()` from
  `@bze/vitest-preset/no-network` in such a file so any request fails the test with its
  URL instead of logging errors after the test ends (which can crash the Vitest worker).
  See `dex/src/components/wallet-send-form.test.tsx`.
- Need setup shared across all apps (a new global matcher, a polyfill)? Add it to the
  preset's `setup.ts` — it runs before every app's tests.

### TODO — next steps (in rough priority order)

- [ ] **Cover the remaining ui-kit utils**: `market.ts`, `charts.ts`, `formatter.ts`,
      `coins.ts`, `ibc.ts`, `address.ts`, `cross_chain.ts`, `staking.ts`, `tx_state.ts`,
      `events.ts` (~1,000 untested lines of pure logic left in `src/utils/`).
- [ ] **Test the storage layer** (`packages/ui-kit/src/storage/` — TTL + key-versioning
      logic is pure enough; needs a localStorage stub, e.g. happy-dom or a manual mock).
- [ ] **Hook tests** with `@testing-library/react` + a `QueryClientProvider` wrapper:
      start with ui-kit query hooks (`useMarkets`, `useBalances`, `usePrices`), then
      app-local hooks (dex: `useLockedLiquidity`; burner: `useRaffles`, `useNextBurning`).
      Requires mocking the query layer (vi.mock on `query/*` or MSW).
- [x] **App component-test harness** — shared `@bze/vitest-preset` (jsdom + RTL) wired
      into all 5 apps; `communities` directory suite is the reference (BFE-41).
- [ ] **Per-app suites** for dex / staking / burner / factory — each is its own follow-up
      story off this harness (see the "App tests" section for the pattern).
- [ ] **Component tests** for form-heavy flows (order placement validation in dex, burn
      flow in burner) — Chakra provider wrapper + `vi.mock`ed context/wallet, per above.
- [ ] **Playwright smoke suite** as a separate CI job: `next build && next start` each
      app, load the main pages, assert no crashes / console errors, with network calls
      mocked via `page.route()` (never hit live chain RPC from CI). This catches the
      "builds fine but white-screens at runtime" class that `next build` misses.
- [ ] **Coverage reporting** (`vitest --coverage`) once there's enough surface to make
      the number meaningful — consider a soft threshold on `packages/ui-kit/src/utils`.
- [ ] **Coverage per app** once each app grows a suite — the `test` script and turbo
      wiring are already in place, so new test files are picked up automatically.

---

## Deploy (production & testnet — Docker)

### One image per app per network

`NEXT_PUBLIC_*` env vars are inlined at **build time**, so testnet and mainnet are
**different builds**. On every push CI (`.github/workflows/docker-publish.yml`) builds
the apps that changed, publishes self-contained Node images (Next.js standalone) to GHCR
and then deploys them. It first runs the PR checks on that commit (`ci.yml` and every
`e2e-*.yml` suite, called as reusable workflows); a red check means no image and no
deploy, on a push and on a manual run alike:

| push to | flavor | build env (in the private deploy repo) | image tag | deployed to |
|---|---|---|---|---|
| `main` | mainnet | `<app>.getbze.com/build.env` | `<sha8>` | `<app>.getbze.com` |
| `develop` | testnet | `testnet-<app>.getbze.com/build.env` | `testnet-<sha8>` | `testnet-<app>.getbze.com` |

Images are named `ghcr.io/bze-alphateam/bze-dapp-<app>` (`dex`, `burner`, `staking`,
`factory`, `communities`, `dao`). Only the apps in `DEPLOYABLE_APPS` (`docker-publish.yml`) are
dispatched to the deploy repo, and on `main` not those in `TESTNET_ONLY_APPS`: `dao` deploys to
`testnet-dao.getbze.com` from `develop`, while its mainnet image is built but not deployed until
mainnet runs chain v8.3.0 (then remove it from that list).

**Only changed apps are built and deployed.** The first job
(`.github/scripts/changed-apps.sh`) compares the pushed commit with the commit each
target is actually running (the tag of its last successful deploy, so a failed deploy or
a skipped run is caught up on the next push) and picks:

- the apps turbo counts as affected since then: a change under `apps/<app>/` hits that
  app, a change under `packages/ui-kit` hits all of them, and a `pnpm-lock.yaml` change
  hits only the apps whose resolved dependencies changed;
- **every** app when anything else that goes into an image changed (`docker/`,
  `.dockerignore`, the root `package.json`, `pnpm-workspace.yaml`, `.npmrc`, the
  workflow or the script itself, any new root file), or when the lookup fails.
  `README.md`, `.gitignore` and the rest of `.github/` never trigger a build.

The run's summary lists the decision for each app. An app that did not change gets no
image for that commit, so rollback tags come from the target's own release history.

### Env files

- **Build-time env is not in this repo.** Each deploy target has a `build.env` in the
  private deploy repo (`bze-alphateam/bze-deploy`, one dir per target). CI checks that
  dir out with the `DEPLOY_REPO_TOKEN` org secret and hands the file to `docker build`
  as a BuildKit secret, mounted as `apps/<app>/.env` for the build step only — it never
  enters the build context, an image layer or a log. Everything in it is public by
  definition (it ends up in the client bundle); **no secrets, ever**. Changing a value
  = PR in the deploy repo + a new image: run `docker-publish` by hand on the deploy
  branch with `apps` set to the app(s) and `deploy` ticked (a push here would skip an
  app whose code did not change).
- `SKIP_API_KEY` is the one runtime-only variable (server-side Skip proxy auth). It is
  **never baked into an image**: production injects it into the container environment.
- `.env.dist` (committed, per app) is the local-dev template (copy to `.env`) and what
  the PR merge gate (`ci.yml`) builds with. It holds testnet values.
- **Release gate for `apps/communities`:** `NEXT_PUBLIC_COMMUNITIES_ENABLED` — the app is
  hidden unless it is the literal `true`. A hidden build serves the "under construction"
  placeholder on every route — no providers, no wallet/RPC traffic, Skip proxy answers
  404. It exists so `develop` can merge into `main` before the app is public: the
  mainnet `build.env` keeps it `false`, `.env.dist` and the testnet `build.env` set
  `true`. Launching communities.getbze.com is a one-line change to the mainnet
  `build.env` in the deploy repo (the value is baked in at build time, so it needs a new
  image, not a container restart).
- **BeePocket gate (every app):** `NEXT_PUBLIC_BEEPOCKET_ENABLED` — BeePocket is
  connectable only when it is the literal `true`. Any other value, or no value, keeps it
  in the wallet picker greyed out with a "Coming soon" label, and the wallet manager never
  receives it, so no path connects it (a stored BeePocket choice from an earlier visit is
  dropped on load). `.env.dist` and the testnet `build.env` files set `true`; the mainnet
  `build.env` files leave it unset until launch, which is then a one-line change per app
  plus a new image.
- **Public origin for `apps/communities`:** `NEXT_PUBLIC_SITE_URL` is the base of the
  head's absolute URLs (canonical, `og:url`, `og:image`). Unset, it falls back to
  `https://communities.getbze.com`, so the testnet `build.env` must set its own origin.
  Testnet builds (`NEXT_PUBLIC_CHAIN_IS_TESTNET=true`) also ask search engines not to
  index them.
- **Share image version (every app, nothing to set):** `next.config.ts` hashes
  `public/images/og-image.png` at build time (`shareImageVersion` from
  `@bze/bze-ui-kit/server`) and inlines it as `NEXT_PUBLIC_OG_IMAGE_VERSION`; the layout
  serves `og:image` / `twitter:image` as `/images/og-image.png?v=<hash>`. Link previews
  (Discord, X, Telegram) cache the image by URL, so replacing the file is enough to show the
  new one. Each app's `share-image.test.ts` (communities: `site-head.test.ts`) checks it.

### Build locally (what CI does)

```sh
docker build -f docker/prod/Dockerfile \
  --build-arg APP=dex --build-arg PKG=bze-dapp-v2 \
  --secret id=build_env,src=apps/dex/.env.dist .
```

`APP` is the directory under `apps/`, `PKG` its `package.json` name, and the `build_env`
secret is the env file to build with (`.env.dist` for a testnet-flavoured local build, or
a target's `build.env` from the deploy repo). The container serves on port 3000.

### Releasing

Deploys are **push-based**: after pushing its image, each build job dispatches the deploy
repo's `deploy` workflow for its target (`deploy <app> <tag>`) and waits for it — that
workflow runs the blue/green, health-gated release script on the server through an SSH
gate. Merging to `develop` deploys testnet and merging to `main` deploys mainnet, within
minutes; a failed release turns both runs red and the previous tag stays live. This repo
is public, so its logs only say whether a deploy succeeded; the run itself is in the deploy
repo's Actions, and nothing is commented on PRs. Rollback = re-run the deploy workflow
with an older tag from the target's release history (or revert on the branch). A manual
`workflow_dispatch` of `docker-publish` builds the apps in its `apps` input (`all` or a
list such as `dex,staking`) and deploys them only when `deploy` is ticked, and only from
`main` or `develop`. Nothing in this repo touches the server.

---

## How the shared lib works

- `@bze/bze-ui-kit` lives in `packages/ui-kit` and is consumed via `"workspace:*"`. **Never bump a
  version or publish to npm** for internal use — editing the source is enough.
- Apps must keep `transpilePackages: ["@bze/bze-ui-kit"]` in their `next.config.ts` (already set).
- The lib's runtime deps (React, Chakra, interchain-kit, wagmi, bzejs, …) are **peerDependencies**
  — provided by each app, not bundled by the lib. Keep app versions aligned with the lib's peers.

### Gas fees, MAX buttons and balance checks

Every form that sends a transaction goes through one shared engine in ui-kit (BFE-56) — no app
keeps its own fee reserve:

- **`useTxFeeDenom()`** — the denom the tx fee is *really* paid in: the Settings fee token when its
  BZE pool is deep enough (the same `isValidFeeDenom` rule `useTx.simulateFee` applies), BZE
  otherwise. Every check below uses this, never the raw Settings value.
- **`useGasFeeEstimate(spec)`** — pre-submit gas fee for a transaction shape: `'send'`,
  `{kind: 'fill-orders', count: 3}`, `['create-denom', 'mint', …]`. Pure core in
  `src/utils/gas_fee.ts`: `GAS_ESTIMATES[kind]` (measured `gas_used`, rounded up) × gas
  multiplier × gas price (chain `validator_min_gas_fee` param, env fallback — `resolveGasPrice`,
  shared with `useTx`), converted through the fee token's pool with the same slippage / non-native
  multiplier `useTx` uses, so the estimate is never below what `useTx` sends.
  `useGasFeeEstimator()` returns the same as a function for shapes only known at submit time.
  A factory token paying the fee may carry a v8.3.0 `gas_surcharge` (`getDenomConfig`, cached
  5 minutes, zero on v8.2.0 nodes): the chain multiplies that token's gas price by
  `1 + gas_surcharge`, so `useTx` and the estimate multiply the converted fee by it too, apart
  from the slippage buffer. The estimator reports `isLoading` until the surcharge is in.
- **`useMaxSpendable(denom, spec)`** — what a MAX / ALL / 100 % button may fill in: the balance
  minus the gas fee *only* when `denom` is the tx fee denom (floored at 0), the full balance
  otherwise. `inputValue` is ready for an input.
- **`useCanAffordTx({spec, spend, moduleFee})`** — pre-submit affordability in the chain's charging
  order (gas first, then module fee, then the amount) with a ready-to-show `message`; forms gate
  their submit button on `canAfford`. Pure core: `canAffordTx`.
- **`useFeeEstimate(fee, {gasFee})`** / **`FeeEstimateRow txKind=…`** — module fees (trading,
  creation) estimated in the fee token; with a `gasFee` the balance status reserves the gas first
  and the details dialog names it.

Kinds that move a non-fee asset (undelegate, redelegate, remove liquidity, lock LP shares) keep the
full amount on MAX but still check the fee-denom balance for gas. Deposits / Buy BZE sign on a
foreign chain (the wallet sets that chain's fee), so their MAX deliberately fills the full balance.
**Re-measure `GAS_ESTIMATES` after a chain upgrade** — `gas_used` of recent txs per type, e.g.
`GET /cosmos/tx/v1beta1/txs?query=message.action='/bze.tradebin.MsgCreateOrder'` (BZE type URLs have
no version segment).

---

## Common tasks

### Add a new shared export to ui-kit
Add the code under `packages/ui-kit/src/…`, then export it from `src/index.ts` (the barrel).
Apps import it from `"@bze/bze-ui-kit"`. No publish, no version bump.

### Add a dependency to an app
```sh
pnpm --filter bze-dapp-v2 add some-package
```
If an app imports a package, it must **declare** it (pnpm is strict — no “phantom” deps that only
work because something else pulled them in). If a build fails with `Cannot find module 'x'`, add `x`
to that app's `package.json` and reinstall.

### Add a brand-new app
1. Create `apps/<name>/` (copy an existing app's `next.config.ts` so you inherit the singleton
   aliasing + connector stubs).
2. Set `"@bze/bze-ui-kit": "workspace:*"` in its `package.json`; make `dev` = `next dev --webpack`
   with a free port, and `build` = `next build --webpack`.
3. Commit a `.env.dist` template (CI copies it to `.env` to seed the merge-gate build). The
   mainnet/testnet `build.env` files the Docker builds bake in live in the private deploy repo.
4. `pnpm install`. The workspace picks the app up automatically via the `apps/*` glob, and so does
   Turbo.
5. **Add the app to the hardcoded lists that the glob doesn't cover** — easy to miss:
   - `.github/workflows/ci.yml` — two `for app in dex burner staking factory communities dao` loops
     (env seeding in `build`, and the per-app ESLint in `lint`). Miss the first and the app builds
     with no env; miss the second and its files are never linted.
   - `.github/workflows/docker-publish.yml` — the `APPS` list (`<app dir>:<package name>`) in
     the `changes` job.
   - `.github/workflows/docker-publish.yml` — `DEPLOYABLE_APPS` too, once the app's deploy targets
     exist on the server (an app outside it gets its image built, never dispatched).
   - the private ops repo — deploy dir with `build.env`, port pair, vhost, gate allowlist entry
     (see *Deploy* above).

### Pin / override a dependency version everywhere
Edit `overrides:` in `pnpm-workspace.yaml` (NOT `package.json` — pnpm 11 ignores the package.json
`pnpm.overrides` field). Current pins: `axios`, the `wagmi`/`@wagmi/core`/`@wagmi/connectors`/`viem`
set, and `@interchain-kit/store` — these keep the tree on known-good versions.

### Automated dependency updates (Dependabot)
`.github/dependabot.yml` covers **only** the three chain-registry metadata packages
(`chain-registry`, `@chain-registry/types`, `@chain-registry/utils`): one grouped PR, at most once a
week, targeting `develop`, patch/minor only. Everything else in this repo is bumped by hand on
purpose — the wagmi/viem set, `@interchain-kit/store` and the test-tooling catalog are pinned to
known-good versions and must not move on their own.

Two things to know: GitHub reads the config from the **default branch** (`main`), so changes to it
only take effect once they are promoted there; and Dependabot does not touch `peerDependencies`,
which is why ui-kit's chain-registry peers are caret ranges — a pinned peer would silently drift
away from the bumped `devDependencies`.

### Patches to node_modules
Handled natively by pnpm via `patchedDependencies:` in `pnpm-workspace.yaml` (we no longer use
`patch-package`). **No patches are active.** Both `@interchain-kit/store` fixes we used to patch
locally are upstream:

- signOptions (`preferNoSetFee` kept, so Keplr no longer overrides fees paid in non-native denoms),
  since store 0.9.3;
- the stuck `NotExist` restore (one page load where Keplr was injected late left that browser on
  "Keplr not installed" for good, and Connect did nothing), plus the swapped `getChainWalletState`
  arguments in `ChainWalletStore`, since store 0.10.1. Keep store at 0.10.1 or later. Regression test:
  `packages/ui-kit/src/storage/interchain-kit-store.test.ts`.

To add a patch, run `pnpm patch <pkg>@<version>`, edit, then `pnpm patch-commit`, which writes the
file under `patches/` and the `patchedDependencies:` entry.

### Native build scripts (sharp, esbuild, secp256k1, …)
pnpm 11 blocks postinstall build scripts until approved. Approved packages are listed under
`allowBuilds:` in `pnpm-workspace.yaml`. If install warns about an *ignored build*, add the package
there with `: true` and reinstall.

---

## The one real gotcha (read this if wallet/context breaks)

Under pnpm's strict (non-flat) `node_modules`, a package with peer deps can end up **duplicated** —
two physically separate copies of the same version. For React-context libraries that's fatal: a
provider rendered from one copy isn't visible to a hook imported from the other, e.g.
`useInterChainWalletContext must be used within a InterChainProvider`.

Fix already in place: each app's `next.config.ts` has a `SINGLETONS` list
(`@interchain-kit/react`, `@interchain-kit/core`, `wagmi`, `@wagmi/core`) aliased to that app's
single copy via `resolve.alias` (webpack) / `resolveAlias` (turbopack). If you upgrade the wallet
stack and a new context-bearing package starts duplicating (symptom: a “must be used within …
Provider” error), add it to that `SINGLETONS` array. To check for duplicates:

```sh
ls -d node_modules/.pnpm/<pkg>@* | sort   # more than one dir for a single version = duplicated
```

---

## Troubleshooting quick reference

| Symptom | Cause | Fix |
|---|---|---|
| corepack `Cannot find matching keyid` crash | a corepack pnpm shim is shadowing your standalone pnpm | ensure your standalone pnpm is first on `PATH` (reinstall via pnpm's standalone installer if needed) |
| `must be used within a …Provider` | duplicate React-context instance | add the package to `SINGLETONS` in the app's `next.config.ts` |
| `Cannot find module 'x'` at build | phantom dependency (imported but not declared) | `pnpm --filter <app> add x` |
| install warns *ignored build scripts* | pnpm 11 build-script gate | add pkg to `allowBuilds:` in `pnpm-workspace.yaml`, reinstall |
| weird transitive version after fresh install | version drift (no lockfile pin) | pin it in `overrides:` and commit `pnpm-lock.yaml` |
| machine freezes / OOM | too many Next dev servers at once | run one app at a time |

**Always commit `pnpm-lock.yaml`** — it's what keeps everyone (and the server) on identical,
known-good dependency versions.
