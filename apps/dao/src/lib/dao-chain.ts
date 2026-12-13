import {
    DaoModuleNotSupportedError,
    getAddressBalances, getDao, getDaoBallot, getDaoBallots, getDaoProposal, getDaoByAddress, getDaoController, getDaoParams, getDaoProposals, getDaoVotingPower,
    getDaos, getDaosByAdmin, getDenomReward, getDenomRewardParticipations, getRestClient,
    getDaoStakeSources, getStakingRewardParticipantByAddress, isDaoModuleSupported, getDaoJoinRecord, daoStakingRewardSource, daoDenomRewardSource,
    getTxEvents,
} from '@bze/bze-ui-kit';
import {bze} from '@bze/bzejs';
import {PageRequest} from '@bze/bzejs/cosmos/base/query/v1beta1/pagination';
import {createDaoScanClient, browserScanGetter} from './dao-scan';
import {createDaoPageScan} from './dao-page-scan';
import {createTreasuryScan, type TreasuryScan} from './treasury-activity';
import {createDaoProposalScan} from './dao-proposal-scan';
import {createCloseTimes} from './close-times';
import type {ProposalChain, ProposalDeps} from './proposal-loader';
import type {DaoChain, DaoDeps} from './dao-loader';
import {DaoModuleUnsupported, type DaoViewChain, type DaoViewDeps} from './dao-view-loader';
import type {StakeSource} from './dao-voters';
import type {NominationChain} from './admin/nomination';
import {createRelationScan, type RelationChain, type RelationDeps} from './propose/relations';
import type {SubDaoDeps} from './dao-subdaos';
import {createDaoSearch, type DaoSearchClient} from './dao-search';
import type {SubDaoLookup} from './sub-dao-created';

/** The chain side of the loaders: ui-kit's x/dao and x/rewards queries. */
export const liveDaoChain: DaoChain = {
    isSupported: isDaoModuleSupported,
    getDaos,
    getDaosByAdmin,
    getDao,
    stakingRewardParticipations: async (address) => (await getStakingRewardParticipantByAddress(address)).list,
    denomRewardParticipations: getDenomRewardParticipations,
};

/** The app's real collaborators, built once (the composition root of the home page). */
export const liveDaoDeps: DaoDeps = {
    scan: createDaoScanClient(browserScanGetter),
    chain: liveDaoChain,
};

const OPEN_PROPOSALS_LIMIT = 50;

/** The chain side of the DAO page. */
export const liveDaoViewChain: DaoViewChain = {
    async getDao(id) {
        try {
            return await getDao(id);
        } catch (e) {
            if (e instanceof DaoModuleNotSupportedError) throw new DaoModuleUnsupported();
            throw e;
        }
    },
    getParams: getDaoParams,
    getController: getDaoController,
    getDaoByAddress,
    getBalances: async (address) => (await getAddressBalances(address)).map((c) => ({denom: c.denom, amount: c.amount})),
    getOpenProposals: async (id) => (await getDaoProposals(id, ['VOTING'], {limit: OPEN_PROPOSALS_LIMIT})).items,
    async getStakeSources(electorate, daoAddress) {
        const client = await getRestClient();
        // What the DAO's own account stakes in its sources never votes, so it is read to be left out of the total.
        const [ownSr, ownDr] = await Promise.all([
            electorate.sr_ids.length > 0 ? getStakingRewardParticipantByAddress(daoAddress) : Promise.resolve({list: []}),
            electorate.dr_denom ? getDenomRewardParticipations(daoAddress) : Promise.resolve([]),
        ]);
        const sources: StakeSource[] = await Promise.all(electorate.sr_ids.map(async (rewardId): Promise<StakeSource> => {
            // The by-id read is made here (not through ui-kit's list helper) so a failure is thrown, not an empty list.
            const {staking_reward: reward} = await client.bze.rewards.stakingReward({rewardId});
            return {kind: 'sr', id: rewardId, stakingDenom: reward.staking_denom, lockDays: Number(reward.lock), staked: String(reward.staked_amount), own: String(ownSr.list.find((p) => p.reward_id === rewardId)?.amount ?? '0')};
        }));
        if (electorate.dr_denom) {
            const reward = await getDenomReward(electorate.dr_denom);
            if (!reward) throw new Error(`the Denom Reward of ${electorate.dr_denom} was not found`);
            sources.push({kind: 'dr', stakingDenom: reward.staking_denom, lockDays: Number(reward.lock), staked: String(reward.staked_amount), own: String(ownDr.find((p) => p.staking_denom === electorate.dr_denom)?.amount ?? '0')});
        }
        return sources;
    },
    getVotingPower: getDaoVotingPower,
};

/** The app's real collaborators for the DAO page. */
export const liveDaoViewDeps: DaoViewDeps = {
    chain: liveDaoViewChain,
    scan: createDaoPageScan(browserScanGetter),
};

/** The DAO page's Treasury tab: Scan's activity of the DAO's account. */
export const liveTreasuryScan: TreasuryScan = createTreasuryScan(browserScanGetter);

/** The chain side of the proposal pages. */
export const liveProposalChain: ProposalChain = {
    async getProposal(id) {
        try {
            return await getDaoProposal(id);
        } catch (e) {
            if (e instanceof DaoModuleNotSupportedError) throw new DaoModuleUnsupported();
            throw e;
        }
    },
    getDao,
    getParams: getDaoParams,
    getBallot: getDaoBallot,
    getBallots: getDaoBallots,
    getVotingPower: getDaoVotingPower,
    getDaoProposals,
    async getStakingDenom(electorate) {
        if (electorate.dr_denom) return electorate.dr_denom;
        const [rewardId] = electorate.sr_ids;
        if (!rewardId) return null;
        const client = await getRestClient();
        const {staking_reward: reward} = await client.bze.rewards.stakingReward({rewardId});
        return reward.staking_denom;
    },
    async getStakes(address) {
        const client = await getRestClient();
        // Read here (not through ui-kit's list helper, which can answer an empty list on a failure), so a failed
        // read fails the whole answer: the "does not count" lines are then all left out, never only some of them.
        const [sr, dr] = await Promise.all([
            client.bze.rewards.stakingRewardParticipant(bze.rewards.QueryStakingRewardParticipantRequest.fromPartial({address, pagination: PageRequest.fromPartial({limit: BigInt(500)})})),
            getDenomRewardParticipations(address),
        ]);
        return [
            ...sr.list.map((p) => ({source: daoStakingRewardSource(p.reward_id), amount: String(p.amount)})),
            ...dr.map((p) => ({source: daoDenomRewardSource(p.staking_denom), amount: String(p.amount)})),
        ];
    },
    getJoinHeight: getDaoJoinRecord,
};

/** At most this many key pages of a parent's DAOs are read to find what it created (50 each). */
const MAX_ADMIN_PAGES = 20;

/** Where the DAOs a proposal or an admin's run created are read back from: the node's copy of the transaction, else the parent's DAOs. */
export const liveSubDaoLookup: SubDaoLookup = {
    txEvents: getTxEvents,
    async daosByAdmin(admin) {
        const daos: Awaited<ReturnType<SubDaoLookup['daosByAdmin']>> = [];
        let key: string | undefined;
        for (let page = 0; page < MAX_ADMIN_PAGES; page++) {
            const {items, nextKey} = await getDaosByAdmin(admin, {limit: 50, ...(key ? {key} : {})});
            daos.push(...items);
            if (!nextKey) break;
            key = nextKey;
        }
        return daos;
    },
    getDao,
};

const liveProposalScan = createDaoProposalScan(browserScanGetter);

/** The app's real collaborators for the proposal pages. */
export const liveProposalDeps: ProposalDeps = {
    chain: liveProposalChain,
    scan: liveProposalScan,
    closeTimes: createCloseTimes(browserScanGetter, liveProposalScan),
    nominations: {getController: getDaoController, getDaoByAddress},
    subDaos: liveSubDaoLookup,
    async treasury(address) {
        // read here, not through ui-kit's getAddressBalances, which answers an empty list on a failure:
        // an unread treasury must stay unknown, never look empty. One page of 500 denoms, as ui-kit asks.
        const client = await getRestClient();
        const {balances, pagination} = await client.cosmos.bank.v1beta1.spendableBalances({address, pagination: PageRequest.fromPartial({limit: BigInt(500)})});
        const next = pagination?.next_key;
        if (next && next.length > 0) throw new Error('the treasury holds more tokens than one page');
        return balances.map((c) => ({denom: c.denom, amount: c.amount}));
    },
};

/** The chain side of the composer's relations: the DAOs this DAO administers, and the sources it could vote with. */
export const liveRelationChain: RelationChain = {
    getDao,
    async getDaosByAdmin(admin, pageKey) {
        const {items, nextKey} = await getDaosByAdmin(admin, {limit: 50, ...(pageKey ? {key: pageKey} : {})});
        return {items, nextKey};
    },
    getBalances: liveDaoViewChain.getBalances,
    async getStakeOptions(address) {
        const [sources, ownSr, ownDr] = await Promise.all([
            getDaoStakeSources(),
            getStakingRewardParticipantByAddress(address),
            getDenomRewardParticipations(address),
        ]);
        return sources.map((source) => ({
            ...source,
            own: String((source.kind === 'sr'
                ? ownSr.list.find((p) => p.reward_id === source.id)?.amount
                : ownDr.find((p) => p.staking_denom === source.id)?.amount) ?? '0'),
        }));
    },
};

/** The DAO page's SubDAOs list: the chain's DAOs by admin, and Scan's detail for their open counts. */
export const liveSubDaoDeps: SubDaoDeps = {
    chain: {getDaosByAdmin: (admin, pageKey) => liveRelationChain.getDaosByAdmin(admin, pageKey)},
    scan: liveDaoDeps.scan,
};

export const liveRelationDeps: RelationDeps = {
    chain: liveRelationChain,
    scan: createRelationScan(browserScanGetter),
};

/** The chain reads that tell whether a nomination is still valid (the nominated DAO's admin chain). */
export const liveNominationChain: NominationChain = {
    getController: getDaoController,
    getDaoByAddress,
};

/** The nominee fields' DAO name search (Scan) and address lookup (chain). */
export const liveDaoSearch: DaoSearchClient = createDaoSearch(liveDaoDeps.scan, {getDaoByAddress});
