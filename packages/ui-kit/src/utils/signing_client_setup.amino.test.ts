import { describe, expect, it } from 'vitest'
import { GenericAuthorization } from '@bze/bzejs/cosmos/authz/v1beta1/authz'
import { encodeMsgValue, registerBzeEncoders } from './signing_client_setup'
import { buildDaoVoteMsg, buildSubmitProposalMsg } from './dao/msgs'

// The amino JSON a wallet signs must be exactly what the chain rebuilds from the tx, or an amino
// signature (Keplr's default, every Ledger account) fails with code 4. These expectations are the
// chain's own amino JSON for each message (its aminojson encoder), read through the converters the
// signing client registers. They cover the message types that still sign direct only (IBC transfer,
// x/dao, x/guardian) so amino can be switched back on for them after a Ledger test on testnet.

type Converter = { typeUrl: string; aminoType: string; toAmino: (value: unknown) => unknown; fromAmino: (json: unknown) => unknown }
type Encoder = { typeUrl: string; encode: (value: unknown) => Uint8Array }

const registered = () => {
    const converters: Converter[] = []
    const encoders: Encoder[] = []
    registerBzeEncoders({
        addConverters: (list: Converter[]) => converters.push(...list),
        addEncoders: (list: Encoder[]) => encoders.push(...list),
    })
    return {
        converter: (typeUrl: string) => converters.find((c) => c.typeUrl === typeUrl)!,
        encoder: (typeUrl: string) => encoders.find((e) => e.typeUrl === typeUrl)!,
    }
}

/** The amino message the wallet signs, with the undefined properties a JSON sign doc drops. */
const aminoMsg = (typeUrl: string, value: unknown) => {
    const c = registered().converter(typeUrl)
    return JSON.parse(JSON.stringify({ type: c.aminoType, value: c.toAmino(value) }))
}

const BZE = 'bze1v9skzctpv9skzctpv9skzctpv9skzctprx5np2'
const OSMO = 'osmo1qyqszqgpqyqszqgpqyqszqgpqyqszqgp7d4u9w'

const SEND = '/cosmos.bank.v1beta1.MsgSend'
const packedSend = () => ({ typeUrl: SEND, value: encodeMsgValue(SEND, { fromAddress: BZE, toAddress: BZE, amount: [{ denom: 'ubze', amount: '40' }] }) })

describe('amino JSON the wallet signs, as the chain rebuilds it', () => {
    it('IBC MsgTransfer with only a timeout timestamp still writes an empty timeout_height', () => {
        const value = {
            sourcePort: 'transfer', sourceChannel: 'channel-0', token: { denom: 'ubze', amount: '1000000' },
            sender: BZE, receiver: OSMO, timeoutTimestamp: BigInt('1800014400000000000'), memo: '',
        }
        expect(aminoMsg('/ibc.applications.transfer.v1.MsgTransfer', value)).toEqual({
            type: 'cosmos-sdk/MsgTransfer',
            value: {
                source_port: 'transfer', source_channel: 'channel-0', token: { denom: 'ubze', amount: '1000000' },
                sender: BZE, receiver: OSMO, timeout_height: {}, timeout_timestamp: '1800014400000000000',
            },
        })
    })

    it('x/dao MsgVote, as the DAO app builds it', () => {
        const msg = buildDaoVoteMsg({ voter: BZE, proposalId: '7', option: 'ABSTAIN' })
        expect(aminoMsg(msg.typeUrl, msg.value)).toEqual({
            type: 'bze/x/dao/MsgVote',
            value: { voter: BZE, proposal_id: '7', option: 3 },
        })
    })

    it('x/dao MsgSubmitProposal writes each packed message through its own converter', () => {
        const send = { typeUrl: '/cosmos.bank.v1beta1.MsgSend', value: { fromAddress: BZE, toAddress: BZE, amount: [{ denom: 'ubze', amount: '40' }] } }
        const msg = buildSubmitProposalMsg({ proposer: BZE, daoId: '1', title: 't', msgs: [send] })
        expect(aminoMsg(msg.typeUrl, msg.value)).toEqual({
            type: 'bze/x/dao/MsgSubmitProposal',
            value: {
                proposer: BZE, dao_id: '1', title: 't',
                msgs: [{ type: 'cosmos-sdk/MsgSend', value: { from_address: BZE, to_address: BZE, amount: [{ denom: 'ubze', amount: '40' }] } }],
            },
        })
    })

    it('x/guardian MsgTightenRateLimit keeps a 0 % quota as "0"', () => {
        const value = { signer: BZE, denom: 'ubze', channelId: 'channel-0', maxPercentSend: '0', maxPercentRecv: '0' }
        expect(aminoMsg('/bze.guardian.v1.MsgTightenRateLimit', value)).toEqual({
            type: 'bze/x/guardian/MsgTightenRateLimit',
            value: { signer: BZE, denom: 'ubze', channel_id: 'channel-0', max_percent_send: '0', max_percent_recv: '0' },
        })
    })

    it('MsgWithdrawValidatorCommission uses the chain\'s short amino name', () => {
        expect(registered().converter('/cosmos.distribution.v1beta1.MsgWithdrawValidatorCommission').aminoType).toBe('cosmos-sdk/MsgWithdrawValCommission')
    })

    it.each([
        ['/ibc.applications.transfer.v1.MsgTransfer', { sourcePort: 'transfer', sourceChannel: 'channel-0', token: { denom: 'ubze', amount: '1' }, sender: BZE, receiver: OSMO, timeoutHeight: { revisionNumber: BigInt(1), revisionHeight: BigInt(5) }, timeoutTimestamp: BigInt(0), memo: 'm' }],
        ['/bze.guardian.v1.MsgTightenRateLimit', { signer: BZE, denom: 'ubze', channelId: 'channel-0', maxPercentSend: '5', maxPercentRecv: '0' }],
        ['/bze.tokenfactory.MsgSetDenomConfig', { creator: BZE, denom: 'ubze', communityPool: '', transferFee: '0.01', gasSurcharge: '0' }],
        // nested messages and interface values, packed as plain {typeUrl, value}
        ['/bze.dao.MsgAdminExecute', { admin: BZE, daoId: BigInt(3), msgs: [packedSend()] }],
        ['/bze.dao.MsgSubmitProposal', { proposer: BZE, daoId: BigInt(1), title: 't', summary: 's', msgs: [packedSend(), packedSend()], expedited: true }],
        // the guardian's undo proposal
        ['/cosmos.gov.v1.MsgSubmitProposal', { messages: [packedSend(), packedSend()], initialDeposit: [{ denom: 'ubze', amount: '1000' }], proposer: BZE, metadata: '', title: 't', summary: 's', expedited: false }],
        ['/cosmos.authz.v1beta1.MsgExec', { grantee: BZE, msgs: [packedSend()] }],
        ['/cosmos.authz.v1beta1.MsgGrant', { granter: BZE, grantee: OSMO, grant: { authorization: { typeUrl: GenericAuthorization.typeUrl, value: GenericAuthorization.encode({ msg: '/cosmos.bank.v1beta1.MsgSend' }).finish() } } }],
    ])('%s reads back from its amino JSON to the same bytes', (typeUrl, value) => {
        const { converter, encoder } = registered()
        const c = converter(typeUrl)
        expect(encoder(typeUrl).encode(c.fromAmino(c.toAmino(value)))).toEqual(encoder(typeUrl).encode(value))
    })
})
