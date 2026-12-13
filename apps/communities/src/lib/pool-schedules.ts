import type {DenomRewardSchedule} from "@bze/bze-ui-kit";

/** How long the directory keeps a holders pool's schedules before reading them again. */
export const POOL_SCHEDULES_TTL_MS = 5 * 60 * 1000;

type Clock = () => number;

/**
 * The schedules of every holders pool the directory lists, one chain read per pool, each cached
 * for `ttlMs`. A pool whose read fails maps to `undefined` (the directory then counts it as
 * paying) and is not cached, so the next visit tries again.
 */
export function createPoolSchedulesCache(
    fetchSchedules: (denom: string) => Promise<DenomRewardSchedule[]>,
    ttlMs: number = POOL_SCHEDULES_TTL_MS,
    now: Clock = Date.now,
) {
    const entries = new Map<string, { schedules: DenomRewardSchedule[]; at: number }>();

    const getOne = async (denom: string): Promise<DenomRewardSchedule[] | undefined> => {
        const entry = entries.get(denom);
        if (entry && now() - entry.at < ttlMs) return entry.schedules;

        try {
            const schedules = await fetchSchedules(denom);
            entries.set(denom, {schedules, at: now()});
            return schedules;
        } catch (e) {
            console.error("failed to load the holders pool schedules of", denom, e);
            return undefined;
        }
    };

    const get = async (denoms: Iterable<string>): Promise<Map<string, DenomRewardSchedule[] | undefined>> => {
        const unique = [...new Set(denoms)];
        const schedules = await Promise.all(unique.map(getOne));
        return new Map(unique.map((denom, i) => [denom, schedules[i]]));
    };

    return {get};
}
