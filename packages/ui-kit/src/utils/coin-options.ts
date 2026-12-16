import BigNumber from 'bignumber.js';
import type {Asset} from '../types/asset';
import {TOKEN_LOGO_PLACEHOLDER} from '../constants/placeholders';
import {isLpDenom, truncateDenom} from './denom';
import {prettyAmount, uAmountToBigNumberAmount} from './amount';

// The data side of `CoinPicker`: plain options, how they are built from assets and how they are ordered.
// Everything here is pure, so a host can build its list however it likes (every coin, a treasury, a pool's pair).

/** One coin a `CoinPicker` can offer. */
export interface CoinOption {
    /** The chain denom; the value the picker hands back. */
    denom: string;
    ticker: string;
    name: string;
    /** The logo URL; absent: a letter disc. */
    logo?: string;
    /** The type pill: "Native", "Factory", "IBC" or "LP". */
    type?: string;
    /** More pills after the type, e.g. "Yours", "Verified". */
    badges?: string[];
    /** The amount shown on the right when the picker shows balances (display text, e.g. "250,000"). */
    balance?: string;
    /** The balance as a number, for sorting by amount (display units). */
    balanceValue?: BigNumber;
    /** One short line under the name, e.g. why a coin is suggested. */
    note?: string;
    /** Set: the coin is listed but cannot be picked, and this says why. */
    disabledReason?: string;
    verified?: boolean;
}

/** A coin pinned on top of the list, with the line that says why. */
export interface CoinPin {
    denom: string;
    note?: string;
}

/** The two parts of a list: the pinned (suggested) coins, then the rest. */
export interface OrderedCoins {
    pinned: CoinOption[];
    rest: CoinOption[];
}

/** A coin's option: ticker, name, logo (a placeholder logo counts as none) and type pill. */
export const coinOptionFromAsset = (asset: Asset, extra: Partial<CoinOption> = {}): CoinOption => ({
    denom: asset.denom,
    ticker: asset.ticker,
    name: asset.name,
    logo: asset.logo && asset.logo !== TOKEN_LOGO_PLACEHOLDER ? asset.logo : undefined,
    type: asset.type,
    verified: asset.verified,
    ...extra,
});

/** The option of a coin nobody knows (a denom set by an old proposal, say): the denom stands in for its names. */
export const unknownCoinOption = (denom: string, ticker?: string): CoinOption => ({
    denom,
    ticker: ticker || truncateDenom(denom),
    name: ticker || truncateDenom(denom),
    type: isLpDenom(denom) ? 'LP' : undefined,
});

export interface BuildCoinOptionsInput {
    /** Include LP shares (they carry an "LP" type pill). Default false. */
    includeLP?: boolean;
    /** Denoms never offered. */
    excludeDenoms?: string[];
    /** Hide coins halted by governance. Default false. */
    excludeHalted?: boolean;
    /** Keep coins with no supply. Default false (a coin nobody holds is never useful). */
    includeEmpty?: boolean;
    /**
     * Whose balance each option shows: base amounts by denom (the wallet's, a DAO treasury's…). Coins missing
     * from the map show 0.
     */
    balances?: Record<string, string>;
    /** With `balances`: only the coins the map holds a positive amount of. Default false. */
    heldOnly?: boolean;
    /** More pills for a coin ("Yours", say). */
    badges?: (asset: Asset) => string[];
}

const positive = (amount?: string): boolean => {
    if (!amount) return false;
    const n = new BigNumber(amount);
    return n.isFinite() && n.isGreaterThan(0);
};

/** The options of a set of assets, filtered as asked, in the order given. */
export const buildCoinOptions = (assets: Asset[], input: BuildCoinOptionsInput = {}): CoinOption[] => {
    const excluded = new Set(input.excludeDenoms ?? []);
    const out: CoinOption[] = [];
    for (const asset of assets) {
        if (excluded.has(asset.denom)) continue;
        if (!input.includeLP && isLpDenom(asset.denom)) continue;
        if (input.excludeHalted && asset.halted) continue;
        if (!input.includeEmpty && !(asset.supply > BigInt(0))) continue;
        const extra: Partial<CoinOption> = {};
        if (input.balances) {
            const base = input.balances[asset.denom] ?? '0';
            if (input.heldOnly && !positive(base)) continue;
            const value = uAmountToBigNumberAmount(base, asset.decimals);
            extra.balance = prettyAmount(value);
            extra.balanceValue = value;
        }
        const badges = input.badges?.(asset) ?? [];
        if (badges.length > 0) extra.badges = badges;
        out.push(coinOptionFromAsset(asset, extra));
    }
    return out;
};

/** A–Z by name, then by ticker (case-insensitive). */
export const byCoinName = (a: CoinOption, b: CoinOption): number =>
    a.name.localeCompare(b.name, undefined, {sensitivity: 'base'}) || a.ticker.localeCompare(b.ticker, undefined, {sensitivity: 'base'});

/** The largest balance first (no balance counts as zero), then A–Z by name. */
export const byCoinBalance = (a: CoinOption, b: CoinOption): number => {
    const x = a.balanceValue ?? new BigNumber(0);
    const y = b.balanceValue ?? new BigNumber(0);
    return (y.comparedTo(x) || 0) || byCoinName(a, b);
};

export interface OrderCoinsInput {
    options: CoinOption[];
    /** Coins on top, in this order; a denom listed twice, or missing from `options` without a `fallback`, is skipped. */
    pinned?: CoinPin[];
    /** The coin picked now ('' = none). It is always listed, even when `options` leaves it out. */
    current?: string;
    /** Pin the current coin under the others when it isn't pinned already. Default true. */
    pinCurrent?: boolean;
    /** The line of a current coin moved up. Default "Set now". */
    currentNote?: string;
    /** The option of a denom `options` lacks (the current coin, a pinned one). Default: `unknownCoinOption`. */
    fallback?: (denom: string) => CoinOption;
    /** The order of the rest. Default A–Z by name; `null` keeps the order of `options`. */
    compare?: ((a: CoinOption, b: CoinOption) => number) | null;
}

/**
 * The list a picker shows: the pinned coins (de-duplicated, in the order asked, the current one last), then every
 * other option sorted. The current coin is always there, even when it is filtered out of `options` (an LP share
 * an old proposal set, say).
 */
export const orderCoins = (input: OrderCoinsInput): OrderedCoins => {
    const byDenom = new Map(input.options.map((o) => [o.denom, o]));
    const fallback = input.fallback ?? ((denom: string) => unknownCoinOption(denom));
    const taken = new Set<string>();
    const pinned: CoinOption[] = [];
    for (const pin of input.pinned ?? []) {
        if (!pin.denom || taken.has(pin.denom)) continue;
        const option = byDenom.get(pin.denom) ?? (input.fallback ? input.fallback(pin.denom) : undefined);
        if (!option) continue;
        taken.add(pin.denom);
        pinned.push(pin.note ? {...option, note: pin.note} : option);
    }
    const current = input.current ?? '';
    const extra: CoinOption[] = [];
    if (current && !taken.has(current)) {
        const option = byDenom.get(current) ?? fallback(current);
        if (input.pinCurrent ?? true) {
            taken.add(current);
            pinned.push({...option, note: input.currentNote ?? 'Set now'});
        } else if (!byDenom.has(current)) {
            extra.push(option);
        }
    }
    const rest = [...input.options.filter((o) => !taken.has(o.denom)), ...extra];
    const compare = input.compare === undefined ? byCoinName : input.compare;
    if (compare) rest.sort(compare);
    return {pinned, rest};
};

/** The options whose ticker, name or denom contains the term (trimmed, any case). An empty term keeps them all. */
export const searchCoins = (options: CoinOption[], term: string): CoinOption[] => {
    const t = term.trim().toLowerCase();
    if (!t) return options;
    return options.filter((o) => o.ticker.toLowerCase().includes(t) || o.name.toLowerCase().includes(t) || o.denom.toLowerCase().includes(t));
};
