import {beforeEach, describe, expect, it, vi} from 'vitest';

const {redelegationsMock} = vi.hoisted(() => ({redelegationsMock: vi.fn()}));
vi.mock('@bze/bze-ui-kit', async (importActual) => {
    const actual = await importActual<typeof import('@bze/bze-ui-kit')>();
    return {
        ...actual,
        getRestClient: async () => ({cosmos: {staking: {v1beta1: {redelegations: redelegationsMock}}}}),
    };
});

import {restRedelegationsReader} from './redelegation-lock';

beforeEach(() => {
    redelegationsMock.mockReset();
});

describe('restRedelegationsReader', () => {
    it("asks for the wallet's redelegations and maps the REST answer to entries", async () => {
        redelegationsMock.mockResolvedValue({
            redelegation_responses: [
                {
                    redelegation: {
                        delegator_address: 'bze1me',
                        validator_src_address: 'bzevaloper1carol',
                        validator_dst_address: 'bzevaloper1alice',
                        entries: [],
                    },
                    entries: [
                        {redelegation_entry: {creation_height: '100', completion_time: '2026-12-20T08:00:00Z', initial_balance: '1000000', shares_dst: '1000000.0'}, balance: '1000000'},
                        {redelegation_entry: {creation_height: '120', completion_time: '2026-12-22T09:30:00Z', initial_balance: '500000', shares_dst: '500000.0'}, balance: '500000'},
                    ],
                },
                {
                    redelegation: {delegator_address: 'bze1me', validator_src_address: 'bzevaloper1alice', validator_dst_address: 'bzevaloper1bob', entries: []},
                    entries: [{redelegation_entry: {creation_height: '130', completion_time: '2026-12-25T00:00:00Z'}, balance: '200000'}],
                },
            ],
            pagination: {next_key: null, total: '2'},
        });

        const entries = await restRedelegationsReader.delegatorRedelegations('bze1me', 'bzevaloper1alice');

        expect(redelegationsMock).toHaveBeenCalledTimes(1);
        const [params] = redelegationsMock.mock.calls[0];
        expect(params).toMatchObject({delegatorAddr: 'bze1me', dstValidatorAddr: 'bzevaloper1alice'});
        expect(params.pagination?.limit).toBe(BigInt(1000));
        expect(entries).toEqual([
            {dstValidator: 'bzevaloper1alice', completionTime: '2026-12-20T08:00:00Z'},
            {dstValidator: 'bzevaloper1alice', completionTime: '2026-12-22T09:30:00Z'},
            {dstValidator: 'bzevaloper1bob', completionTime: '2026-12-25T00:00:00Z'},
        ]);
    });

    it('returns no entries for an empty answer', async () => {
        redelegationsMock.mockResolvedValue({redelegation_responses: [], pagination: {next_key: null, total: '0'}});
        expect(await restRedelegationsReader.delegatorRedelegations('bze1me', 'bzevaloper1alice')).toEqual([]);
    });

    it('returns no entries when the answer has no list', async () => {
        redelegationsMock.mockResolvedValue({});
        expect(await restRedelegationsReader.delegatorRedelegations('bze1me', 'bzevaloper1alice')).toEqual([]);
        redelegationsMock.mockResolvedValue(undefined);
        expect(await restRedelegationsReader.delegatorRedelegations('bze1me', 'bzevaloper1alice')).toEqual([]);
    });
});
