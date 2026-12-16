/** The part of `localStorage` the app uses; injected so tests and a blocked storage need no browser. */
export interface KeyValueStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}

/** The browser's `localStorage`, or null where it is missing or throws on access (private window, blocked site data). */
export function browserStorage(): KeyValueStorage | null {
    try {
        return typeof window === 'undefined' ? null : window.localStorage;
    } catch {
        return null;
    }
}
