const debounces: Map<string, NodeJS.Timeout> = new Map();
// With `maxWait`: when the pending burst of calls of a name started (ms since epoch).
const burstStarts: Map<string, number> = new Map();

export interface DebounceOptions {
    /**
     * Opt-in cap: while calls keep coming, the callback still runs at least once every `maxWait`
     * ms after the first call of the burst. Without it the debounce is purely trailing: every call
     * restarts the delay, so a steady stream of calls never runs the callback.
     */
    maxWait?: number;
}

export async function addMultipleDebounce(name: string, delay: number, callback: () => void, times: number): Promise<void> {
    for (let index = 1; index <= times; index++) {
        addDebounce(`${name}-${index}`, delay * index, callback);
    }
}

/**
 * Runs `callback` once `delay` ms pass without another call for `name`. With `options.maxWait`,
 * it also runs when `maxWait` ms passed since the first call of the burst, whatever comes after.
 */
export async function addDebounce(name: string, delay: number, callback: () => void, options?: DebounceOptions): Promise<void> {
    clearTimer(name);

    const maxWait = options?.maxWait;
    if (maxWait === undefined || maxWait <= 0) {
        burstStarts.delete(name);
        const newTimer = setTimeout(() => {
            callback();
        }, delay);

        debounces.set(name, newTimer);
        return;
    }

    const now = Date.now();
    const start = burstStarts.get(name) ?? now;
    burstStarts.set(name, start);
    const wait = Math.max(0, Math.min(delay, start + maxWait - now));
    const newTimer = setTimeout(() => {
        debounces.delete(name);
        burstStarts.delete(name);
        callback();
    }, wait);

    debounces.set(name, newTimer);
}

function clearTimer(name: string): void {
    const timer = debounces.get(name);
    if (timer) {
        clearTimeout(timer);
        debounces.delete(name);
    }
}

/** Drops the pending call of `name` (and its burst, with `maxWait`). */
export async function cancelDebounce(name: string): Promise<void> {
    clearTimer(name);
    burstStarts.delete(name);
}
