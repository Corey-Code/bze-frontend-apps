// Lengths of time as text, shared by the apps: unbonding periods, voting
// periods, DAO rules and the time left on an unbonding entry.

const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * A length of time in its two largest units: `2 days 22 hours`, `3 hours 5 min`,
 * `12 min`, `1 hour`, `21 days`; `less than a minute` under a minute (or for an
 * unreadable value). Seconds below a minute are dropped: 3603 → `1 hour`.
 */
export function durationText(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    if (!Number.isFinite(minutes) || minutes < 1) return 'less than a minute';
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    const mins = minutes % 60;
    if (days > 0) return hours > 0 ? `${unit(days, 'day')} ${unit(hours, 'hour')}` : unit(days, 'day');
    if (hours > 0) return mins > 0 ? `${unit(hours, 'hour')} ${mins} min` : unit(hours, 'hour');
    return `${mins} min`;
}

/** A protobuf JSON duration (`"432000s"`, `"1.5s"`) in seconds; null when unreadable. */
export function parseDurationSeconds(duration: string | null | undefined): number | null {
    const match = /^(\d+(?:\.\d+)?)s$/.exec(duration?.trim() ?? '');
    return match ? Number(match[1]) : null;
}

/** A protobuf JSON duration as text: `"432000s"` → `5 days`, `"7200s"` → `2 hours`; null when unreadable. */
export function protoDurationText(duration: string | null | undefined): string | null {
    const seconds = parseDurationSeconds(duration);
    return seconds == null ? null : durationText(seconds);
}

/**
 * A compact remaining time in its largest unit only, rounded down: `3d`, `5h`,
 * `45 min`; `<1 min` under a minute (also for zero, negative or unreadable values).
 * Callers append the context, e.g. `${shortDurationText(s)} left`.
 */
export function shortDurationText(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    if (!Number.isFinite(minutes) || minutes < 1) return '<1 min';
    if (minutes >= 1440) return `${Math.floor(minutes / 1440)}d`;
    if (minutes >= 60) return `${Math.floor(minutes / 60)}h`;
    return `${minutes} min`;
}
