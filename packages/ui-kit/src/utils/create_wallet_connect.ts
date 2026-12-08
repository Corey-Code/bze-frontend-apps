import {WCCosmosWallet, WCWallet} from '@interchain-kit/core';

/** App identity passed through to WalletConnect's Universal Provider. */
export type WalletConnectAppOptions = {
    projectId: string;
    metadata: {
        name: string;
        description: string;
        url: string;
        icons: string[];
    };
};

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
