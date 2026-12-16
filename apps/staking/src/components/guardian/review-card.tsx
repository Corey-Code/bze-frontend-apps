'use client';

import {useState} from 'react';
import NextLink from 'next/link';
import {Box, Button, chakra, Flex, Link} from '@chakra-ui/react';
import {
    getChainNativeAssetDenom, getExplorerProposalURL, hgVariant, Notice, useBalances, useBZETx, useGasPrice, useTxFeeDenom, type TxFailureDetails,
} from '@bze/bze-ui-kit';
import type {EncodeObject, StdFee} from '@bze/bzejs/types';
import {GUARDIAN_MSG} from '@/lib/guardian/messages';
import {classifyFailure, feeShortfall, fixedFee, looksLikeDirectSignProblem, type FailureKind, type FeeShortfall} from '@/lib/guardian/outcome';
import {reviewMsg} from '@/lib/guardian/review';
import {fromMicro, GOV_SUBMIT_PROPOSAL, submittedProposal} from '@/lib/guardian/undo';
import type {DenomResolver} from '@/lib/governance/details';

// The step between a form and the wallet: the exact message (type URL and the
// fields the chain reads back from the signed bytes), what it does in plain
// words, and that only governance undoes it. Signing simulates first and stops
// before the wallet opens when the chain refuses the message; when no node can
// run the simulation, the guardian may sign anyway with a fixed gas limit.

/**
 * Direct (protobuf) signing on the x/dao path: the amino JSON on this chain drops zero values,
 * and a 0 % rate-limit quota must reach the chain as "0". bzejs 4.1.0 fixes the converters; amino
 * comes back once an amino-signed guardian tx from a Ledger account succeeds on testnet. No signing with a fallback fee when
 * the simulation fails, and the page shows the outcome itself.
 */
const SIMULATED = {useDirectSign: true, abortOnSimulationError: true, toasts: false} as const;

const DIRECT_HINT = 'This wallet may not sign in direct mode (a Ledger account cannot). Use a software account in Keplr or Leap.';

type Outcome =
    | {kind: 'idle'}
    | {kind: 'signing'}
    | {kind: 'done'; txHash?: string; proposal?: {id: string; voting: boolean} | null}
    | {kind: 'failed'; failure: FailureKind; reason: string; details?: TxFailureDetails};

const isHalt = (msg: EncodeObject) => msg.typeUrl === GUARDIAN_MSG.haltChain;
const isProposal = (msg: EncodeObject) => msg.typeUrl === GOV_SUBMIT_PROPOSAL;

/** What the warning under the message says before signing. */
function undoNote(msg: EncodeObject): string {
    if (isHalt(msg)) return 'This cannot be undone by any message. Only a new binary with a handler for the halt, or every validator skipping the height, restarts the chain.';
    if (isProposal(msg)) {
        return 'The messages run only if the proposal passes, all of them or none: one that fails then (something already undone, a type still disabled) '
            + 'fails the whole proposal. The simulation checks the submission, not the messages.';
    }
    return 'Undoing this needs a governance vote: the guardian can only stop things, never restart them.';
}

function Done({txHash, proposal}: {txHash?: string; proposal?: {id: string; voting: boolean} | null}) {
    const tx = txHash ? `Transaction ${txHash}.` : '';
    if (proposal === undefined) {
        return <Notice status="success" title="Done. The chain accepted it.">{tx}</Notice>;
    }
    if (proposal === null) {
        return (
            <Notice status="success" title="Submitted.">
                <chakra.span display="block">{tx}</chakra.span>
                <Link asChild color="hg.link" fontWeight="600"><NextLink href="/governance">Find it in the proposals</NextLink></Link>
            </Notice>
        );
    }
    return (
        <Notice status="success" title={`Submitted: proposal #${proposal.id}.`}>
            <chakra.span display="block">{tx}</chakra.span>
            {proposal.voting ? (
                <Link asChild color="hg.link" fontWeight="600" data-testid="guardian-proposal-link">
                    <NextLink href={`/governance/${proposal.id}`}>{`Open proposal #${proposal.id}: the vote is on`}</NextLink>
                </Link>
            ) : (
                <Link href={getExplorerProposalURL(proposal.id)} target="_blank" rel="noopener noreferrer" color="hg.link" fontWeight="600" data-testid="guardian-proposal-link">
                    {`It waits in its deposit period until the deposits reach the minimum: see proposal #${proposal.id} on the explorer`}
                </Link>
            )}
        </Notice>
    );
}

const MAX_LOG_LENGTH = 500;

function RawLog({details, reason}: {details?: TxFailureDetails; reason: string}) {
    if (!details?.rawLog || details.rawLog === reason) return null;
    const log = details.rawLog.length > MAX_LOG_LENGTH ? `${details.rawLog.slice(0, MAX_LOG_LENGTH)}…` : details.rawLog;
    return <chakra.code display="block" mt="6px" fontSize="12px" wordBreak="break-all">{log}</chakra.code>;
}

/**
 * How much is missing and what to do. The chain's own figure can be tiny (a simulation offers one
 * micro-unit as its fee), so the amount to top up to is never below the fixed-gas fee.
 */
function shortfallText({have, need}: FeeShortfall, fee: StdFee, resolve?: DenomResolver): {token: string; text: string} {
    const native = getChainNativeAssetDenom();
    const denom = need?.denom ?? have?.denom ?? native;
    const unit = resolve?.(denom) ?? (denom === native ? {ticker: 'BZE', decimals: 6} : undefined);
    const token = unit?.ticker ?? denom;
    const amount = (micro: string) => (unit ? `${fromMicro(micro, unit.decimals)} ${token}` : `${micro} ${denom}`);
    const has = have ? `The wallet has ${amount(have.amount)}. ` : '';
    if (denom !== native) {
        return {token, text: `${has}Top up ${token}, or choose BZE as the fee token in the settings, then try again.`};
    }
    const floor = fee.amount[0].amount;
    const target = need && Number(need.amount) > Number(floor) ? need.amount : floor;
    return {token, text: `${has}The fee needs at least about ${amount(target)}. Top up the wallet, then try again.`};
}

/** What a failure means, by what actually happened. */
function FailureNotice({msg, failure, reason, details, fee, resolve}: {
    msg: EncodeObject; failure: FailureKind; reason: string; details?: TxFailureDetails; fee: StdFee; resolve?: DenomResolver;
}) {
    switch (failure) {
        case 'no-funds': {
            const {token, text} = shortfallText(feeShortfall(details?.rawLog ?? '') ?? {}, fee, resolve);
            const outcome = details?.stage === 'prepare' ? 'Nothing was signed.' : 'Nothing changed.';
            return (
                <Notice status="danger" title={`Not enough ${token} to pay the fee. ${outcome}`}>
                    <chakra.span display="block">{text}</chakra.span>
                    <RawLog details={details} reason={reason} />
                </Notice>
            );
        }
        case 'refused':
            return (
                <Notice status="danger" title="The chain refuses this: nothing was signed.">
                    <chakra.span display="block">{reason}</chakra.span>
                    <RawLog details={details} reason={reason} />
                </Notice>
            );
        case 'unreachable':
            return (
                <Notice status="warning" title="Couldn't reach a node to check this. Nothing was signed.">
                    <chakra.span display="block">You can try again, or sign anyway with a fixed gas limit: the chain still refuses a message it does not accept, and then keeps the fee.</chakra.span>
                    <RawLog details={details} reason={reason} />
                </Notice>
            );
        case 'rejected':
            return <Notice status="info" title="You rejected it in the wallet. Nothing was sent." />;
        case 'not-sent':
            return (
                <Notice status="danger" title="Not sent: the wallet or the node stopped it.">
                    <chakra.span display="block">{reason}</chakra.span>
                    <RawLog details={details} reason={reason} />
                    {looksLikeDirectSignProblem(`${details?.rawLog ?? ''} ${reason}`) && <chakra.span display="block" mt="6px">{DIRECT_HINT}</chakra.span>}
                </Notice>
            );
        case 'unknown':
            return isHalt(msg) ? (
                <Notice status="warning" title="Sent. The chain is expected to stop at the next block.">
                    {`The confirmation may never arrive because the nodes stop. Transaction ${details?.txHash ?? ''}`}
                </Notice>
            ) : (
                <Notice status="warning" title="Sent, but the outcome is unknown.">
                    {`It may have landed: check transaction ${details?.txHash ?? ''} on the explorer before sending anything again.`}
                </Notice>
            );
        case 'chain-refused':
            return (
                <Notice status="danger" title="The chain refused it. Nothing changed.">
                    <chakra.span display="block">{reason}</chakra.span>
                    <RawLog details={details} reason={reason} />
                </Notice>
            );
        default:
            return <Notice status="danger">{reason}</Notice>;
    }
}

export interface ReviewCardProps {
    msg: EncodeObject;
    /** What the page's state says the chain may refuse; the simulation decides. */
    warnings?: string[];
    resolve?: DenomResolver;
    onCancel: () => void;
    /** The chain accepted the message: re-read the state (or the proposals). */
    onDone: () => void;
}

export function ReviewCard({msg, warnings = [], resolve, onCancel, onDone}: ReviewCardProps) {
    const {tx, progressTrack} = useBZETx();
    const gasPrice = useGasPrice();
    const [outcome, setOutcome] = useState<Outcome>({kind: 'idle'});
    const review = reviewMsg(msg, resolve);
    const native = getChainNativeAssetDenom();
    const fee: StdFee = fixedFee(msg, gasPrice, native);
    // The denom the fee is really paid in: a saved fee token that can't pay fees right now leaves it at BZE.
    const {denom: feeDenom, isLoading: feeDenomLoading} = useTxFeeDenom();
    const {balances, getBalanceByDenom, isLoading: balancesLoading} = useBalances();
    const held = getBalanceByDenom(native).amount;
    // Only a warning, the simulation decides. An empty list is an empty wallet or a failed read,
    // so it is not reported as a balance of zero.
    let lowBalance: {title: string; text: string} | undefined;
    if (!balancesLoading && !feeDenomLoading && feeDenom === native && held.lt(fee.amount[0].amount)) {
        const known = balances.length > 0;
        const {token, text} = shortfallText(known ? {have: {amount: held.toFixed(0), denom: native}} : {}, fee, resolve);
        lowBalance = {title: known ? `Not enough ${token} to pay the fee.` : 'No balance found for this wallet.', text};
    }

    const send = async (options: {fee?: StdFee}) => {
        setOutcome({kind: 'signing'});
        // filled by the callbacks during the await
        const seen: {failure?: Outcome; hash?: string; response?: object} = {};
        const ok = await tx([msg], {
            ...(options.fee ? {useDirectSign: true, toasts: false, fee: options.fee} : SIMULATED),
            onBroadcast: (hash) => {
                seen.hash = hash;
            },
            onSuccess: (response) => {
                seen.response = response;
            },
            onFailure: (reason, details) => {
                seen.failure = {kind: 'failed', failure: classifyFailure(details, reason), reason, details};
            },
        });
        if (ok) {
            setOutcome({kind: 'done', txHash: seen.hash, ...(isProposal(msg) ? {proposal: submittedProposal(seen.response)} : {})});
            onDone();
            return;
        }
        // a hash with no failure reported still means the transaction is out there
        setOutcome(seen.failure ?? (seen.hash
            ? {kind: 'failed', failure: 'unknown', reason: 'No confirmation.', details: {stage: 'timeout', txHash: seen.hash}}
            : {kind: 'failed', failure: 'not-sent', reason: 'The transaction did not go through.'}));
    };

    const busy = outcome.kind === 'signing';
    const failure = outcome.kind === 'failed' ? outcome.failure : undefined;
    // Once a transaction is on its way with an unknown outcome, this card never signs again.
    const finished = outcome.kind === 'done' || failure === 'unknown';

    return (
        <Box mt="14px" p="14px" borderWidth="1px" borderColor="hg.divider" borderRadius="12px" bg="hg.inset" data-testid="guardian-review">
            <chakra.p m="0" fontWeight="700" data-testid="guardian-review-sentence">{review.sentence}</chakra.p>
            {review.details.map((d) => (
                <chakra.p key={d} m="4px 0 0" fontSize="14px" color="fg.muted">{d}</chakra.p>
            ))}
            <chakra.p m="10px 0 4px" fontSize="12px" fontWeight="600" color="hg.text.faint">Message</chakra.p>
            <chakra.pre
                m="0" p="10px" fontSize="12px" borderRadius="8px" bg="bg" overflowX="auto" whiteSpace="pre-wrap" wordBreak="break-all"
                data-testid="guardian-review-json"
            >
                {JSON.stringify({'@type': review.typeUrl, ...review.json}, null, 2)}
            </chakra.pre>
            {warnings.map((w) => (
                <Box key={w} mt="10px" data-testid="guardian-review-warning"><Notice status="info">{w}</Notice></Box>
            ))}
            <Box mt="10px">
                <Notice status="warning">{undoNote(msg)}</Notice>
            </Box>
            {lowBalance && !busy && !finished && failure !== 'no-funds' && (
                <Box mt="10px" data-testid="guardian-review-low-balance">
                    <Notice status="warning" title={lowBalance.title}>{lowBalance.text}</Notice>
                </Box>
            )}
            {outcome.kind === 'failed' && (
                <Box mt="10px">
                    <FailureNotice msg={msg} failure={outcome.failure} reason={outcome.reason} details={outcome.details} fee={fee} resolve={resolve} />
                </Box>
            )}
            {outcome.kind === 'done' && (
                <Box mt="10px"><Done txHash={outcome.txHash} proposal={outcome.proposal} /></Box>
            )}
            {finished ? (
                <Button mt="10px" variant={hgVariant('secondary')} onClick={onCancel}>Close</Button>
            ) : (
                <>
                    <Flex mt="12px" gap="10px" wrap="wrap" align="center">
                        <Button variant={hgVariant(isHalt(msg) ? 'danger' : 'primary')} onClick={() => send({})} loading={busy} disabled={busy}>
                            {failure ? 'Simulate and sign again' : 'Simulate and sign'}
                        </Button>
                        {failure === 'unreachable' && (
                            <Button variant={hgVariant('secondary')} onClick={() => send({fee})} disabled={busy}>
                                {`Sign anyway with a fixed gas limit (${fee.gas} gas)`}
                            </Button>
                        )}
                        <Button variant={hgVariant('secondary')} onClick={onCancel} disabled={busy}>Back</Button>
                        {busy && progressTrack && <chakra.span fontSize="13px" color="fg.muted">{progressTrack}</chakra.span>}
                    </Flex>
                    <chakra.p m="8px 0 0" fontSize="12px" color="hg.text.faint">
                        The transaction is simulated first and signed in direct mode, one action per transaction.
                    </chakra.p>
                </>
            )}
        </Box>
    );
}
