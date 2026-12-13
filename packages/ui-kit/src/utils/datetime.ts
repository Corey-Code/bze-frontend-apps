// Date-time text shared by the apps: "3 Dec, 23:31", with the year when it is
// not the current one ("3 Dec 2025, 23:31"). Built by hand, not with Intl, so
// every browser and Node ICU prints the same thing ("Sep", never "Sept";
// "00:05", never "24:05").

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

export interface DateTimeTextOptions {
    /** Read the UTC fields and append " UTC"; the current-year check uses the UTC year too. Default: local time, no suffix. */
    utc?: boolean;
    /** The clock, for the current-year check. Default: `new Date()`. */
    now?: Date;
}

interface DateTimeParts {
    /** "3 Dec", or "3 Dec 2025" outside the current year. */
    date: string;
    /** "23:31", with " UTC" when `utc` is set. */
    time: string;
}

// The one place that reads the fields, so the date, the time and the date-time always agree.
function dateTimeParts(time: Date | string | number, opts: DateTimeTextOptions): DateTimeParts | null {
    if (time === null || time === undefined || time === '') return null;
    const d = time instanceof Date ? time : new Date(time);
    if (Number.isNaN(d.getTime())) return null;
    const now = opts.now ?? new Date();
    const utc = opts.utc === true;

    const year = utc ? d.getUTCFullYear() : d.getFullYear();
    const nowYear = utc ? now.getUTCFullYear() : now.getFullYear();
    const month = utc ? d.getUTCMonth() : d.getMonth();
    const day = utc ? d.getUTCDate() : d.getDate();
    const hours = utc ? d.getUTCHours() : d.getHours();
    const minutes = utc ? d.getUTCMinutes() : d.getMinutes();

    return {
        date: year === nowYear ? `${day} ${MONTHS[month]}` : `${day} ${MONTHS[month]} ${year}`,
        time: `${pad(hours)}:${pad(minutes)}${utc ? ' UTC' : ''}`,
    };
}

/**
 * A point in time as short text, 24 h, day before month:
 * `3 Dec, 23:31` in the current year, `3 Dec 2025, 23:31` otherwise;
 * with `utc: true` `29 Nov, 12:29 UTC`.
 *
 * `time` is a `Date`, a string `new Date()` can read (ISO 8601, as the chain
 * returns it) or a number of milliseconds since the Unix epoch (as `Date.now()`;
 * chain heights or seconds are not accepted). Unreadable input returns "".
 */
export function dateTimeText(time: Date | string | number, opts: DateTimeTextOptions = {}): string {
    const parts = dateTimeParts(time, opts);
    return parts ? `${parts.date}, ${parts.time}` : '';
}

/**
 * The date part of {@link dateTimeText}: `3 Dec` in the current year, `3 Dec 2025` otherwise.
 * With `utc: true` it reads the UTC fields (no suffix; the suffix goes with the time).
 * Same input rules as `dateTimeText`; unreadable input returns "".
 */
export function dateText(time: Date | string | number, opts: DateTimeTextOptions = {}): string {
    return dateTimeParts(time, opts)?.date ?? '';
}

/**
 * The time part of {@link dateTimeText}: `23:31`, 24 h; with `utc: true` `12:29 UTC`.
 * Same input rules as `dateTimeText`; unreadable input returns "".
 */
export function timeText(time: Date | string | number, opts: Pick<DateTimeTextOptions, 'utc'> = {}): string {
    return dateTimeParts(time, opts)?.time ?? '';
}
