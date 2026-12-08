import {describe, expect, it} from 'vitest';
import {WCCosmosWallet, WCWallet} from '@interchain-kit/core';

import {createWalletConnectWallet} from './create_wallet_connect';

const options = {
    projectId: 'test-project-id',
    metadata: {
        name: 'BeeZee Test',
        description: 'WalletConnect cosmos registration test',
        url: 'https://example.getbze.com',
        icons: ['https://example.getbze.com/icon.png'],
    },
};

describe('createWalletConnectWallet', () => {
    it('registers a cosmos network wallet so getWalletByChainType("cosmos") works', () => {
        const wallet = createWalletConnectWallet(options);

        expect(wallet).toBeInstanceOf(WCWallet);
        expect(wallet.getWalletByChainType('cosmos')).toBeInstanceOf(WCCosmosWallet);
    });

    it('reproduces the bare WCWallet failure without setNetworkWallet', () => {
        const bare = new WCWallet(undefined, options);

        expect(() => bare.getWalletByChainType('cosmos')).toThrow(
            'Unsupported chain type: "cosmos"',
        );
    });
});
