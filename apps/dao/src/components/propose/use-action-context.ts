import {useMemo} from 'react';
import {buildCoinOptions, daoSupplyOf, getChainNativeAssetDenom, useAssets} from '@bze/bze-ui-kit';
import type {ActionContext} from '@/lib/actions/types';
import type {DaoView} from '@/lib/dao-view-loader';
import type {Relations} from '@/lib/propose/relations';
import {useCoinFormat} from '@/components/dao/page/use-coin-format';

/**
 * What the registry's entries read about a DAO: the page's reads, its relations and the app's token
 * knowledge. Null while the chain's rules (`params`) could not be read. `runsNow` is for the admin console,
 * whose actions run in the transaction that is signed.
 */
export function useActionContext(view: DaoView, relations: Relations, runsNow = false): ActionContext | null {
    const {dao, treasury} = view;
    const params = view.params.ok ? view.params.value : null;
    const {getAsset, assets} = useAssets();
    const coins = useCoinFormat();
    // every coin except LP shares, for the cost and deposit fields
    const coinOptions = useMemo(() => buildCoinOptions(assets ?? []), [assets]);

    // every coin including LP shares, for the names and logos of the treasury's coins in the pay form
    const knownCoins = useMemo(() => buildCoinOptions(assets ?? [], {includeLP: true, includeEmpty: true}), [assets]);

    return useMemo(() => params && {
        dao,
        params,
        nativeDenom: getChainNativeAssetDenom(),
        subDaos: relations.subDaos,
        incoming: relations.incoming,
        sources: relations.sources,
        treasury: treasury.ok ? treasury.value : null,
        decimalsOf: (denom: string) => getAsset(denom)?.decimals ?? null,
        ticker: coins.ticker,
        supplyOf: daoSupplyOf(getAsset),
        coins: coinOptions,
        knownCoins,
        ...(runsNow ? {runsNow: true} : {}),
    }, [dao, params, relations, treasury, getAsset, coins.ticker, coinOptions, knownCoins, runsNow]);
}
