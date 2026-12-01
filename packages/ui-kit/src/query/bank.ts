import {getRestClient} from "./client";
import {Coin} from "@bze/bzejs/cosmos/base/v1beta1/coin";
import {getLockerAddress} from "../constants/chain";
import {LcdPagination, readAllPages} from "./lcd";

/**
 * Every spendable balance of `address`. The node pages the answer (100 denoms by default), so
 * every page is read: a wallet holding more denoms than one page would otherwise lose the rest.
 */
export async function getAddressBalances(address: string): Promise<Coin[]> {
    try {
        const client = await getRestClient();

        return await readAllPages<Coin>(async (pagination) => {
            const response = await client.cosmos.bank.v1beta1.spendableBalances({address, pagination});
            return {
                list: response.balances,
                pagination: response.pagination as unknown as LcdPagination,
            };
        });
    } catch (e) {
        console.error("failed to get balances",e);

        return [];
    }
}

export async function getLockedBalances(): Promise<Coin[]> {
    try {
        const lockerAddress = getLockerAddress();
        if (!lockerAddress) {
            console.warn("Locker address not configured");
            return [];
        }

        return await getAddressBalances(lockerAddress);
    } catch (e) {
        console.error("failed to get locked balances", e);
        return [];
    }
}
