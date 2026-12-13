import {getChainNativeAssetDenom, isFactoryDenom} from "@bze/bze-ui-kit";

/** What sending a coin to the burner does to it. */
export type BurnAction = 'Burn' | 'Lock';

/**
 * The chain's rule (x/burner `BurnAnyCoins`): only the native coin and factory tokens are burned.
 * Everything else (LP shares, IBC coins and any newer kind) is locked forever instead.
 */
export const isBurnedDenom = (denom: string, nativeDenom: string = getChainNativeAssetDenom()): boolean =>
    denom === nativeDenom || isFactoryDenom(denom);

/** "Burn" for the native coin and factory tokens, "Lock" for every other coin. */
export const burnAction = (denom: string, nativeDenom?: string): BurnAction =>
    isBurnedDenom(denom, nativeDenom) ? 'Burn' : 'Lock';

/** The past tense, for what happened: "Burned" or "Locked". */
export const burnActionDone = (denom: string, nativeDenom?: string): 'Burned' | 'Locked' =>
    burnAction(denom, nativeDenom) === 'Burn' ? 'Burned' : 'Locked';
