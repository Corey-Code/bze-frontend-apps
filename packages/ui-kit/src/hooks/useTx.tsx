import {EncodeObject, StdFee} from "@bze/bzejs/types";
import {TxBody, SignerInfo} from "@bze/bzejs/cosmos/tx/v1beta1/tx";
import {SimulateRequest} from "@bze/bzejs/cosmos/tx/v1beta1/service";
import {getSimulate} from "@bze/bzejs/cosmos/tx/v1beta1/service.rpc.func";
import {useChain} from "@interchain-kit/react";
import {CosmosWallet} from "@interchain-kit/core";
import {DirectSigner} from "@interchainjs/cosmos/signers/direct-signer";
import {createCosmosQueryClient} from "@interchainjs/cosmos";
import {getChainName, getExplorerTxURL, getForeignFeeSlippage, getGasMultiplier, getGasPrice} from "../constants/chain";
import {getTxFeeCollectorParams} from "../query/txfeecollector_params";
import {useToast} from "./useToast";
import {prettyError} from "../utils/user_errors";
import {getChainNativeAssetDenom} from "../constants/assets";
import {useSigningClient} from "./useSigningClient";
import {openExternalLink, sleep} from "../utils/functions";
import {getDefaultTxMemo} from "../constants/placeholders";
import {useCallback, useMemo, useState} from "react";
import {useLiquidityPools} from "./useLiquidityPools";
import {useSettings} from "./useSettings";
import {useFeeTokens} from "./useFeeTokens";
import {coins} from "../utils/coins";
import {registerBzeEncoders} from "../utils/signing_client_setup";
import {getDenomConfig} from "../query/denom_config";
import {
    addSurchargeSplitGas, computeForeignGasFee, computeNativeGasFee, estimateGasUsed, fallbackTxSpec, FALLBACK_DEFAULT_GAS,
    resolveGasPrice,
} from "../utils/gas_fee";
import type {LiquidityPoolSDKType} from "@bze/bzejs/bze/tradebin/store";
import type BigNumber from "bignumber.js";
import {buildSimulationTxBytes, refusalAwareRpc, simulationFeeCoins, simulationReason} from "../utils/simulation";
import {getDisabledMessages, pausedAmong} from "../query/circuit";
import {signModeFor, walletNameOf} from "../utils/wallet_sign_mode";

import {toTxSuccessResponse, type TxSuccessResponse} from "../utils/tx_response";

export type {TxSuccessResponse};

/**
 * Where a transaction stopped, handed to {@link TxOptions.onFailure} as its second argument:
 * - `prepare`: refused before the wallet opened (no wallet connected, no signing client);
 * - `sign`: the wallet did not sign or broadcast it (rejected in the wallet, or the signer failed);
 * - `chain`: broadcast, then refused by the chain (`txHash` and the raw log, when known);
 * - `timeout`: broadcast, but not found in a block before the wait gave up. It may still land.
 */
export type TxFailureStage = 'prepare' | 'sign' | 'chain' | 'timeout';

export interface TxFailureDetails {
    stage: TxFailureStage;
    txHash?: string;
    /** The chain's or the signer's own message, before prettyError. */
    rawLog?: string;
    /**
     * The chain's code: from the block's result (the fee was spent), or from a broadcast the node refused
     * before any block (`stage: 'chain'`, and `onBroadcast` was never called: no fee was charged).
     */
    code?: number;
}

export interface TxOptions {
    fee?: StdFee | null;
    onSuccess?: (res: TxSuccessResponse) => void;
    /** The reason in plain words (prettyError), and where the transaction stopped. */
    onFailure?: (err: string, details?: TxFailureDetails) => void;
    /**
     * Called once the signed transaction is broadcast, before it is included in a block. A
     * failure after this point may still have landed on chain (e.g. a confirmation timeout):
     * callers that must never send twice look the hash up before retrying.
     */
    onBroadcast?: (txHash: string) => void;
    memo?: string;
    progressTrackerTimeout?: number;
    /**
     * Force direct (protobuf) sign mode for this transaction instead of the
     * app-wide preferred sign type. Needed for IBC MsgTransfer: bzejs v3's
     * amino converter emits fields BZE's chain doesn't know about, and the
     * signature verification fails with code 4. Direct sign bypasses amino
     * entirely.
     *
     * Ignored for BeePocket, which has no amino signing: its transactions are always direct.
     */
    useDirectSign?: boolean;
    /**
     * Let the wallet extension (Keplr/Leap) compute and set the fee. Only
     * meaningful when {@link useDirectSign} is true. Used for deposits from
     * foreign chains, where we don't know the correct gas price and letting
     * the wallet pick it is the safest option. The fee passed to
     * signAndBroadcast is replaced with an empty zero-gas placeholder and
     * the underlying offline signer is configured with
     * `preferNoSetFee: false` so Keplr overrides it.
     *
     * BeePocket follows this option too: when it is off, BeePocket proposes our fee (the
     * fee token from the settings) and replaces it only when it cannot be paid.
     */
    letWalletSetFee?: boolean;
    /**
     * Stop before the wallet opens when the fee simulation fails, instead of signing with the
     * fallback fee (the measured gas of the most common messages, 2,000,000 gas for any other
     * transaction; see `fallbackTxSpec`). Set it for transactions whose simulation error means the
     * chain would reject the messages, or whose gas may exceed the fallback (many messages):
     * signing anyway would only burn the fee. The simulation's reason is shown (or sent to
     * `onFailure` with stage `prepare`).
     */
    abortOnSimulationError?: boolean;
    /**
     * Show the progress, success and failure toasts (default `true`). A page that draws its own
     * transaction panel sets `false`; it then also gets `onFailure` for the checks that only
     * toasted before the wallet opened (no wallet connected, no signing client).
     */
    toasts?: boolean;
    /**
     * Show the "Transaction Successful" toast (default `true`). A caller that tells the user the
     * outcome in its own words in `onSuccess` sets `false`; progress and failure toasts stay.
     */
    successToast?: boolean;
}

export enum TxStatus {
    Failed = 'Transaction Failed',
    Successful = 'Transaction Successful',
    Broadcasting = 'Transaction Pending',
}

/** The fee simulation failed and the caller asked not to sign with the fallback fee. */
const SIMULATION_ERROR = 'simulation-aborted';
const simulationError = (message: string): Error => Object.assign(new Error(message), {name: SIMULATION_ERROR});
const isSimulationError = (e: unknown): e is Error => (e as {name?: unknown} | null)?.name === SIMULATION_ERROR;

/** The denom a transaction pays its fee in, as `useTx` picks it from the settings. */
interface FeeToken {
    nativeDenom: string;
    feeDenom: string;
    /**
     * The fee token's pool with the native denom when the fee is paid in that token: it is not the
     * native denom, still has enough liquidity and has a pool. Undefined for a native fee.
     */
    feePool?: LiquidityPoolSDKType;
}

/** The gas a fee is priced on: what the transaction uses in each denom, and the margin added on top. */
interface GasToPrice {
    /** Gas used when the fee is paid in the native denom. */
    nativeGasUsed: BigNumber | number;
    /** Gas used when the fee is paid in the fee token (module fee swaps included). */
    tokenGasUsed: BigNumber | number;
    gasMultiplier: number;
    /**
     * Add SURCHARGE_SPLIT_GAS for a fee token with a gas surcharge. False for a flat gas limit,
     * which is sent as is.
     */
    surchargeSplitGas: boolean;
}

/**
 * Gas used → the fee a transaction is sent with. One function for the simulated gas and for the
 * fallback gas, so both pay in the same token with the same math: the fee token when it can be used,
 * the native denom otherwise.
 */
const feeForGas = async ({nativeDenom, feeDenom, feePool}: FeeToken, gas: GasToPrice, gasPrice: number): Promise<StdFee> => {
    // A factory token may carry a gas surcharge (v8.3.0 DenomConfig) the chain multiplies its gas
    // price by. Read once, only when the fee is paid in that token, and used for both the gas
    // limit and the fee below. Never read for the native denom.
    const gasSurcharge = feePool ? (await getDenomConfig(feeDenom)).gasSurcharge : undefined;

    // Gas limit = ceil(gasUsed × margin), then fee = ceil(gas × price): the ante handler requires
    // fee >= ceil(gasLimit × minGasPrice) and rejects anything a micro-unit short.
    const nativeGasFee = computeNativeGasFee(gas.nativeGasUsed, gasPrice, gas.gasMultiplier);
    const nativeFee = {
        amount: coins(nativeGasFee.amount.toFixed(0), nativeDenom),
        gas: nativeGasFee.gas.toFixed(0)
    }

    // The user pays in the native denom, or the selected token can't be used (no longer enough
    // liquidity, no pool with the native denom).
    if (!feePool) {
        return nativeFee;
    }

    // The simulation already ran with this token, so one margin serves it too. A token with a gas
    // surcharge gets SURCHARGE_SPLIT_GAS before the margin: the 1-unit simulation fee is never split,
    // so the simulation misses that work (see addSurchargeSplitGas). The fee is priced at the pool's
    // spot ratio with the slippage buffer (default 10%) to absorb pool drift between simulation and
    // inclusion. See computeForeignGasFee.
    const tokenGasUsed = gas.surchargeSplitGas ? addSurchargeSplitGas(gas.tokenGasUsed, gasSurcharge) : gas.tokenGasUsed;
    const tokenGas = computeNativeGasFee(tokenGasUsed, gasPrice, gas.gasMultiplier).gas;
    const foreignGasFee = computeForeignGasFee(tokenGas, gasPrice, getForeignFeeSlippage(), feePool, nativeDenom, gasSurcharge);
    if (!foreignGasFee) {
        // the pool can't price the fee: native fee, without the token's extra gas
        return nativeFee;
    }

    return {
        amount: coins(foreignGasFee.amount.toFixed(0), feeDenom),
        gas: foreignGasFee.gas.toFixed(0)
    };
}

export const useSDKTx = (chainName?: string) => {
    const {tx, progressTrack, simulateFee} = useTx(chainName ?? getChainName());

    return {
        tx,
        progressTrack,
        simulateFee,
    }
}

export const useBZETx = () => {
    const {tx, progressTrack, simulateFee} = useTx(getChainName());

    return {
        tx,
        progressTrack,
        /** The fee `tx` signs a message list with (a simulation); for showing it before the wallet opens. */
        simulateFee,
    }
}

export const useIBCTx = (chainName?: string) => {
    const {tx, progressTrack} = useTx(chainName ?? getChainName());

    return {
        tx,
        progressTrack
    }
}

const useTx = (chainName: string) => {
    const {address, disconnect, wallet, chain, getRpcEndpoint} = useChain(chainName);
    const {toast} = useToast();
    const {signingClient, isSigningClientReady, signingClientError} = useSigningClient({chainName: chainName});

    /**
     * Build a one-off direct-mode signing client, bypassing the app-wide
     * amino preference. Used only when {@link TxOptions.useDirectSign} is set.
     *
     * When `letWalletSetFee` is true, the offline signer is wrapped so
     * `signDirect` calls the underlying wallet with `{ preferNoSetFee: false }`
     * — this tells Keplr/Leap to replace the fee we submit with its own
     * recommended fee, which is what we want for foreign-chain deposits where
     * we don't have gas price knowledge.
     */
    const buildDirectSigningClient = useCallback(async (letWalletSetFee: boolean = false) => {
        if (!wallet || !chain) throw new Error("Wallet or chain unavailable");
        // `wallet` from useChain is a ChainWalletStore — use its helper to walk
        // down to the concrete CosmosWallet instance (Keplr, Leap, WC, etc).
        const cosmosWallet =
            typeof (wallet as any).getWalletOfType === "function"
                ? (wallet as any).getWalletOfType(CosmosWallet)
                : (wallet as any);
        if (!cosmosWallet) throw new Error("Cosmos wallet not found");
        const rpcEndpoint = await getRpcEndpoint();
        const rpcUrl = typeof rpcEndpoint === "string" ? rpcEndpoint : (rpcEndpoint as any).url;
        const chainId = (chain as any).chainId;
        const rawOfflineSigner: any = await cosmosWallet.getOfflineSigner(chainId, "direct");

        const offlineSigner = letWalletSetFee
            ? {
                getAccounts: rawOfflineSigner.getAccounts.bind(rawOfflineSigner),
                signDirect: async (signer: string, signDoc: any) => {
                    // Bypass the app-wide patched signOptions and force the wallet
                    // to compute its own fee for this transaction.
                    return cosmosWallet.signDirect(chainId, signer, signDoc, { preferNoSetFee: false });
                },
            }
            : rawOfflineSigner;

        const queryClient = await createCosmosQueryClient(rpcUrl);
        const directClient: any = new (DirectSigner as any)(offlineSigner, {
            queryClient,
            addressPrefix: (chain as any).bech32Prefix,
            chainId,
        });
        registerBzeEncoders(directClient);
        return directClient;
    }, [wallet, chain, getRpcEndpoint]);
    const [progressTrack, setProgressTrack] = useState("")
    const {getDenomsPool} = useLiquidityPools()
    const {feeDenom: savedFeeDenom, feeDenomOverride} = useSettings()
    const feeDenom = feeDenomOverride ?? savedFeeDenom
    const {isValidFeeDenom} = useFeeTokens()

    const defaultChainName = useMemo(() => getChainName(), []);

    const canUseClient = useCallback(async () => {
        if (!isSigningClientReady) {
            //TODO: this is a hack to make sure the signing client is ready. Remove this when we have a better way to
            // do this
            console.error("waiting for signing client to be ready", signingClientError)

            await sleep(1_000)
        }

        return isSigningClientReady
    }, [isSigningClientReady, signingClientError]);

    // The fee is paid in the selected token only when it is not the native denom, still has enough
    // liquidity and has a pool with the native denom; otherwise it falls back to the native fee.
    const feeToken = useCallback((): FeeToken => {
        const nativeDenom = getChainNativeAssetDenom();
        const feePool = feeDenom !== nativeDenom && isValidFeeDenom(feeDenom)
            ? getDenomsPool(feeDenom, nativeDenom)
            : undefined;
        return {nativeDenom, feeDenom, feePool};
    }, [feeDenom, getDenomsPool, isValidFeeDenom]);

    const simulateFee = useCallback(async (messages: EncodeObject[], memo: string | undefined): Promise<StdFee> => {
        const nativeDenom = getChainNativeAssetDenom();

        // Prefer the chain's validator_min_gas_fee param over the env default, so
        // governance changes propagate without a frontend redeploy. Fall back to env
        // if the query fails or returns an unexpected denom. Shared with the pre-submit
        // estimate (utils/gas_fee) so both always agree on the price.
        const txFeeParams = await getTxFeeCollectorParams();
        const gasPrice = resolveGasPrice(txFeeParams?.validatorMinGasFee, nativeDenom, getGasPrice());

        const signer = signingClient as any;

        // Encode messages into TxBody using the signer's own encoders
        const encodedMessages = messages.map(({typeUrl, value}) => {
            const encoder = signer.getEncoder(typeUrl);
            const encodedWriter = encoder.encode(value);
            const encodedValue = typeof encodedWriter?.finish === 'function' ? encodedWriter.finish() : encodedWriter;
            return {typeUrl, value: encodedValue};
        });
        const txBody = TxBody.fromPartial({messages: encodedMessages, memo: memo ?? ''});
        // BZE ante handler checks sequence even in simulation — use the real sequence
        const sequence = await signer.getSequence(address);
        const signerInfo = SignerInfo.fromPartial({modeInfo: {single: {mode: 1}}, sequence});
        // Simulate with the fee denom the tx will pay in (simulationFeeCoins explains why): the measured
        // gas then already includes what that token costs, so one margin serves every fee token. The
        // signer's own simulateByTxBody always sends an empty fee, so the simulate query is called directly.
        const token = feeToken();
        const simulationDenom = token.feePool ? token.feeDenom : nativeDenom;
        const txBytes = buildSimulationTxBytes(txBody, [signerInfo], simulationFeeCoins(simulationDenom, nativeDenom));
        const {gasInfo} = await getSimulate(refusalAwareRpc(signer.config.queryClient), SimulateRequest.fromPartial({txBytes}));
        const gasEstimated = Number(gasInfo?.gasUsed ?? BigInt(0));
        if (gasEstimated === 0) {
            throw new Error("Gas simulation returned 0");
        }

        return feeForGas(token, {
            nativeGasUsed: gasEstimated,
            tokenGasUsed: gasEstimated,
            gasMultiplier: getGasMultiplier(),
            surchargeSplitGas: true,
        }, gasPrice);
    }, [signingClient, address, feeToken]);

    /**
     * The fee sent when the simulation fails. The simulation is not supposed to fail; this only keeps
     * the most common transactions working while it does: their measured gas (GAS_ESTIMATES, with the
     * same margin as a simulation), FALLBACK_DEFAULT_GAS for any other transaction. Paid like a
     * simulated fee (feeForGas). Never throws: the node may be what failed the simulation, so when
     * pricing the fee fails too, the env gas price and the native denom are used for the same gas.
     */
    const fallbackFee = useCallback(async (messages: EncodeObject[]): Promise<StdFee> => {
        const spec = fallbackTxSpec(messages);
        const gas: GasToPrice = spec
            ? {
                nativeGasUsed: estimateGasUsed(spec),
                tokenGasUsed: estimateGasUsed(spec, {foreignFee: true}),
                gasMultiplier: getGasMultiplier(),
                surchargeSplitGas: true,
            }
            : {
                nativeGasUsed: FALLBACK_DEFAULT_GAS,
                tokenGasUsed: FALLBACK_DEFAULT_GAS,
                gasMultiplier: 1,
                surchargeSplitGas: false,
            };
        try {
            const token = feeToken();
            const txFeeParams = await getTxFeeCollectorParams();
            const gasPrice = resolveGasPrice(txFeeParams?.validatorMinGasFee, token.nativeDenom, getGasPrice());
            return await feeForGas(token, gas, gasPrice);
        } catch (e) {
            console.error("could not price the fallback fee, paying it in the native denom at the env gas price: ", e);
            const nativeGasFee = computeNativeGasFee(gas.nativeGasUsed, getGasPrice(), gas.gasMultiplier);
            return {
                amount: coins(nativeGasFee.amount.toFixed(0), getChainNativeAssetDenom()),
                gas: nativeGasFee.gas.toFixed(0),
            };
        }
    }, [feeToken]);

    const getFee = useCallback(async (messages: EncodeObject[], options?: TxOptions|undefined): Promise<StdFee> => {
        try {
            if (options?.fee) {
                return options.fee;
            } else {
                setProgressTrack("Simulating transaction")
                return await simulateFee(messages, options?.memo);
            }
        } catch (e) {
            if (options?.abortOnSimulationError) {
                throw simulationError((e as any)?.message ?? String(e));
            }
            console.error("fee simulation failed, using the fallback fee: ", e);
            return fallbackFee(messages);
        }
    }, [simulateFee, fallbackFee]);

    const tx = useCallback(async (msgs: EncodeObject[], options?: TxOptions|undefined): Promise<boolean> => {
        const showToasts = options?.toasts !== false;
        // Without toasts, the checks below report through onFailure so the reason is never lost.
        const refuse = (reason: string) => {
            if (showToasts) {
                toast.error(TxStatus.Failed, reason)
            } else if (options?.onFailure) {
                options.onFailure(reason, {stage: 'prepare'})
            }
        }

        if (!address) {
            refuse('Please connect the wallet')
            return false;
        }

        // x/circuit lives on BZE only: a tx signed on another chain (an IBC deposit) is not subject to it.
        // The chain refuses the whole tx when any one message is paused. Fails open (empty list).
        if (chainName === defaultChainName) {
            let paused: string[] = [];
            try {
                paused = pausedAmong(await getDisabledMessages(), msgs.map(m => m.typeUrl));
            } catch (e) {
                // Never let a failed read stop a transaction the chain would accept.
                console.error("could not read the paused messages:", e);
            }
            if (paused.length > 0) {
                refuse(prettyError(`circuit breaker disables execution of this message: ${paused[0]}`) ?? "This action is paused on BeeZee for now.")
                return false;
            }
        }

        if (!(await canUseClient())) {
            refuse('Can not find suitable signing client. Make sure your wallet is installed, connected and unlocked.')
            disconnect()
            return false;
        }

        setProgressTrack("Getting fee")
        const broadcastToastId = showToasts
            ? toast.loading(TxStatus.Broadcasting,'Waiting for transaction to be signed and included in block')
            : undefined
        let success = false;
        let broadcastHash: string | undefined;
        // The broadcast itself was refused (code != 0 before a block): the chain's code and, when it
        // gave one, its log. Nothing entered the mempool, so no fee was charged.
        let refusal: { code: number; log?: string } | undefined;
        if (signingClient) {
            try {
                // For IBC MsgTransfer (and similar) we must bypass amino and sign directly,
                // because bzejs v3's amino converter produces sign-doc bytes that BZE chain
                // rejects with code 4. Build a one-off direct client; fall back to amino
                // client for simulation and non-IBC txs. BeePocket signs every tx this way
                // (signModeFor). The direct client builds the TxRaw from the wallet's
                // returned `signed` doc, so a fee the wallet changed is what gets broadcast.
                const signMode = signModeFor(walletNameOf(wallet), options);
                const activeClient: any = signMode.direct
                    ? await buildDirectSigningClient(signMode.letWalletSetFee)
                    : signingClient;

                // When letting the wallet compute the fee, submit an empty fee amount
                // with a reasonable gas ceiling — Keplr sees `preferNoSetFee: false` on
                // the offline signer wrapper and replaces the amount with `gas × its
                // recommended gas price`. If we pass `gas: "0"` the result is 0, which
                // is why we hand it a sane ceiling that covers an IBC MsgTransfer.
                // BeePocket also gets our fee unless the options let the wallet set it.
                const fee: StdFee = signMode.letWalletSetFee
                    ? { amount: [], gas: "300000" }
                    : await getFee(msgs, options);
                setProgressTrack("Signing transaction")
                const broadcastResult = await (activeClient as any).signAndBroadcast(address, msgs, fee, options?.memo ?? getDefaultTxMemo())
                broadcastHash = broadcastResult?.transactionHash || undefined
                const response = broadcastResult?.broadcastResponse
                if (response && typeof response.code === 'number' && response.code !== 0) {
                    refusal = { code: response.code, log: typeof response.log === 'string' && response.log ? response.log : undefined }
                }
                // A refused transaction was never accepted, so there is nothing to follow: no onBroadcast.
                if (options?.onBroadcast && broadcastHash && !refusal) {
                    options.onBroadcast(broadcastHash)
                }
                setProgressTrack("Waiting for confirmation")
                const resp = await broadcastResult.wait();
                const txHash = resp?.txhash || broadcastResult.transactionHash;
                if (resp?.code === 0) {
                    success = true;
                    setProgressTrack("Transaction sent")
                    if (showToasts && options?.successToast !== false) {
                        // BZE Scan only knows BZE transactions: a tx signed on another
                        // chain (an IBC deposit) gets a plain toast, never a BZE Scan link.
                        if (chainName === defaultChainName) {
                            toast.clickableSuccess(TxStatus.Successful, () => {openExternalLink(getExplorerTxURL(txHash))}, 'View on Explorer');
                        } else {
                            toast.success(TxStatus.Successful);
                        }
                    }

                    if (options?.onSuccess) {
                        options.onSuccess(toTxSuccessResponse(resp))
                    }
                } else {
                    setProgressTrack("Transaction failed")
                    if (showToasts) {
                        toast.error(TxStatus.Failed, prettyError(resp?.rawLog));
                    }
                    if (options?.onFailure) {
                        options.onFailure(prettyError(resp?.rawLog) || "Unknown error", {
                            stage: 'chain',
                            txHash,
                            rawLog: resp?.rawLog,
                            code: resp?.code === undefined ? undefined : Number(resp.code),
                        })
                    }
                }
            } catch (e) {
                console.error(e);
                if (isSimulationError(e)) {
                    // Nothing was signed or sent: report the chain's reason and stop.
                    setProgressTrack("Transaction failed")
                    const reason = prettyError(simulationReason(e.message)) || "Transaction simulation failed"
                    if (showToasts) {
                        toast.error(TxStatus.Failed, reason);
                    }
                    if (options?.onFailure) {
                        options.onFailure(reason, {stage: 'prepare', rawLog: e.message || undefined})
                    }
                } else {
                    // Disconnect on any signer-related error — the signing client is out of sync
                    // with the wallet (e.g. account switched outside the UI between sessions).
                    // A refused broadcast makes wait() throw a bare "broadcast failed with code N": the
                    // chain's log says why, so it takes the error's place.
                    const errMsg = refusal?.log ?? (e as any)?.message ?? "";
                    const isSignerError = [
                        "Failed to retrieve account from signer",
                        "Signer address does not match",
                        "signers mismatch",
                        "Signer mismatched",
                    ].some(pattern => errMsg.includes(pattern));
                    if (isSignerError) {
                        disconnect();
                    }
                    if (showToasts) {
                        toast.error(TxStatus.Failed, prettyError(errMsg));
                    }
                    if (options?.onFailure) {
                        // interchainjs' wait() gives up after 30 s with "... not found within timeout period".
                        const stage: TxFailureStage = !broadcastHash
                            ? 'sign'
                            : errMsg.includes('not found within timeout') ? 'timeout' : 'chain'
                        options.onFailure(prettyError(errMsg) || "Unknown error", {stage, txHash: broadcastHash, rawLog: errMsg || undefined, ...(refusal ? {code: refusal.code} : {})})
                    }
                }
            }
        }
        if (broadcastToastId !== undefined) {
            toast.dismiss(broadcastToastId);
        }
        setTimeout(() => {
            setProgressTrack("")
        }, options?.progressTrackerTimeout || 5000)
        return success;
    }, [address, canUseClient, toast, signingClient, disconnect, getFee, chainName, defaultChainName, buildDirectSigningClient, wallet]);

    return {
        tx,
        progressTrack,
        simulateFee,
    };
};
