import {useCallback} from 'react';
import {useRouter, useSearchParams} from 'next/navigation';
import {parseTreasuryQuery, treasuryHref, type TreasuryFilters, type TreasuryQuery} from '@/lib/treasury-activity';

export interface TreasuryUrl {
    query: TreasuryQuery;
    /** Another page: a new history entry, so Back returns to the page before. */
    pushPage: (page: number) => void;
    /** Another page without a history entry (a page past the end goes to the last one). */
    replacePage: (page: number) => void;
    /** Other filters: replaces the entry and starts again at page 1. */
    setFilters: (change: Partial<TreasuryFilters>) => void;
}

/** The Treasury tab's filters and page in the URL, next to `tab=treasury`. Needs a Suspense boundary above it. */
export function useTreasuryUrl(daoId: string): TreasuryUrl {
    const router = useRouter();
    const search = useSearchParams()?.toString() ?? '';
    const query = parseTreasuryQuery(search);

    // keyed on the query string, so the callbacks only change when the URL does
    const go = useCallback(
        (how: 'push' | 'replace', change: Partial<TreasuryQuery>) => {
            router[how](treasuryHref(daoId, {...parseTreasuryQuery(search), ...change}), {scroll: false});
        },
        [router, daoId, search],
    );

    const pushPage = useCallback((page: number) => go('push', {page}), [go]);
    const replacePage = useCallback((page: number) => go('replace', {page}), [go]);
    const setFilters = useCallback((change: Partial<TreasuryFilters>) => go('replace', {...change, page: 1}), [go]);
    return {query, pushPage, replacePage, setFilters};
}
