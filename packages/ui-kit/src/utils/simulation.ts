import {AuthInfo, Fee, SignerInfo, Tx, TxBody} from "@bze/bzejs/cosmos/tx/v1beta1/tx";

/**
 * The fee a gas simulation must carry so the chain runs the same code path as the real tx.
 *
 * The fee is never empty: the ante handler only deducts a fee that is present, so a simulation
 * without one skips the transfer to the fee collector and under-counts every tx by ~20k gas
 * (BZE testnet: set denom branding simulated 41.6k with an empty fee, 62k with 1ubze, executed
 * 60.5k — out of gas at the 60k a 1.5 multiplier gave its empty-fee simulation).
 *
 * In another token the fee also makes the txfeecollector record the fee denom, so module fees
 * (create market/pool/reward, trading fees, ...) are captured in the token and swapped through
 * its pool inside the tx, which costs far more gas than the native capture (create denom reward
 * simulated ~77k with an empty fee, executed ~175k). The network fee itself is only moved to the
 * txfeecollector module in the tx and swapped in its EndBlock, outside the tx's gas. A
 * simulation with the fee denom therefore measures everything the tx will use, and `useTx` puts
 * the same small margin on it for every fee token. One unit of the fee denom is enough; the
 * amount does not matter.
 */
export function simulationFeeCoins(feeDenom: string, nativeDenom: string): { denom: string; amount: string }[] {
    return [{denom: feeDenom || nativeDenom, amount: "1"}];
}

/** The unsigned tx bytes sent to `cosmos.tx.v1beta1.Service/Simulate`. */
export function buildSimulationTxBytes(
    txBody: TxBody,
    signerInfos: SignerInfo[],
    feeAmount: { denom: string; amount: string }[],
): Uint8Array {
    const authInfo = AuthInfo.fromPartial({
        signerInfos,
        fee: Fee.fromPartial({amount: feeAmount, gasLimit: BigInt(0)}),
    });
    const tx = Tx.fromPartial({
        body: txBody,
        authInfo,
        signatures: signerInfos.map(() => new Uint8Array(0)),
    });

    return Tx.encode(tx).finish();
}

/** The part of the interchainjs query client {@link refusalAwareRpc} needs. */
export interface AbciQuerier {
    queryAbci(params: { path: string; data: Uint8Array }): Promise<{ code?: number; log?: string; value: Uint8Array }>;
}

// The node ends a refusal with its source location and the gas used, of no use to a reader.
const ERROR_LOCATION = /\s*\[[^\[\]\s]+:\d+\](?:\s*with gas used: '\d+')?\s*$/;
const MAX_LOG_LENGTH = 500;
const ABCI_PREFIX = /^ABCI query failed \(code \d+\): /;

const shortLog = (log: string): string => {
    const text = log.replace(ERROR_LOCATION, '');
    return text.length > MAX_LOG_LENGTH ? `${text.slice(0, MAX_LOG_LENGTH)}…` : text;
};

/** A simulation error as a person should read it: the chain's words without the query wrapper. */
export const simulationReason = (message: string): string => message.replace(ABCI_PREFIX, '');

/**
 * An rpc for the generated query helpers that throws when the node answers with an error.
 *
 * The interchainjs query client's own `request` returns the response value without looking at
 * its code, so a refused simulation decodes as an empty answer and the chain's reason is lost.
 * The message keeps interchainjs' "ABCI query failed (code N): <log>" form, with the log shortened.
 */
export function refusalAwareRpc(client: AbciQuerier) {
    return {
        async request(service: string, method: string, data: Uint8Array): Promise<Uint8Array> {
            const {code, log, value} = await client.queryAbci({path: `/${service}/${method}`, data});
            if (code) {
                throw new Error(`ABCI query failed (code ${code}): ${shortLog(log ?? '')}`);
            }

            return value;
        },
    };
}
