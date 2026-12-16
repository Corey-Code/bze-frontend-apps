'use client';

import NextLink from 'next/link';
import {chakra, Flex} from '@chakra-ui/react';
import type {Dao, DaoParams, DaoVotingPowerResponse} from '@bze/bze-ui-kit';
import {useAsync} from '@/hooks/useAsync';
import {daoTabHref} from '@/lib/dao-tabs';
import {loadNominationNotices, noticeRole, noticeTitle, type NominationNoticeDeps} from '@/lib/dao-nominations';
import {loadVotingPower, type DaoView, type DaoViewDeps, type Part} from '@/lib/dao-view-loader';
import {proposerStatus} from '@/lib/propose/eligibility';
import {acceptShortcutHref} from '@/lib/propose/shortcuts';
import {Pill} from './bits';

const linkButton = {
    display: 'inline-flex', alignItems: 'center', h: '32px', px: '12px', borderRadius: '12px', fontSize: '13px', fontWeight: '600',
    textDecoration: 'none', whiteSpace: 'nowrap',
} as const;

const SecondaryLink = ({href, testId, children}: {href: string; testId: string; children: string}) => (
    <chakra.a asChild {...linkButton} color="fg" bg="hg.secondaryFill" borderWidth="1px" borderColor="hg.lineStrong">
        <NextLink href={href} data-testid={testId}>{children}</NextLink>
    </chakra.a>
);

const PrimaryLink = ({href, testId, children}: {href: string; testId: string; children: string}) => (
    <chakra.a asChild {...linkButton} color="white" bgImage="app" _hover={{filter: 'brightness(1.06)'}}>
        <NextLink href={href} data-testid={testId}>{children}</NextLink>
    </chakra.a>
);

interface Props {
    view: DaoView;
    wallet: string | null;
    deps: NominationNoticeDeps;
    viewDeps: DaoViewDeps;
}

/**
 * Board D2: one notice per DAO that nominated this one to run it, above the Overview. Shown only to the wallets
 * that can act on it (`noticeRole`): a proposer gets "Propose accepting" (the composer's accept link), the DAO's own
 * account admin "Accept in the Admin console". A stale nomination says why and offers View only.
 */
export const NominationNotices = ({view, wallet, deps, viewDeps}: Props) => {
    const {dao} = view;
    const params: DaoParams | null = view.params.ok ? view.params.value : null;
    // a closed Stakers DAO needs the wallet's power to tell whether it can propose (member lists and open DAOs do not)
    const needsPower = !!wallet && dao.type === 'DAO_TYPE_STAKE' && !dao.config.open_submission;
    const power = useAsync<Part<DaoVotingPowerResponse | null>>(
        needsPower ? `${dao.id}:${wallet}:power` : null,
        () => loadVotingPower(viewDeps, dao.id, wallet ?? '').then(
            (value): Part<DaoVotingPowerResponse | null> => ({ok: true, value}),
            (): Part<DaoVotingPowerResponse | null> => ({ok: false}),
        ),
    );
    const status = wallet && params && !(needsPower && power.loading)
        ? proposerStatus({dao, params, wallet, power: power.data ?? {ok: false}, openCount: view.openProposals.ok ? view.openProposals.value.length : null, sources: view.sources})
        : null;
    const role = noticeRole(dao, wallet, status);
    const notices = useAsync(role ? `${dao.id}:${dao.address}:notices` : null, () => loadNominationNotices(deps, dao));
    if (!role || !notices.data || notices.data.length === 0) return null;

    return (
        <Flex direction="column" gap="12px" data-testid="nomination-notices">
            {notices.data.map((n) => <Notice key={n.dao.id} dao={dao} nominating={n.dao} stale={n.stale} role={role} />)}
        </Flex>
    );
};

const Notice = ({dao, nominating, stale, role}: {dao: Pick<Dao, 'id' | 'name'>; nominating: {id: string; name: string}; stale: string | null; role: 'console' | 'propose'}) => (
    <Flex
        role="note" gap="12px 16px" align={{base: 'stretch', md: 'center'}} direction={{base: 'column', md: 'row'}} px="16px" py="14px" borderRadius="14px" borderWidth="1px"
        bg={stale ? 'hg.inset' : 'color-mix(in srgb, var(--chakra-colors-hg-accent) 8%, transparent)'}
        borderColor={stale ? 'hg.hairline' : 'color-mix(in srgb, var(--chakra-colors-hg-accent) 35%, transparent)'}
        data-testid={`nomination-notice-${nominating.id}`} data-stale={stale ? '' : undefined}
    >
        <Flex direction="column" gap="4px" minW="0" flex="1" fontSize="14px" lineHeight="1.5">
            <Flex gap="8px" align="center" wrap="wrap">
                <chakra.strong color="fg" overflowWrap="anywhere" data-testid="nomination-notice-title">{noticeTitle(nominating.name, dao.name)}</chakra.strong>
                {stale ? <Pill tone="neutral" testId="nomination-notice-pill">Stale</Pill> : <Pill tone="amber" testId="nomination-notice-pill">Nominated</Pill>}
            </Flex>
            <chakra.span color="hg.text.secondary" data-testid="nomination-notice-text">{stale ?? 'Accepting needs a proposal.'}</chakra.span>
        </Flex>
        <Flex gap="8px" flex="none" wrap="wrap">
            <SecondaryLink href={daoTabHref(nominating.id)} testId="nomination-notice-view">{`View ${nominating.name}`}</SecondaryLink>
            {!stale && (role === 'console'
                ? <PrimaryLink href={daoTabHref(dao.id, 'admin')} testId="nomination-notice-console">Accept in the Admin console</PrimaryLink>
                : <PrimaryLink href={acceptShortcutHref(dao.id, nominating.id)} testId="nomination-notice-propose">Propose accepting</PrimaryLink>)}
        </Flex>
    </Flex>
);
