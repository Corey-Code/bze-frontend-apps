'use client';

import {useEffect, useMemo, useState} from 'react';
import NextLink from 'next/link';
import {useRouter} from 'next/navigation';
import {chakra, Flex} from '@chakra-ui/react';
import {Notice, PageState, useSDKTx} from '@bze/bze-ui-kit';
import type {TxLanding} from '@bze/bze-ui-kit';
import {useAdminFlow} from '@/hooks/useAdminFlow';
import {useAsync} from '@/hooks/useAsync';
import type {ActionKind} from '@/hooks/useActionFlow';
import {consoleRole} from '@/lib/admin/access';
import type {NominationChain} from '@/lib/admin/nomination';
import type {DaoView} from '@/lib/dao-view-loader';
import {browserStorage} from '@/lib/browser-storage';
import type {Relations} from '@/lib/propose/relations';
import {createdByTx, createsDao, type SubDaoLookup} from '@/lib/sub-dao-created';
import {FlowMessage, TxLink} from '@/components/flow-message';
import {AcceptPanel, AdminHero, ExecutePanel, HandOverCard, HandOverPanel} from './panels';

const SENT: Record<ActionKind, string> = {
    'admin-execute': 'The DAO ran your actions.',
    nominate: 'The nomination is sent: the nominee has to accept.',
    withdraw: 'The nomination is withdrawn.',
    'hand-over': 'The DAO now belongs to its voters.',
    accept: 'You are now the admin of this DAO.',
    vote: 'Sent.', 'vote-settle': 'Sent.', settle: 'Sent.', retry: 'Sent.', cancel: 'Sent.', cleanup: 'Sent.',
};

interface Props {
    view: DaoView;
    relations: Relations;
    /** The connected wallet; null while none is (a failed transaction can disconnect it: the console stays, its message with it). */
    wallet: string | null;
    /** The wallet the flow belongs to: the last one that was connected, so what a transaction left behind is not lost with a disconnect. */
    flowWallet: string;
    nominationChain: NominationChain;
    /** Re-reads the DAO from the chain in place after a transaction. */
    refresh: () => Promise<'ok' | 'failed'>;
    /** What the DAO record shows now, read fresh after a re-read. */
    fingerprint: () => string;
    lookupTx: (hash: string) => Promise<TxLanding>;
    /** Reads back the SubDAOs a run created, from its transaction; without it the console goes back to the DAO page at once. */
    subDaoLookup?: SubDaoLookup;
}

/**
 * The console of one DAO for the connected wallet. What it shows comes from `consoleRole` alone, read from
 * the chain's DAO record: the page's address carries no word about who may do what. Every operation shares one
 * flow, so a transaction that may still land locks all of them, and after one that landed the DAO is read
 * again and the wallet is sent back to the DAO page.
 */
export const Console = ({view, relations, wallet, flowWallet, nominationChain, refresh, fingerprint, lookupTx, subDaoLookup}: Props) => {
    const {dao} = view;
    const role = consoleRole(dao, wallet);
    const router = useRouter();
    const {tx, progressTrack} = useSDKTx();
    const storage = useMemo(() => browserStorage(), []);
    const {flow, run, foreignLock} = useAdminFlow({sign: tx, daoId: dao.id, wallet: flowWallet, storage, refresh, fingerprint, lookupTx});

    const back = `/dao/${dao.id}`;
    const done = flow.state.phase === 'sent' && flow.state.reread === 'ok';
    // a run that created SubDAOs stays here with a link to each (board F6); any other goes back to the DAO page at once
    const [sentCreate, setSentCreate] = useState(false);
    const ran = done && sentCreate && flow.state.phase === 'sent' && flow.state.kind === 'admin-execute' && flow.state.txHash ? flow.state.txHash : null;
    const created = useAsync(ran && subDaoLookup ? `${ran}:created` : null, () => createdByTx(subDaoLookup!, ran!, dao.address));
    const stay = ran !== null && !!subDaoLookup && (created.loading || (created.data?.length ?? 0) > 0);
    useEffect(() => {
        if (done && !stay) router.push(back);
    }, [done, stay, router, back]);

    const onSend = (kind: ActionKind, msgs: Parameters<typeof run>[1]) => {
        setSentCreate(kind === 'admin-execute' && createsDao(msgs));
        void run(kind, msgs);
    };
    const panels = wallet ? {view, wallet, locked: flow.locked || foreignLock !== null, onSend} : null;

    return (
        <Flex direction="column" gap="24px" minW="0" data-testid="admin-console" data-role={role}>
            <FlowMessage state={flow.state} progress={progressTrack} onRecheck={() => void flow.recheck()} sentTitle={(kind) => SENT[kind]} subject="DAO" onRelease={flow.state.phase === 'unconfirmed' && flow.state.kind === 'admin-execute' ? flow.release : undefined} />

            {created.data && created.data.length > 0 && (
                <div data-testid="sub-dao-created-note">
                    <Notice status="success" title={`Created ${created.data.map((c) => c.name ?? 'a SubDAO').join(', ')}`}>
                        <Flex direction="column" gap="6px">
                            <span>{`${dao.name} runs ${created.data.length === 1 ? 'it' : 'them'}.`}</span>
                            <Flex gap="16px" wrap="wrap">
                                {created.data.map((c) => (
                                    <chakra.a key={c.id} asChild color="hg.link" fontWeight="600"><NextLink href={`/dao/${c.id}`} data-testid="created-sub-dao-link">{`Open ${c.name ?? 'the new SubDAO'}`}</NextLink></chakra.a>
                                ))}
                                <chakra.a asChild color="hg.link" fontWeight="600"><NextLink href={back}>{`Back to ${dao.name}`}</NextLink></chakra.a>
                            </Flex>
                        </Flex>
                    </Notice>
                </div>
            )}

            {foreignLock && (
                <div data-testid="foreign-lock">
                    <Notice status="warning" title="Another tab has a transaction that may still land">
                        <span>{'Nothing is sent from here until it is settled there. Its hash: '}<TxLink hash={foreignLock} /></span>
                    </Notice>
                </div>
            )}

            {!wallet && !done && (
                <div data-testid="admin-needs-wallet">
                    <PageState kind="empty" title="Connect your wallet" description="The admin console is for the admin of this DAO and for the account nominated to take it over." />
                </div>
            )}

            {wallet && role === 'none' && !done && (
                <div data-testid="no-console">
                    <PageState
                        kind="empty"
                        title="No console for this wallet"
                        description={dao.admin === dao.address
                            ? `${dao.name} is governed by its voters: it has no admin, so there is no admin console.`
                            : 'The admin console is for the admin of this DAO and for the account nominated to take it over.'}
                        action={<chakra.a asChild color="hg.link" fontWeight="600"><NextLink href={back}>{`Back to ${dao.name}`}</NextLink></chakra.a>}
                    />
                </div>
            )}

            {panels && role === 'admin' && !done && (
                <>
                    <AdminHero dao={dao} />
                    <Flex direction="column" gap="20px" minW="0">
                        <ExecutePanel {...panels} relations={relations} />
                        <HandOverCard {...panels} />
                        <HandOverPanel {...panels} relations={relations} />
                    </Flex>
                </>
            )}

            {panels && role === 'nominee' && !done && <AcceptPanel {...panels} chain={nominationChain} />}

            {flow.state.phase === 'idle' && (
                <chakra.p m="0" fontSize="12px" color="hg.text.faint" data-testid="ledger-note">These transactions are signed in direct mode, which a Ledger cannot approve yet. Use a software wallet.</chakra.p>
            )}
        </Flex>
    );
};
