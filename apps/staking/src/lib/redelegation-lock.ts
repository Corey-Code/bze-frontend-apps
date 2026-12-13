import {getRestClient} from '@bze/bze-ui-kit';
import {PageRequest} from '@bze/bzejs/cosmos/base/query/v1beta1/pagination';

/** One pending entry of a wallet's redelegation: where the stake went and when that move matures. */
export interface RedelegationEntryInfo {
    dstValidator: string;
    /** RFC 3339, as the chain's REST returns it (or a Date). */
    completionTime: string | Date;
}

/** Reads a wallet's redelegations. */
export interface RedelegationsReader {
    delegatorRedelegations(delegator: string, dstValidator: string): Promise<RedelegationEntryInfo[]>;
}

interface RestRedelegationResponse {
    redelegation?: {validator_dst_address?: string};
    entries?: {redelegation_entry?: {completion_time?: string | Date}}[];
}

/**
 * The chain's REST API (`/cosmos/staking/v1beta1/delegators/{addr}/redelegations`). The node ignores
 * `dst_validator_addr` when no source is given and returns every redelegation of the wallet, so
 * callers filter on the destination themselves ({@link redelegationLockedUntil}).
 */
export const restRedelegationsReader: RedelegationsReader = {
    async delegatorRedelegations(delegator, dstValidator) {
        const client = await getRestClient();
        const resp = await client.cosmos.staking.v1beta1.redelegations({
            delegatorAddr: delegator,
            srcValidatorAddr: '',
            dstValidatorAddr: dstValidator,
            pagination: PageRequest.fromPartial({limit: BigInt(1000)}),
        });
        const responses = (resp?.redelegation_responses ?? []) as unknown as RestRedelegationResponse[];

        return responses.flatMap(r => (r.entries ?? []).map(e => ({
            dstValidator: r.redelegation?.validator_dst_address ?? '',
            completionTime: e.redelegation_entry?.completion_time ?? '',
        })));
    },
};

/**
 * Stake moved into a validator can't be moved on until that move completes (the chain refuses it as a
 * transitive redelegation). Returns when the last pending move into `sourceValidator` completes, or
 * null when there is none.
 */
export function redelegationLockedUntil(entries: RedelegationEntryInfo[], sourceValidator: string, now: Date): Date | null {
    let latest: Date | null = null;
    for (const entry of entries) {
        if (entry.dstValidator !== sourceValidator) continue;
        const completion = new Date(entry.completionTime);
        if (Number.isNaN(completion.getTime()) || completion <= now) continue;
        if (!latest || completion > latest) latest = completion;
    }

    return latest;
}
