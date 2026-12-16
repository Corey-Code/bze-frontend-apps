'use client';

import {Provider} from "@/components/ui/provider";
import {TopNavBar} from "@/components/ui/navigation/navbar";
import {Toaster, TestnetBanner, SettingsProvider, setStorageKeyVersion, setDefaultTxMemo} from "@bze/bze-ui-kit";
import {AssetsProvider} from "@/contexts/assets_context";
import {BlockchainListenerWrapper} from "@/components/blockchain-listener-wrapper";
import {AddressWatchProvider} from "@/contexts/address-watch";

setStorageKeyVersion('4');
setDefaultTxMemo('dao.getbze.com');

export function Providers({children}: { children: React.ReactNode }) {
    return (
        <Provider>
          <SettingsProvider>
          <AssetsProvider>
          <AddressWatchProvider>
              <BlockchainListenerWrapper />
              <TopNavBar />
                {children}
              <Toaster />
              <TestnetBanner />
          </AddressWatchProvider>
          </AssetsProvider>
          </SettingsProvider>
        </Provider>
    );
}
