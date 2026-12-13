import type {DaoVotingPowerResponse} from '@bze/bze-ui-kit';
import {loadVotingPower, type DaoView, type DaoViewDeps, type Part} from '@/lib/dao-view-loader';
import {proposerStatus, type ProposerStatus} from '@/lib/propose/eligibility';
import {useAsync} from './useAsync';

/**
 * The composer's `proposerStatus` for a DAO page: a closed Stakers DAO also needs the wallet's voting power, which
 * is read here. Null without a wallet or the chain's params, and while that power is still loading.
 */
export function useProposerStatus(deps: DaoViewDeps, view: Pick<DaoView, 'dao' | 'params' | 'openProposals' | 'sources'>, wallet: string | null): ProposerStatus | null {
    const {dao} = view;
    const needsPower = !!wallet && dao.type === 'DAO_TYPE_STAKE' && !dao.config.open_submission;
    const power = useAsync<Part<DaoVotingPowerResponse | null>>(
        needsPower ? `${dao.id}:${wallet}:power` : null,
        () => loadVotingPower(deps, dao.id, wallet ?? '').then(
            (value): Part<DaoVotingPowerResponse | null> => ({ok: true, value}),
            (): Part<DaoVotingPowerResponse | null> => ({ok: false}),
        ),
    );
    if (!wallet || !view.params.ok || (needsPower && power.loading)) return null;
    return proposerStatus({
        dao, params: view.params.value, wallet,
        power: power.data ?? {ok: false},
        openCount: view.openProposals.ok ? view.openProposals.value.length : null,
        sources: view.sources,
    });
}
