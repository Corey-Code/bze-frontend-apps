import {addDebounce, cancelDebounce, parseCoins, type TendermintEvent} from "@bze/bze-ui-kit";

// Live updates of a token page (Staked and the activity list) from the shared chain feed's
// NewBlock notifications.
//
// A block "touches" token T when one of its transactions (block-level events are left out:
// epoch payouts are not anyone's transaction):
// - moves T: a `transfer` event whose `amount` holds T (sends, swaps, stakes, unlocked exits);
// - leaves or joins T's holders pool: a `bze.rewards.DenomReward*Event` whose `denom` is T
//   (a locked exit moves no coins at send time, so only this event tells it);
// - leaves a reward program staking T: a `bze.rewards.StakingRewardExitEvent` names only its
//   `reward_id`, so the program's staking denom is looked up (`programDenoms`).

/** The shared chain feed query of every new block. */
export const NEW_BLOCK_QUERY = "tm.event='NewBlock'";
const DENOM_REWARD_EVENT_PREFIX = "bze.rewards.DenomReward";
const STAKING_REWARD_EXIT_EVENT = "bze.rewards.StakingRewardExitEvent";

type TxResults = ({ events?: TendermintEvent[] } | null)[];
type NewBlockValue = {
    block?: { header?: { height?: unknown } };
    result_finalize_block?: { tx_results?: TxResults };
    txs_results?: TxResults;
};

const blockValue = (result: unknown): NewBlockValue | undefined =>
    (result as { data?: { value?: NewBlockValue } } | undefined)?.data?.value;

/** The height of a NewBlock notification, if it carries one. */
export function newBlockHeight(result: unknown): number | undefined {
    const value = Number(blockValue(result)?.block?.header?.height);
    return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

/** The events of a NewBlock notification's transactions (CometBFT 0.38 shape, pre-0.38 fallback). */
export function newBlockTxEvents(result: unknown): TendermintEvent[] {
    const value = blockValue(result);
    const txResults = value?.result_finalize_block?.tx_results ?? value?.txs_results ?? [];
    return txResults.flatMap((tx) => tx?.events ?? []);
}

// Typed-event attribute values are JSON-quoted strings ("\"factory/…\""); plain ones pass.
const unquote = (value: string | undefined): string | undefined => {
    if (value === undefined) return undefined;
    try {
        const parsed = JSON.parse(value);
        return typeof parsed === "string" ? parsed : value;
    } catch {
        return value;
    }
};

const attribute = (event: TendermintEvent, key: string): string | undefined =>
    unquote(event.attributes.find((a) => a.key === key)?.value);

const movesDenom = (event: TendermintEvent, denom: string): boolean => {
    if (event.type !== "transfer") return false;
    const amount = attribute(event, "amount");
    if (!amount) return false;
    try {
        return parseCoins(amount).some((coin) => coin.denom === denom);
    } catch {
        return false;
    }
};

/** The reward ids of the reward-program exits among `events`. */
export function programExitIds(events: TendermintEvent[]): string[] {
    return events
        .filter((event) => event.type === STAKING_REWARD_EXIT_EVENT)
        .map((event) => attribute(event, "reward_id"))
        .filter((id): id is string => Boolean(id));
}

/**
 * Whether transaction `events` touch `denom` (see the top of this file). `programDenoms` maps a
 * reward id to its staking denom; an exit of a program it doesn't know doesn't count.
 */
export function eventsTouchToken(
    events: TendermintEvent[],
    denom: string,
    programDenoms: ReadonlyMap<string, string>,
): boolean {
    if (!denom) return false;
    return events.some((event) => {
        if (movesDenom(event, denom)) return true;
        if (event.type.startsWith(DENOM_REWARD_EVENT_PREFIX)) return attribute(event, "denom") === denom;
        if (event.type === STAKING_REWARD_EXIT_EVENT) {
            const id = attribute(event, "reward_id");
            return id !== undefined && programDenoms.get(id) === denom;
        }
        return false;
    });
}

/** How long updates wait: `quietMs` after the last transaction, `maxWaitMs` at most while they keep coming. */
export interface LiveTiming {
    quietMs: number;
    maxWaitMs: number;
}

/** Staked is a chain read: it is right as soon as the block is. */
export const STAKED_TIMING: LiveTiming = {quietMs: 2_000, maxWaitMs: 10_000};

/** Activity is read from Scan, which indexes a block a few seconds after it. */
export const ACTIVITY_TIMING: LiveTiming & { retryMs: number } = {quietMs: 3_000, maxWaitMs: 10_000, retryMs: 5_000};

export interface LiveUpdater {
    /** A transaction touching the token landed at `height`. */
    onTokenTx: (height: number) => void;
    /** Drops whatever is pending (the page closed). */
    stop: () => void;
}

let updaterCount = 0;
// Each updater debounces under its own names, so two pages (or a page closing) never cancel each other.
const debounceName = (purpose: string) => `token-live:${purpose}:${++updaterCount}`;

/** Re-reads Staked once per burst of transactions (and at least every `maxWaitMs` during one). */
export function createStakedUpdater(reload: () => void | Promise<void>, timing: LiveTiming = STAKED_TIMING): LiveUpdater {
    const name = debounceName("staked");
    return {
        onTokenTx: () => {
            void addDebounce(name, timing.quietMs, () => void reload(), {maxWait: timing.maxWaitMs});
        },
        stop: () => void cancelDebounce(name),
    };
}

export interface ActivityUpdaterDeps {
    /** Refetches the activity lists (Scan reads). */
    refetch: () => void | Promise<void>;
    /** The newest block Scan has indexed; undefined when it can't be told. */
    scanHeight: () => Promise<number | undefined>;
}

/**
 * Refetches the activity once per burst of transactions, `quietMs` after the last one (at least
 * every `maxWaitMs`). When Scan hasn't reached the newest such transaction's block yet, it waits
 * `retryMs` and refetches once more, whatever Scan says then.
 */
export function createActivityUpdater(
    {refetch, scanHeight}: ActivityUpdaterDeps,
    timing: LiveTiming & { retryMs: number } = ACTIVITY_TIMING,
): LiveUpdater {
    const name = debounceName("activity");
    const retryName = debounceName("activity-retry");
    let newest = 0;
    let stopped = false;

    const run = async () => {
        const wanted = newest;
        void cancelDebounce(retryName);
        const indexed = await scanHeight().catch(() => undefined);
        if (stopped) return;
        if (indexed !== undefined && indexed >= wanted) {
            void refetch();
            return;
        }
        void addDebounce(retryName, timing.retryMs, () => void refetch());
    };

    return {
        onTokenTx: (height) => {
            newest = Math.max(newest, height);
            void addDebounce(name, timing.quietMs, () => void run(), {maxWait: timing.maxWaitMs});
        },
        stop: () => {
            stopped = true;
            void cancelDebounce(name);
            void cancelDebounce(retryName);
        },
    };
}
