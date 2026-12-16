'use client';

import {useState} from 'react';
import {
    buildCancelDaoProposalMsg, buildCleanupDaoProposalMsg, buildDaoVoteMsg, buildSettleDaoProposalMsg,
    getChainNativeAssetDenom, getTxLanding, useBalance, useSDKTx, useTxFeeDenom,
    type TxLanding,
} from '@bze/bze-ui-kit';
import type {EncodeObject} from '@bze/bzejs/types';
import {useActionFlow, type ActionFlow, type ActionKind, type FlowState} from '@/hooks/useActionFlow';
import type {AsyncValue} from '@/hooks/useAsync';
import {sendDaoTx} from '@/lib/dao-tx';
import {blockedReason, gasState, proposalActions, type GasState, type MyVoteState, type ProposalActionsView, type VoteChoice} from '@/lib/proposal-actions';
import type {MyVote, ProposalDeps, ProposalPageData} from '@/lib/proposal-loader';
import type {ProposalModel} from '@/lib/proposal-model';
import {statusLabel} from '@/lib/proposal-status';

/** The dialog that is open: the vote (with the option picked on the page), vote and settle, settle / retry / mark expired, cancel, clean up. */
export type ProposalDialog =
    | {kind: 'vote'; option: VoteChoice | null}
    | {kind: 'vote-settle'}
    | {kind: 'settle'}
    | {kind: 'cancel'}
    | {kind: 'cleanup'};

/** The dialog's title and the line under it. */
export interface DialogHead {
    title: string;
    sub: string;
}

/** The head of a dialog as the proposal is when it opens: it then stays, so it always names what was signed. */
function dialogHead(dialog: ProposalDialog, view: ProposalActionsView, model: ProposalModel): DialogHead {
    const named = `#${model.id} · ${model.title}`;
    switch (dialog.kind) {
        case 'vote': return {title: view.vote?.current ? 'Change your vote' : 'Vote on this proposal', sub: named};
        case 'vote-settle': return {title: 'Vote yes and settle now?', sub: named};
        case 'cancel': return {title: 'Cancel your proposal?', sub: named};
        case 'cleanup': return {title: `Clean up #${model.id}`, sub: `Finished · ${statusLabel(model.status).toLowerCase()}`};
        case 'settle': {
            const kind = view.settle?.kind;
            if (kind === 'retry') return {title: `Retry the actions of #${model.id}`, sub: model.title};
            if (kind === 'expire') return {title: `Mark #${model.id} expired`, sub: model.title};
            return {title: `Settle proposal #${model.id}`, sub: `${model.title} · ${kind === 'early' ? 'expedite bars met' : 'voting ended'}`};
        }
    }
}

/** Everything the page's action parts (Your vote, the state card, the dialogs) draw from: one flow, one dialog. */
export interface ProposalActions {
    view: ProposalActionsView;
    /** Why nothing can be signed now; empty when the wallet can sign. */
    blocked: string;
    gas: GasState;
    wallet: string | null;
    flow: ActionFlow;
    /** The wallet's progress text while a transaction is signed and sent. */
    progress: string;
    dialog: ProposalDialog | null;
    /**
     * The open dialog's title and subtitle, worked out when it opened and kept until it closes (the result panel
     * must not rename it). "Only vote yes" in the vote-and-settle dialog turns it into the vote's title.
     */
    head: DialogHead | null;
    /** The flow's state when the dialog opened: the dialog shows its form until the flow moves on from it. */
    stateAtOpen: FlowState | null;
    open: (dialog: ProposalDialog) => void;
    close: () => void;
    vote: (option: VoteChoice) => void;
    voteAndSettle: () => void;
    settle: () => void;
    cancel: () => void;
    cleanup: () => void;
}

export interface ProposalActionsInput {
    deps: ProposalDeps;
    data: ProposalPageData;
    wallet: string | null;
    nowMs: number;
    /** The wallet's ballot and eligible weight, read once by the page. */
    mine: AsyncValue<MyVote>;
    /** Re-reads the proposal in place after a transaction. */
    refresh: () => Promise<'ok' | 'gone' | 'failed'>;
    /** What the proposal shows now (status and tally), read fresh after a re-read. */
    fingerprint: () => string;
    /** Where a broadcast transaction stands on the node (ui-kit's `getTxLanding` by default). */
    lookupTx?: (hash: string) => Promise<TxLanding>;
    /** Set when a retry would fail the same way: Retry is off with this reason. */
    retryOff?: string;
    /** Called when a vote dialog opens (vote, vote and settle): the page re-reads the wallet's voting power. */
    onVoteOpen?: () => void;
}

const myVoteState = (wallet: string | null, mine: AsyncValue<MyVote>): MyVoteState => {
    if (!wallet) return {state: 'ok', ballot: null, eligibleWeight: null};
    if (mine.loading) return {state: 'loading'};
    if (mine.error || !mine.data) return {state: 'failed'};
    return {state: 'ok', ballot: mine.data.ballot, eligibleWeight: mine.data.eligibleWeight};
};

/**
 * The actions on a proposal: vote and revote, vote and settle in one transaction, settle, retry or mark expired,
 * cancel (the proposer) and clean up. What is offered comes from `proposalActions`; every transaction goes through
 * one `useActionFlow` (its lock is what keeps a transaction from being sent twice) with `daoTxOptions`.
 */
export function useProposalActions({deps, data, wallet, nowMs, mine, refresh, fingerprint, lookupTx = getTxLanding, retryOff, onVoteOpen}: ProposalActionsInput): ProposalActions {
    const {model} = data;
    const {tx, progressTrack} = useSDKTx();
    // The denom the fee is really paid in: a saved fee token that can't pay fees right now leaves it at BZE.
    const fee = useTxFeeDenom();
    const native = useBalance(getChainNativeAssetDenom());
    const feeToken = useBalance(fee.denom);
    const flow = useActionFlow({
        // the dialog's own panel tells the result and links the transaction: no success toast next to it
        send: (msgs) => sendDaoTx(tx, msgs, undefined, {successToast: false}),
        refresh,
        fingerprint,
        lookupTx,
        isGone: async () => (await deps.chain.getProposal(model.id)) === null,
    });
    const [dialog, setDialog] = useState<{open: ProposalDialog; at: FlowState; head: DialogHead} | null>(null);

    const gas = gasState({loading: fee.isLoading || native.isLoading || feeToken.isLoading, nativeEmpty: native.balance.amount.isZero(), feeTokenEmpty: feeToken.balance.amount.isZero()});
    const params = data.params.ok ? data.params.value : null;
    const view = proposalActions({model, wallet, myVote: myVoteState(wallet, mine), params, gas, nowMs, retryOff});

    const run = (kind: ActionKind, msgs: EncodeObject[]) => void flow.run(kind, msgs);
    const voteMsg = (option: VoteChoice): EncodeObject => buildDaoVoteMsg({voter: wallet ?? '', proposalId: model.id, option});
    const settleMsg = (): EncodeObject => buildSettleDaoProposalMsg({sender: wallet ?? '', proposalId: model.id});

    return {
        view,
        blocked: blockedReason(wallet, gas),
        gas,
        wallet,
        flow,
        progress: progressTrack,
        dialog: dialog?.open ?? null,
        head: dialog?.head ?? null,
        stateAtOpen: dialog?.at ?? null,
        open: (next) => {
            if (next.kind === 'vote' || next.kind === 'vote-settle') onVoteOpen?.();
            setDialog({open: next, at: flow.state, head: dialogHead(next, view, model)});
        },
        close: () => setDialog(null),
        vote: (option) => {
            // "Only vote yes" sends a plain vote from the vote-and-settle dialog: from then on it is the vote's dialog
            if (!flow.locked && dialog?.open.kind === 'vote-settle') {
                setDialog({...dialog, head: {title: 'Vote on this proposal', sub: dialog.head.sub}});
            }
            run('vote', [voteMsg(option)]);
        },
        voteAndSettle: () => run('vote-settle', [voteMsg('YES'), settleMsg()]),
        // a retry is the same message as a settle; the flow keeps which one it was for the result
        settle: () => run(view.settle?.kind === 'retry' ? 'retry' : 'settle', [settleMsg()]),
        cancel: () => run('cancel', [buildCancelDaoProposalMsg({proposer: wallet ?? '', proposalId: model.id})]),
        cleanup: () => void flow.runCleanup(buildCleanupDaoProposalMsg({sender: wallet ?? '', proposalId: model.id, limit: 0})),
    };
}
