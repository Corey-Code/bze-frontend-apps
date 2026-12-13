import BigNumber from "bignumber.js";
import {durationText} from "@bze/bze-ui-kit";

// Text for the governance pages: percentages, UTC dates and durations. Pure
// functions; the clock is always passed in. Ported from BZE Scan's
// ui/src/lib/format.ts and ui/src/render/proposals.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** A percentage with one decimal, `.0` trimmed: `74.3%`, `50%`. Empty for an unreadable value. */
export function formatPct(value: BigNumber.Value): string {
    const v = new BigNumber(value);
    if (!v.isFinite()) return "";
    return `${v.toFixed(1, BigNumber.ROUND_HALF_UP).replace(/\.0$/, "")}%`;
}

/** A chain fraction (`"0.334000000000000000"`) as a percentage: `33.4%`. */
export function fractionPct(fraction: string): string {
    return formatPct(new BigNumber(fraction).times(100));
}

const toDate = (time: string | Date): Date | null => {
    const d = new Date(time);
    return Number.isNaN(d.getTime()) ? null : d;
};

/** `Oct 20, 2026, 10:13 UTC`. Empty for an unreadable time. */
export function formatDateTimeUtc(time: string | Date): string {
    const d = toDate(time);
    if (!d) return "";
    return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** `Jul 21, 2026` (UTC). Empty for an unreadable time. */
export function formatDateUtc(time: string | Date): string {
    const d = toDate(time);
    if (!d) return "";
    return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

/** Time left until `end`: `2 days 22 hours`; `less than a minute` once it is (nearly) over. */
export function endsIn(end: string, now: Date): string {
    return durationText((new Date(end).getTime() - now.getTime()) / 1000);
}
