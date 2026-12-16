import {WCCosmosWallet, WCWallet} from '@interchain-kit/core';

/** WalletConnect's own options, as WCWallet takes them. */
type WalletConnectOptions = NonNullable<ConstructorParameters<typeof WCWallet>[1]>;

/**
 * App identity passed through to WalletConnect's Universal Provider: the kit's own option type, with the
 * project id and metadata required so an app never falls back to the kit's example project.
 */
export type WalletConnectAppOptions = WalletConnectOptions & Required<Pick<WalletConnectOptions, 'projectId' | 'metadata'>>;

/**
 * Builds a WalletConnect multi-chain wallet with the cosmos network adapter registered.
 *
 * A bare `new WCWallet(…)` leaves `networkWalletMap` empty. After pairing,
 * `getWalletByChainType("cosmos")` then throws `Unsupported chain type: "cosmos"`.
 * The kit's own `walletConnect` singleton registers cosmos (and others); apps that
 * construct a fresh instance with per-app projectId/metadata must do the same.
 */
export const createWalletConnectWallet = (options: WalletConnectAppOptions): WCWallet => {
    const wallet = new WCWallet(undefined, options);
    wallet.setNetworkWallet('cosmos', new WCCosmosWallet());
    return wallet;
};
