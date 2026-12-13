import {useCallback, useRef, useState} from 'react';
import type {DaoCoin} from '@bze/bze-ui-kit';
import {useWatchAddress} from '@/contexts/address-watch';
import {loadTreasury, type DaoViewDeps, type Part} from '@/lib/dao-view-loader';

/**
 * The DAO's treasury, kept live while the page is open (W10): `initial` is the page load's read; each
 * time coins move to or from `daoAddress` (the chain listener, through the address watch) the balances
 * are read again. A failed re-read keeps what is shown; an older answer never replaces a newer one.
 */
export function useLiveTreasury(deps: DaoViewDeps, daoAddress: string, initial: Part<DaoCoin[]>): Part<DaoCoin[]> {
    // the re-read belongs to the load it followed: a new page load (new `initial`) wins again
    const [live, setLive] = useState<{after: Part<DaoCoin[]>; value: Part<DaoCoin[]>} | null>(null);
    const seq = useRef(0);

    const reread = useCallback(() => {
        const mine = ++seq.current;
        void loadTreasury(deps, daoAddress).then((part) => {
            if (part.ok && mine === seq.current) setLive({after: initial, value: part});
        });
    }, [deps, daoAddress, initial]);

    useWatchAddress(daoAddress, reread);

    return live && live.after === initial ? live.value : initial;
}
