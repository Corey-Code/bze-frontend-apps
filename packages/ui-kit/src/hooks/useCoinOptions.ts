'use client';

import {useMemo} from 'react';
import {useAssets} from './useAssets';
import {buildCoinOptions, type BuildCoinOptionsInput, type CoinOption} from '../utils/coin-options';

/**
 * The app's known coins as `CoinPicker` options: every coin with a supply, LP shares left out unless asked for. The
 * input goes to `buildCoinOptions` (balances of a given map, badges, exclusions). The list keeps its identity while
 * the assets and the input do, so it can sit in a memoised context.
 */
export function useCoinOptions(input: BuildCoinOptionsInput = {}): CoinOption[] {
    const {assets} = useAssets();
    const {includeLP, excludeDenoms, excludeHalted, includeEmpty, balances, heldOnly, badges} = input;
    const excludeKey = (excludeDenoms ?? []).join('\n');
    return useMemo(
        () => buildCoinOptions(assets ?? [], {includeLP, excludeDenoms: excludeKey ? excludeKey.split('\n') : [], excludeHalted, includeEmpty, balances, heldOnly, badges}),
        [assets, includeLP, excludeKey, excludeHalted, includeEmpty, balances, heldOnly, badges],
    );
}
