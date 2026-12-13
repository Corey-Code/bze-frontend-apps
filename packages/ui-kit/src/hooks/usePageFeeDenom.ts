'use client';

import {useEffect} from 'react';
import {useSettings} from './useSettings';

/**
 * Pays transaction fees in `denom` while the calling page is mounted, without touching the
 * viewer's saved fee token. `undefined` sets nothing (e.g. while the choice is still loading).
 * The override is cleared when the page goes away or `denom` changes.
 */
export function usePageFeeDenom(denom?: string) {
    const {setFeeDenomOverride} = useSettings();

    useEffect(() => {
        if (!denom) return;
        setFeeDenomOverride(denom);
        return () => setFeeDenomOverride(undefined);
    }, [denom, setFeeDenomOverride]);
}
