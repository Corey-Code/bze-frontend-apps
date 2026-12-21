'use client'

import {useCallback, useMemo} from "react";
import {useChain} from "@interchain-kit/react";
import {WalletState} from "@interchain-kit/core";
import type {RoutePreview} from "../types/cross_chain";
import type {BridgeableAsset} from "./useBridgeableAssets";
import type {WithdrawableAsset, WithdrawDestinationChain} from "./useWithdrawableBalances";
import {getChainName} from "../constants/chain";
import {useIbcBridgeTransfer, type IbcTransferPlan} from "./useIbcBridgeTransfer";
import {useToast} from "./useToast";

interface UseBridgeTransferDepositInput {
    direction: 'deposit';
    asset: BridgeableAsset | undefined;
    amount: string;
    routePreview: RoutePreview | undefined;
}

interface UseBridgeTransferWithdrawInput {
    direction: 'withdraw';
    asset: WithdrawableAsset | undefined;
    destination: WithdrawDestinationChain | undefined;
    amount: string;
    routePreview: RoutePreview | undefined;
}

type UseBridgeTransferInput = UseBridgeTransferDepositInput | UseBridgeTransferWithdrawInput;

interface UseBridgeTransferReturn {
    executeTransfer: () => Promise<boolean>;
    isExecuting: boolean;
    progressMessage: string;
}

type ChainWallet = ReturnType<typeof useChain>['wallet'];

/** How long the wallet gets to answer before the transfer is refused (a locked extension never does). */
const LIVE_ADDRESS_TIMEOUT_MS = 2_000;

/**
 * The address the wallet extension reports for this chain right now. The wallet library keeps
 * each chain's address in localStorage and restores it without asking the extension, so after an
 * account switch the cached address of a counterparty chain can still be the previous account's.
 * A transfer must never be addressed from that copy.
 *
 * Undefined when the wallet does not answer in time or the read fails. refreshAccount() does not
 * throw on failure: it marks the chain disconnected, so that state is what tells a failed read.
 */
const liveAddress = async (wallet: ChainWallet): Promise<string | undefined> => {
    if (!wallet) return undefined;

    const read = async (): Promise<string | undefined> => {
        await wallet.refreshAccount();
        if (wallet.walletState !== WalletState.Connected) return undefined;
        return (await wallet.getAccount())?.address;
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), LIVE_ADDRESS_TIMEOUT_MS);
    });

    try {
        return await Promise.race([read(), timeout]);
    } catch (e) {
        console.error('[useBridgeTransfer] could not read the live address', e);
        return undefined;
    } finally {
        clearTimeout(timer);
    }
};

/**
 * Orchestrates an IBC deposit or withdraw. Deposit flows work off a
 * `BridgeableAsset` (discovered asset on BZE with a fixed counterparty);
 * withdraw flows work off a `WithdrawableAsset` plus the user's chosen
 * destination chain (which is locked for IBC vouchers and free for BZE/factory
 * tokens). Both collapse into the same `IbcTransferPlan` that
 * `useIbcBridgeTransfer` consumes.
 */
export function useBridgeTransfer(input: UseBridgeTransferInput): UseBridgeTransferReturn {
    const {toast} = useToast();

    // Determine the signing chain: deposits sign on the foreign source chain,
    // withdraws always sign on BZE.
    const signingChainName = useMemo(() => {
        if (input.direction === 'deposit') {
            return input.asset?.counterparty.chainName ?? getChainName();
        }
        return getChainName();
    }, [input]);

    const bzeChain = useChain(getChainName());

    // Counterparty chain depends on direction:
    //   deposit  → the asset's fixed counterparty
    //   withdraw → whichever chain the user selected from the destination picker
    const counterpartyChainName = useMemo(() => {
        if (input.direction === 'deposit') return input.asset?.counterparty.chainName ?? getChainName();
        return input.destination?.chainName ?? getChainName();
    }, [input]);
    const counterpartyChain = useChain(counterpartyChainName);

    const ibcTransfer = useIbcBridgeTransfer(signingChainName);

    const executeTransfer = useCallback(async (): Promise<boolean> => {
        if (!input.amount) {
            toast.error("Transfer failed", "Missing amount.");
            return false;
        }
        if (!input.asset) {
            toast.error("Transfer failed", "Missing asset.");
            return false;
        }
        if (!bzeChain.address || !counterpartyChain.address) {
            const counterpartyDisplay =
                input.direction === 'deposit'
                    ? input.asset.counterparty.displayName
                    : input.destination?.displayName ?? 'the destination chain';
            toast.error(
                "Transfer failed",
                `Please connect your wallet on ${counterpartyDisplay} first.`,
            );
            return false;
        }

        // Both ends are read from the wallet at send time, never from the restored state.
        const [bzeAddress, counterpartyAddress] = await Promise.all([
            liveAddress(bzeChain.wallet),
            liveAddress(counterpartyChain.wallet),
        ]);
        if (!bzeAddress || !counterpartyAddress) {
            toast.error(
                "Transfer failed",
                "Could not read your address from the wallet. Please reconnect your wallet and try again.",
            );
            return false;
        }

        let plan: IbcTransferPlan;

        if (input.direction === 'deposit') {
            // Deposit: sign on the counterparty chain, send the denom held on
            // that chain (base denom for a voucher, the BZE coin's own voucher
            // there for BZE/factory tokens) through the counterparty-side
            // channel, receiver = BZE.
            const {asset} = input;
            plan = {
                isDeposit: true,
                sourceChannel: asset.ibcData.counterparty.channelId,
                tokenDenom: asset.sourceDenom,
                decimals: asset.bzeAsset.decimals,
                sourceAddress: counterpartyAddress,
                destAddress: bzeAddress,
                amount: input.amount,
            };
        } else {
            // Withdraw: sign on BZE, send the BZE-side denom through the
            // BZE-side channel for the chosen destination. For IBC vouchers
            // the BZE-side channel is the one the voucher arrived on; for
            // BZE-native / factory tokens it's whichever channel reaches the
            // user's chosen destination. Both values already live on the
            // WithdrawDestinationChain, so the plan-building step is uniform.
            if (!input.destination) {
                toast.error("Transfer failed", "Please choose a destination chain.");
                return false;
            }
            plan = {
                isDeposit: false,
                sourceChannel: input.destination.bzeSideChannelId,
                tokenDenom: input.asset.balance.denom,
                decimals: input.asset.balance.decimals,
                sourceAddress: bzeAddress,
                destAddress: counterpartyAddress,
                amount: input.amount,
            };
        }

        return ibcTransfer.executeIbcTransfer(plan);
    }, [input, bzeChain.address, bzeChain.wallet, counterpartyChain.address, counterpartyChain.wallet, ibcTransfer, toast]);

    // routePreview is accepted for signature parity with the upcoming Skip
    // phase — today every transfer is pure IBC, so we don't branch on it.
    void input.routePreview;

    return {
        executeTransfer,
        isExecuting: ibcTransfer.isExecuting,
        progressMessage: ibcTransfer.progressMessage,
    };
}
