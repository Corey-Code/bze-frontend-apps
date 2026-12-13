import {describe, expect, it} from 'vitest'
import {toBech32} from '@interchainjs/encoding'
import {MsgCreateDao} from '@bze/bzejs/bze/dao/tx'
import {DaoType as DaoTypeProto} from '@bze/bzejs/bze/dao/store'
import type {DaoParams} from '../../types/dao'
import {RECORDED_PARAMS} from '../../query/dao.fixtures'
import {
    adminOf,
    buildCreateDaoFromDraft,
    CREATE_DAO_STEPS,
    DAO_RULE_PRESETS,
    daoCreationFeeText,
    daoFeeDestinationTail,
    firstInvalidStep,
    freeProposalsWarning,
    initialDraft,
    liveElectorateError,
    memberRows,
    memberCsvWarning,
    MEMBER_CSV_EXAMPLE,
    readMemberCsv,
    presetRules,
    restoreDraft,
    withPresetDeposit,
    describeProposalMoney,
    rulesFromConfig,
    rulesToConfig,
    validateCreateDaoStep,
    validMembers,
    initialSubDaoDraft,
    rulesPresetName,
    subDaoArgsFromDraft,
    validateSubDaoStep,
    withoutVotersDeposit,
    alignHiddenRules,
    daoRulesPresets,
    isRulesEdited,
    matchingRulesPreset,
    rulesEdits,
    rulesFieldErrorCount,
    rulesFieldErrors,
    rulesPresetLabel,
    rulesSentence,
    visibleRulesFields,
    withFilledRules,
    daoSupplyOf,
    type CreateDaoContext,
    type CreateDaoDraft,
} from './create'
import {validateDaoConfig} from './validate'
import type {DaoStakeSource} from './create-sources'

const addr = (n: number) => toBech32('bze', new Uint8Array(20).fill(n))
const CREATOR = addr(1)
const PARAMS: DaoParams = RECORDED_PARAMS.params
const SOURCES: DaoStakeSource[] = [
    {kind: 'sr', id: '1', stakingDenom: 'factory/bze1x/honey', lock: 14, staked: '5000000'},
    {kind: 'sr', id: '2', stakingDenom: 'factory/bze1x/honey', lock: 2, staked: '1'},
    {kind: 'sr', id: '3', stakingDenom: 'ubze', lock: 21, staked: '9'},
    {kind: 'sr', id: '4', stakingDenom: 'factory/bze1x/honey', lock: 30, staked: '0'},
    {kind: 'dr', id: 'factory/bze1x/honey', stakingDenom: 'factory/bze1x/honey', lock: 7, staked: '1000'},
]
// every factory token here has 20,000,000 in supply: its Token community deposit is 1,000
const SUPPLY = (d: string): string | undefined => (d.startsWith('factory/bze1x/') ? '20000000' : undefined)
const ctx = (over: Partial<CreateDaoContext> = {}): CreateDaoContext => ({
    creator: CREATOR,
    params: PARAMS,
    sources: SOURCES,
    nativeDenom: 'ubze',
    decimalsOf: (d) => (d === 'ubze' || d.startsWith('factory/') ? 6 : 0),
    tickerOf: (d) => (d === 'ubze' ? 'BZE' : d.split('/').pop()!.toUpperCase()),
    supplyOf: SUPPLY,
    ...over,
})
const draft = (over: Partial<CreateDaoDraft> = {}): CreateDaoDraft => ({...initialDraft({creator: CREATOR}), name: 'Hive Council', ...over})
const stakeDraft = (over: Partial<CreateDaoDraft> = {}) => draft({type: 'DAO_TYPE_STAKE', electorate: {sr_ids: ['1'], dr_denom: ''}, membersText: '', ...over})

describe('rule presets', () => {
    it.each(DAO_RULE_PRESETS.map(p => p.id))('%s passes the chain rules against the recorded params', (id) => {
        const r = rulesToConfig(presetRules(id, 'factory/bze1x/honey', SUPPLY), ctx())
        expect('config' in r).toBe(true)
        if ('config' in r) expect(validateDaoConfig(r.config, PARAMS)).toBeUndefined()
    })

    it('has the numbers of canvas board H6', () => {
        const council = presetRules('small-council')
        expect(council).toMatchObject({votingDays: '3', quorumPct: '50', thresholdPct: '50', allowExpedite: true})
        expect(presetRules('simple-majority')).toMatchObject({votingDays: '7', quorumPct: '40', thresholdPct: '50', allowExpedite: false})
        const token = rulesToConfig(presetRules('token-community', 'factory/bze1x/honey', SUPPLY), ctx())
        expect(token).toMatchObject({config: {
            min_quorum: '0.334', voting_period: '604800s', expedited_period: '86400s', expedite_threshold: '0.667', allow_expedite: true,
            proposal_deposit: {denom: 'factory/bze1x/honey', amount: '1000000000'}, deposit_refund_policy: 'ONLY_PASSED',
        }})
    })

    it('keeps valid expedite values even when expedite is off', () => {
        const r = rulesToConfig(presetRules('simple-majority'), ctx())
        expect('config' in r && r.config.expedite_quorum >= r.config.min_quorum).toBe(true)
    })

    it('a token deposit needs a token: without one the preset has no deposit', () => {
        expect(presetRules('token-community').depositAmount).toBe('')
    })
})

describe('the Token community deposit follows the supply', () => {
    const honey = 'factory/bze1x/honey'

    const depositFor = (supply: string | undefined) => presetRules('token-community', honey, () => supply).depositAmount

    it('is about 0.005 % of the total supply, rounded to a round number', () => {
        expect(depositFor('20000000')).toBe('1000')
        expect(depositFor('64000000')).toBe('3000')
        expect(depositFor('1000000000')).toBe('50000')
        expect(depositFor('300000')).toBe('20')
        expect(depositFor('123456789012.5')).toBe('6000000')
        // a tiny supply still asks a whole token
        expect(depositFor('1000')).toBe('1')
    })

    it('is empty while the supply is unknown or empty', () => {
        expect(depositFor(undefined)).toBe('')
        expect(depositFor('0')).toBe('')
        expect(depositFor('soon')).toBe('')
    })

    it('the preset reads the deposit token\'s supply; unknown, it asks no deposit yet', () => {
        expect(presetRules('token-community', honey, () => '20000000')).toMatchObject({depositAmount: '1000', depositDenom: honey})
        expect(presetRules('token-community', honey, () => '200000000')).toMatchObject({depositAmount: '10000', depositDenom: honey})
        expect(presetRules('token-community', honey)).toMatchObject({depositAmount: '', depositDenom: ''})
        expect(presetRules('token-community', honey, () => undefined)).toMatchObject({depositAmount: '', depositDenom: ''})
    })

    it('the preset summary names no fixed deposit', () => {
        const summary = DAO_RULE_PRESETS.find(p => p.id === 'token-community')!.summary
        expect(summary).not.toContain('1,000')
        expect(summary).toContain('deposit')
    })

    it('reads an asset\'s supply in display units', () => {
        const assets: Record<string, {supply: bigint; decimals: number}> = {
            [honey]: {supply: BigInt('20000000000000'), decimals: 6},
            'factory/bze1x/none': {supply: BigInt(0), decimals: 6},
        }
        const supplyOf = daoSupplyOf((d) => assets[d])
        expect(supplyOf(honey)).toBe('20000000')
        expect(supplyOf('factory/bze1x/none')).toBeUndefined()
        expect(supplyOf('factory/bze1x/unknown')).toBeUndefined()
    })

    it('compares the presets against the same supply: another supply makes the rules edited', () => {
        const big = (d: string) => (d === honey ? '64000000' : undefined)
        const rules = presetRules('token-community', honey, big)
        expect(rules.depositAmount).toBe('3000')
        expect(matchingRulesPreset(rules, {nativeDenom: 'ubze', depositDenom: honey, supplyOf: big})).toBe('token-community')
        expect(rulesPresetLabel('token-community', rules, {nativeDenom: 'ubze', depositDenom: honey, supplyOf: big})).toBe('Token community')
        expect(isRulesEdited('token-community', rules, {nativeDenom: 'ubze', depositDenom: honey, supplyOf: SUPPLY})).toBe(true)
        expect(matchingRulesPreset(rules, {nativeDenom: 'ubze', depositDenom: honey, supplyOf: SUPPLY})).toBeUndefined()
    })

    it('a member list is never matched to Token community', () => {
        const noDeposit = presetRules('token-community')
        expect(matchingRulesPreset(noDeposit, {nativeDenom: 'ubze'})).toBe('token-community')
        expect(matchingRulesPreset(noDeposit, {nativeDenom: 'ubze', stake: false})).toBeUndefined()
        expect(rulesPresetLabel('custom', noDeposit, {nativeDenom: 'ubze', stake: false})).toBe('Custom rules')
    })

    it('a draft opened before the supply was known gets its deposit once it is', () => {
        const d = initialDraft({creator: CREATOR, preset: {type: 'DAO_TYPE_STAKE'}, locked: {type: true, stakingDenom: honey}})
        expect(d.rules).toMatchObject({depositAmount: '', depositDenom: ''})
        expect(d.presetDepositDenom).toBeNull()
        const filled = withPresetDeposit(d, honey, SUPPLY)
        expect(filled.rules).toMatchObject({depositAmount: '1000', depositDenom: honey})
        expect(filled.presetDepositDenom).toBe(honey)
    })

    it('a preset card picked with the supply known fills and remembers its deposit', () => {
        const d = initialDraft({creator: CREATOR, preset: {type: 'DAO_TYPE_STAKE'}})
        const picked = withFilledRules(d, 'token-community', presetRules('token-community', honey, SUPPLY), honey, SUPPLY)
        expect(picked.rules.depositAmount).toBe('1000')
        expect(picked.presetDepositDenom).toBe(honey)
    })
})

describe('rulesToConfig', () => {
    const base = presetRules('simple-majority')
    const run = (over: object) => rulesToConfig({...base, ...over}, ctx())

    it('converts amounts with the token exponent, exactly', () => {
        expect(run({costAmount: '1.5', costDenom: ''})).toMatchObject({config: {proposal_cost: {denom: 'ubze', amount: '1500000'}}})
        expect(run({depositAmount: '0.000001'})).toMatchObject({config: {proposal_deposit: {amount: '1'}}})
    })

    it('treats an empty or zero amount as unset', () => {
        expect(run({costAmount: '0'})).toMatchObject({config: {proposal_cost: null}})
        expect(run({depositAmount: ''})).toMatchObject({config: {proposal_deposit: null}})
    })

    it('rejects more decimals than the token has', () => {
        expect(run({costAmount: '0.0000001'})).toEqual({error: 'The proposal cost can have at most 6 decimals.'})
    })

    it('reads an amount in the exponent of its own coin', () => {
        const coins = (d: string) => (d === 'ubze' ? 6 : d === 'factory/bze1x/whole' ? 0 : null)
        const with_ = (over: object) => rulesToConfig({...base, ...over}, {...ctx(), decimalsOf: coins})
        expect(with_({costAmount: '1.5', costDenom: 'ubze'})).toMatchObject({config: {proposal_cost: {denom: 'ubze', amount: '1500000'}}})
        expect(with_({costAmount: '1.5', costDenom: 'factory/bze1x/whole'})).toEqual({error: 'The proposal cost can have at most 0 decimals.'})
        expect(with_({costAmount: '2', costDenom: 'factory/bze1x/whole'})).toMatchObject({config: {proposal_cost: {amount: '2'}}})
    })

    it('refuses an amount in a coin whose details have not loaded, instead of sending base units', () => {
        const unknown = {...ctx(), decimalsOf: (d: string) => (d === 'ubze' ? 6 : null)}
        expect(rulesToConfig({...base, depositAmount: '1.5', depositDenom: 'factory/bze1x/later'}, unknown)).toEqual({error: "This coin's details haven't loaded yet."})
        // no amount: the coin does not matter
        expect(rulesToConfig({...base, depositAmount: '', depositDenom: 'factory/bze1x/later'}, unknown)).toHaveProperty('config')
        expect(rulesFieldErrors({...base, costAmount: '1', costDenom: 'factory/bze1x/later'}, unknown)).toEqual({cost: "This coin's details haven't loaded yet."})
    })

    it('reports the chain boundaries of the percentages and periods', () => {
        expect(run({quorumPct: '0'})).toHaveProperty('error', expect.stringContaining('quorum'))
        expect(run({thresholdPct: '100'})).toHaveProperty('error', expect.stringContaining('threshold'))
        expect(run({quorumPct: 'abc'})).toEqual({error: 'The quorum must be a percentage.'})
        expect(run({votingDays: '91'})).toHaveProperty('error', expect.stringContaining('voting period'))
        expect(run({votingDays: '0.04'})).toHaveProperty('error') // below one hour
        expect(run({allowExpedite: true, votingDays: '1', expeditedDays: '2'})).toHaveProperty('error', expect.stringContaining('expedited'))
        expect(run({allowExpedite: true, expediteQuorumPct: '10'})).toHaveProperty('error', expect.stringContaining('expedite quorum'))
    })

    it('with expedite off, its hidden settings follow the visible ones instead of failing', () => {
        // the same values as above, hidden: the chain still checks them, so they are lifted to the visible ones
        expect(run({votingDays: '1', expeditedDays: '2'})).toMatchObject({config: {voting_period: '86400s', expedited_period: '86400s'}})
        expect(run({quorumPct: '60', expediteQuorumPct: '10'})).toMatchObject({config: {min_quorum: '0.6', expedite_quorum: '0.6'}})
        expect(run({thresholdPct: '70', expediteThresholdPct: 'abc'})).toMatchObject({config: {threshold: '0.7', expedite_threshold: '0.7'}})
        expect(run({expeditedDays: ''})).toMatchObject({config: {expedited_period: '604800s'}})
        // valid hidden values are kept as they are
        expect(run({expediteQuorumPct: '80'})).toMatchObject({config: {expedite_quorum: '0.8'}})
    })

    it('round-trips a config through the form', () => {
        const r = rulesToConfig(presetRules('token-community', 'factory/bze1x/honey', SUPPLY), ctx())
        if (!('config' in r)) throw new Error('invalid')
        const back = rulesToConfig(rulesFromConfig(r.config, ctx().decimalsOf), ctx())
        expect(back).toEqual(r)
    })
})

describe('free proposals warning', () => {
    const config = (over: object) => {
        const r = rulesToConfig({...presetRules('simple-majority'), ...over}, ctx())
        if (!('config' in r)) throw new Error('invalid')
        return r.config
    }
    it('shows when neither cost nor deposit is set, or only a deposit that is always refunded', () => {
        expect(freeProposalsWarning(config({}), '10')).toContain('all 10 open-proposal slots')
        expect(freeProposalsWarning(config({depositAmount: '5', refundPolicy: 'ALWAYS'}))).not.toBeNull()
    })
    it('is gone with a cost or a deposit that can be kept', () => {
        expect(freeProposalsWarning(config({costAmount: '1'}))).toBeNull()
        expect(freeProposalsWarning(config({depositAmount: '5', refundPolicy: 'ONLY_PASSED'}))).toBeNull()
        expect(freeProposalsWarning(config({depositAmount: '5', refundPolicy: 'NEVER'}))).toBeNull()
    })
})

describe('members', () => {
    const [a, b] = [addr(2), addr(3)]
    it('marks a bad address and a duplicate (any case) on its own line', () => {
        const rows = memberRows(`${a}\nbze1abc, ${b.toUpperCase()}; ${a.toUpperCase()}`)
        expect(rows.map(r => r.error)).toEqual([undefined, 'Not a BZE address', undefined, 'Already in the list (line 1)'])
        expect(validMembers(`${a}\n${a}\n${b}`)).toEqual([a, b])
    })

    it('numbers the entries by their real line, several addresses on one line sharing it', () => {
        const rows = memberRows(`${a}, ${b}\n\nnope ${a}`)
        expect(rows.map(r => r.line)).toEqual([1, 1, 3, 3])
        expect(rows.map(r => r.error)).toEqual([undefined, undefined, 'Not a BZE address', 'Already in the list (line 1)'])
        expect(validateCreateDaoStep('voters', draft({membersText: `${a} ${b}\nnope`}), ctx())).toBe('Line 2: Not a BZE address.')
    })

    it('step validation: none, the cap and the first bad line', () => {
        expect(validateCreateDaoStep('voters', draft({membersText: ''}), ctx())).toBe('Add at least one member.')
        expect(validateCreateDaoStep('voters', draft({membersText: `${a}\nnope`}), ctx())).toBe('Line 2: Not a BZE address.')
        // 129 distinct addresses (vary the first byte)
        const distinct = Array.from({length: 129}, (_, i) => toBech32('bze', Uint8Array.from([i, 7, ...new Array(18).fill(1)]))).join('\n')
        expect(validateCreateDaoStep('voters', draft({membersText: distinct}), ctx())).toContain('at most 128')
        expect(validateCreateDaoStep('voters', draft({membersText: distinct.split('\n').slice(0, 128).join('\n')}), ctx())).toBeUndefined()
    })
})

describe('step validation', () => {
    it('name and description at their byte boundaries', () => {
        expect(validateCreateDaoStep('name', draft({name: ''}), ctx())).toBe('Enter a name.')
        expect(validateCreateDaoStep('name', draft({name: 'a'.repeat(64)}), ctx())).toBeUndefined()
        expect(validateCreateDaoStep('name', draft({name: 'a'.repeat(65)}), ctx())).toContain('at most 64 bytes')
        expect(validateCreateDaoStep('name', draft({name: 'é'.repeat(33)}), ctx())).toContain('(it has 66)')
        expect(validateCreateDaoStep('name', draft({description: 'a'.repeat(2000)}), ctx())).toBeUndefined()
        expect(validateCreateDaoStep('name', draft({description: 'a'.repeat(2001)}), ctx())).toContain('2,000 bytes')
    })

    it('stake voters: count, mixed denoms, lock below the param', () => {
        const v = (sr_ids: string[], dr_denom = '') => validateCreateDaoStep('voters', stakeDraft({electorate: {sr_ids, dr_denom}}), ctx())
        expect(v(['1'], 'factory/bze1x/honey')).toBeUndefined()
        expect(v(['1', '3'])).toContain('same token')
        expect(v(['2'])).toContain('2-day lock')
        expect(v(['1', '1'])).toContain('listed twice')
        expect(v(['1', '4', '5', '6', '7', '8'])).toContain('at most 5')
    })

    it('another admin must be a valid address', () => {
        expect(validateCreateDaoStep('admin', draft({adminChoice: 'other', adminAddress: 'bze1abc'}), ctx())).toBe('Enter a valid BZE address.')
        expect(validateCreateDaoStep('admin', draft({adminChoice: 'other', adminAddress: addr(5)}), ctx())).toBeUndefined()
    })

    it('another admin may not be the creator: "Me, for now" says that', () => {
        expect(validateCreateDaoStep('admin', draft({adminChoice: 'other', adminAddress: CREATOR}), ctx())).toBe("That's you: pick Me instead.")
        // bech32 is case-insensitive, and spaces around it are dropped
        expect(validateCreateDaoStep('admin', draft({adminChoice: 'other', adminAddress: ` ${CREATOR.toUpperCase()} `}), ctx())).toBe("That's you: pick Me instead.")
        expect(validateCreateDaoStep('admin', draft({adminChoice: 'me'}), ctx())).toBeUndefined()
    })

    it('review reports the first problem and firstInvalidStep finds its step', () => {
        const bad = draft({name: ''})
        expect(validateCreateDaoStep('review', bad, ctx())).toBe('Enter a name.')
        expect(firstInvalidStep(bad, ctx())).toBe('name')
        expect(firstInvalidStep(draft(), ctx())).toBeUndefined()
        expect(CREATE_DAO_STEPS).toHaveLength(6)
    })
})

describe('live-electorate rule', () => {
    it('a self-owned stake DAO needs a source with stake', () => {
        const none = stakeDraft({electorate: {sr_ids: [], dr_denom: ''}})
        expect(liveElectorateError(none, ctx())).toContain('something staked')
        expect(liveElectorateError(stakeDraft({electorate: {sr_ids: ['4'], dr_denom: ''}}), ctx())).toContain('something staked') // sr 4 holds 0
        expect(liveElectorateError(stakeDraft(), ctx())).toBeUndefined()
        expect(validateCreateDaoStep('admin', none, ctx())).toBeDefined()
    })

    it('an external admin may start with no sources or no stake', () => {
        for (const adminChoice of ['me', 'other'] as const) {
            const d = stakeDraft({electorate: {sr_ids: [], dr_denom: ''}, adminChoice, adminAddress: addr(6)})
            expect(validateCreateDaoStep('admin', d, ctx())).toBeUndefined()
        }
    })

    it('a self-owned member list needs a member', () => {
        expect(liveElectorateError(draft({membersText: ''}), ctx())).toContain('at least one member')
        expect(liveElectorateError(draft({membersText: addr(2)}), ctx())).toBeUndefined()
    })
})

describe('the message', () => {
    const decode = (d: CreateDaoDraft, c = ctx()) => {
        const built = buildCreateDaoFromDraft(d, c)
        if ('error' in built) throw new Error(built.error)
        return built.msg.value as MsgCreateDao
    }

    it('builds a static-list DAO for each of the three admin choices', () => {
        const members = `${CREATOR}\n${addr(2).toUpperCase()}`
        const voters = decode(draft({membersText: members}))
        expect(voters).toMatchObject({creator: CREATOR, admin: '', type: DaoTypeProto.DAO_TYPE_STATIC_LIST, name: 'Hive Council', members: [CREATOR, addr(2)]})
        expect(voters.electorate).toBeUndefined()
        expect(decode(draft({membersText: members, adminChoice: 'me'})).admin).toBe(CREATOR)
        expect(decode(draft({membersText: members, adminChoice: 'other', adminAddress: ` ${addr(7)} `})).admin).toBe(addr(7))
        expect(adminOf(draft({adminChoice: 'me'}), CREATOR)).toBe(CREATOR)
    })

    it('builds a stake DAO with the electorate and no members', () => {
        const msg = decode(stakeDraft({electorate: {sr_ids: ['1'], dr_denom: 'factory/bze1x/honey'}}))
        expect(msg.type).toBe(DaoTypeProto.DAO_TYPE_STAKE)
        expect(msg.members).toEqual([])
        expect(msg.electorate).toEqual({srIds: ['1'], drDenom: 'factory/bze1x/honey'})
        expect(msg.config?.minQuorum).toBe('0.4')
    })

    it('refuses an invalid draft instead of building it', () => {
        expect(buildCreateDaoFromDraft(stakeDraft({electorate: {sr_ids: [], dr_denom: ''}}), ctx())).toHaveProperty('error')
    })

    it('sends the name without spaces at the start and end, and refuses a name of only spaces', () => {
        expect(decode(stakeDraft({name: '  Hive Council  '})).name).toBe('Hive Council')
        expect(validateCreateDaoStep('name', stakeDraft({name: '   '}), ctx())).toBe('Enter a name.')
        expect(buildCreateDaoFromDraft(stakeDraft({name: '   '}), ctx())).toEqual({error: 'Enter a name.'})
    })
})

describe('preset and locked', () => {
    const preset = {type: 'DAO_TYPE_STAKE' as const, name: 'HONEY Holders', electorate: {sr_ids: ['1'], dr_denom: 'factory/bze1x/honey'}, stakingDenom: 'factory/bze1x/honey'}

    it('a stake preset fills the draft and defaults to the Token community rules with the deposit token', () => {
        const d = initialDraft({creator: CREATOR, preset, ctx: ctx()})
        expect(d).toMatchObject({type: 'DAO_TYPE_STAKE', name: 'HONEY Holders', adminChoice: 'voters', presetId: 'token-community'})
        expect(d.electorate).toEqual(preset.electorate)
        expect(d.rules.depositDenom).toBe('factory/bze1x/honey')
    })

    it('a preset admin of the creator is "me", another address is "other"', () => {
        expect(initialDraft({creator: CREATOR, preset: {admin: CREATOR}}).adminChoice).toBe('me')
        expect(initialDraft({creator: CREATOR, preset: {admin: addr(4)}})).toMatchObject({adminChoice: 'other', adminAddress: addr(4)})
    })

    it('a preset config opens as the preset it matches, or with no preset picked', () => {
        const r = rulesToConfig(presetRules('small-council'), ctx())
        if (!('config' in r)) throw new Error('invalid')
        const d = initialDraft({creator: CREATOR, preset: {config: r.config}, ctx: ctx()})
        expect(d.presetId).toBe('small-council')
        expect(d.rules.votingDays).toBe('3')
        const own = rulesToConfig({...presetRules('small-council'), votingDays: '5'}, ctx())
        if (!('config' in own)) throw new Error('invalid')
        const mine = initialDraft({creator: CREATOR, preset: {config: own.config}, ctx: ctx()})
        expect(mine.presetId).toBe('custom')
        expect(mine.rules.votingDays).toBe('5')
    })

    it('the creator is pre-added to a member list and can be removed', () => {
        expect(initialDraft({creator: CREATOR}).membersText).toBe(CREATOR)
    })

    it('every preset field and a lock beat a restored draft; fields the preset leaves out are kept', () => {
        const base = initialDraft({creator: CREATOR, preset})
        const saved = {...base, type: 'DAO_TYPE_STATIC_LIST' as const, name: 'Mine', electorate: {sr_ids: ['9'], dr_denom: ''}}
        expect(restoreDraft(saved, base, {type: true, stakingDenom: 'factory/bze1x/honey'}, preset)).toMatchObject({type: 'DAO_TYPE_STAKE', name: 'HONEY Holders', electorate: preset.electorate})
        const noName = {...preset, name: undefined}
        const lockOnly = restoreDraft({...saved, name: 'Mine', adminChoice: 'me'}, initialDraft({creator: CREATOR, preset: noName}), {type: true}, noName)
        expect(lockOnly).toMatchObject({type: 'DAO_TYPE_STAKE', name: 'Mine', adminChoice: 'me'})
        const named = restoreDraft({...saved, adminChoice: 'me'}, initialDraft({creator: CREATOR, preset: {...preset, admin: addr(4)}}), undefined, {...preset, admin: addr(4)})
        expect(named).toMatchObject({adminChoice: 'other', adminAddress: addr(4)})
        expect(restoreDraft(saved, base)).toMatchObject({type: 'DAO_TYPE_STATIC_LIST'})
        expect(restoreDraft(undefined, base)).toBe(base)
    })

    it('a saved draft with no admin choice keeps the base default for it', () => {
        const base = initialDraft({creator: CREATOR})
        const saved: Partial<typeof base> = {...base, name: 'Mine'}
        delete saved.adminChoice
        expect(restoreDraft(saved as typeof base, base)).toMatchObject({name: 'Mine', adminChoice: base.adminChoice})
    })
})

describe('the Token community deposit', () => {
    const honey = 'factory/bze1x/honey'
    const unknownDenom = () => initialDraft({creator: CREATOR, preset: {type: 'DAO_TYPE_STAKE'}})

    it('is empty while the staking token is unknown and applied once the voters name it', () => {
        const d = unknownDenom()
        expect(d.presetId).toBe('token-community')
        expect(d.rules.depositAmount).toBe('')
        const applied = withPresetDeposit(d, honey, SUPPLY)
        expect(applied.rules).toMatchObject({depositAmount: '1000', depositDenom: honey, refundPolicy: 'ONLY_PASSED'})
        const r = rulesToConfig(applied.rules, ctx())
        expect(r).toMatchObject({config: {proposal_deposit: {denom: honey, amount: '1000000000'}}})
    })

    it('follows the token when the voters change it, but never touches an edited deposit', () => {
        const first = withPresetDeposit(unknownDenom(), honey, SUPPLY)
        expect(withPresetDeposit(first, 'factory/bze1x/other', SUPPLY).rules.depositDenom).toBe('factory/bze1x/other')
        const old = {...first, presetId: 'custom' as const, rules: {...first.rules, depositAmount: '5'}}
        expect(withPresetDeposit(old, 'factory/bze1x/other', SUPPLY)).toBe(old)
        // an edit keeps the preset picked: the deposit typed (or cleared, or any other edit) is still left alone
        const typed = {...first, rules: {...first.rules, depositAmount: '5'}}
        expect(withPresetDeposit(typed, 'factory/bze1x/other', SUPPLY)).toBe(typed)
        const cleared = {...first, rules: {...first.rules, depositAmount: '', depositDenom: ''}}
        expect(withPresetDeposit({...cleared, rules: {...cleared.rules, quorumPct: '50'}}, honey, SUPPLY).rules.depositAmount).toBe('')
    })

    it('keeps a deposit coin the user picked when the voters change token', () => {
        const first = withPresetDeposit(unknownDenom(), honey, SUPPLY)
        // the user moves the deposit to another coin, same amount: that is an edit
        const moved = {...first, rules: {...first.rules, depositDenom: 'factory/bze1x/bee'}}
        const after = withPresetDeposit(moved, 'factory/bze1x/other', SUPPLY)
        expect(after.rules).toMatchObject({depositAmount: '1000', depositDenom: 'factory/bze1x/bee'})
        // a SubDAO going back to "None yet" keeps it too
        expect(withoutVotersDeposit({...moved, votersLater: true}, SUPPLY).rules.depositDenom).toBe('factory/bze1x/bee')
    })

    it('remembers which token a preset card filled the deposit with', () => {
        const d = unknownDenom()
        const picked = withFilledRules(d, 'token-community', presetRules('token-community', honey, SUPPLY), honey, SUPPLY)
        expect(picked.presetDepositDenom).toBe(honey)
        expect(withPresetDeposit(picked, 'factory/bze1x/other', SUPPLY).rules.depositDenom).toBe('factory/bze1x/other')
        // an edit keeps the remembered token, so the edited deposit stays the user's
        const edited = withFilledRules(picked, 'token-community', {...picked.rules, depositDenom: 'factory/bze1x/bee'}, honey, SUPPLY)
        expect(edited.presetDepositDenom).toBe(honey)
        expect(withPresetDeposit(edited, 'factory/bze1x/other', SUPPLY).rules.depositDenom).toBe('factory/bze1x/bee')
    })

    it('an older saved draft (no remembered token) still gets its deposit followed', () => {
        const first = withPresetDeposit(unknownDenom(), honey, SUPPLY)
        const {presetDepositDenom: _unused, ...old} = first
        void _unused
        expect(withPresetDeposit(old, 'factory/bze1x/other', SUPPLY).rules.depositDenom).toBe('factory/bze1x/other')
    })

    it('does nothing for a member list or without a token', () => {
        const d = unknownDenom()
        expect(withPresetDeposit(d, undefined)).toBe(d)
        const staticDraft = draft()
        expect(withPresetDeposit(staticDraft, honey, SUPPLY)).toBe(staticDraft)
    })

    it('a locked token is used from the start', () => {
        expect(initialDraft({creator: CREATOR, preset: {type: 'DAO_TYPE_STAKE'}, locked: {type: true, stakingDenom: honey}, ctx: ctx()}).rules.depositDenom).toBe(honey)
    })
})

describe('what a proposal costs, for the review', () => {
    const fmt = {decimalsOf: ctx().decimalsOf, tickerOf: ctx().tickerOf}
    const configOf = (over: object) => {
        const r = rulesToConfig({...presetRules('simple-majority'), ...over}, ctx())
        if (!('config' in r)) throw new Error('invalid')
        return r.config
    }
    it('says none when free', () => {
        expect(describeProposalMoney(configOf({}), fmt)).toEqual({cost: 'None', deposit: 'None'})
    })
    it('spells the amounts, tokens, destinations and refund policy of what is signed', () => {
        const m = describeProposalMoney(configOf({costAmount: '2.5', costDestination: 'TREASURY', depositAmount: '10', depositDenom: 'factory/bze1x/honey', refundPolicy: 'ONLY_PASSED', keptDepositDestination: 'BURN'}), fmt)
        expect(m.cost).toBe("2.5 BZE, paid on submit and sent to the DAO's treasury")
        expect(m.deposit).toBe('10 HONEY, returned only when the proposal passes; a kept deposit is burned')
    })
})

describe('fee destination tail', () => {
    it('reads after a comma', () => {
        expect(daoFeeDestinationTail('burner')).toBe('burned')
        expect(daoFeeDestinationTail('community_pool')).toBe('sent to the community pool')
    })
})

describe('creation fee text', () => {
    const c = ctx()
    const fee = PARAMS.dao_creation_fee

    it('BZE paid in BZE, burned', () => {
        expect(daoCreationFeeText({fee, destination: 'burner', txFeeDenom: 'ubze', decimalsOf: c.decimalsOf, tickerOf: c.tickerOf})).toEqual({
            amount: '50,000 BZE', destination: 'is burned', paidIn: 'BZE', transferFeeNote: undefined,
        })
    })

    it('a factory fee token: swapped to BZE when possible, with the transfer-fee note', () => {
        const t = daoCreationFeeText({fee, destination: 'community_pool', txFeeDenom: 'factory/bze1x/honey', decimalsOf: c.decimalsOf, tickerOf: c.tickerOf})
        expect(t.destination).toBe('goes to the community pool')
        expect(t.paidIn).toBe('Your fee token (HONEY) if it can be swapped to BZE, otherwise BZE.')
        expect(t.transferFeeNote).toBe('If HONEY charges a transfer fee, it is added on top.')
    })

    it('another native-like fee token has no transfer-fee note', () => {
        const t = daoCreationFeeText({fee, destination: 'burner', txFeeDenom: 'ibc/ABC', decimalsOf: c.decimalsOf, tickerOf: () => 'ATOM'})
        expect(t.transferFeeNote).toBeUndefined()
    })
})

describe('a SubDAO draft', () => {
    const PARENT = addr(9)
    const sub = (over: Partial<CreateDaoDraft> = {}) => ({...initialSubDaoDraft({parent: PARENT}), name: 'Bounty Board', ...over})
    const subCtx = ctx({creator: PARENT})

    it('starts with no member (the parent is not one), the parent as admin, and a Stakers SubDAO with no voters', () => {
        const d = initialSubDaoDraft({parent: PARENT})
        expect(d.membersText).toBe('')
        expect(adminOf(d, PARENT)).toBe(PARENT)
        expect(d.votersLater).toBe(true)
    })

    it('a Stakers SubDAO with no voters needs no reward; picking them needs one; a member list needs a member', () => {
        expect(validateSubDaoStep('voters', sub({type: 'DAO_TYPE_STAKE'}), subCtx)).toBeUndefined()
        expect(validateSubDaoStep('voters', sub({type: 'DAO_TYPE_STAKE', votersLater: false}), subCtx)).toBe('Pick at least one staking reward, or choose "None yet".')
        expect(validateSubDaoStep('voters', sub({type: 'DAO_TYPE_STAKE', votersLater: false, electorate: {sr_ids: ['1'], dr_denom: ''}}), subCtx)).toBeUndefined()
        expect(validateSubDaoStep('voters', sub(), subCtx)).toBe('Add at least one member.')
        expect(validateSubDaoStep('admin', sub(), subCtx)).toBeUndefined()
    })

    it('builds creator = admin = the parent, sending no electorate while it has no voters', () => {
        const built = subDaoArgsFromDraft(sub({type: 'DAO_TYPE_STAKE', electorate: {sr_ids: ['1'], dr_denom: ''}}), subCtx)
        expect(built).toMatchObject({args: {creator: PARENT, admin: PARENT, type: 'DAO_TYPE_STAKE', members: [], electorate: {sr_ids: [], dr_denom: ''}}})
        expect(subDaoArgsFromDraft(sub(), subCtx)).toEqual({error: 'Add at least one member.'})
        expect(subDaoArgsFromDraft(sub({membersText: addr(3)}), subCtx)).toMatchObject({args: {type: 'DAO_TYPE_STATIC_LIST', members: [addr(3)], electorate: null}})
    })

    it('sends the name without spaces at the start and end, and refuses a name of only spaces', () => {
        expect(subDaoArgsFromDraft(sub({name: ' Bounty Board ', type: 'DAO_TYPE_STAKE'}), subCtx)).toMatchObject({args: {name: 'Bounty Board'}})
        expect(subDaoArgsFromDraft(sub({name: '   ', type: 'DAO_TYPE_STAKE'}), subCtx)).toEqual({error: 'Enter a name.'})
    })

    it('a Stakers SubDAO refuses an expedited duration shorter than the minimum expedite delay; a member list does not', () => {
        const short = {...presetRules('token-community'), expeditedDays: '12', expeditedUnit: 'hours' as const}
        const error = 'The expedited period must be at least 1 day: a stakers DAO settles an expedited vote early at the earliest 1 day after it is submitted, so a shorter one could never settle early.'
        expect(validateSubDaoStep('rules', sub({type: 'DAO_TYPE_STAKE', rules: short}), subCtx)).toBe(error)
        expect(subDaoArgsFromDraft(sub({type: 'DAO_TYPE_STAKE', rules: short}), subCtx)).toEqual({error})
        expect(validateSubDaoStep('rules', sub({rules: short, membersText: addr(3)}), subCtx)).toBeUndefined()
        expect(subDaoArgsFromDraft(sub({rules: short, membersText: addr(3)}), subCtx)).toHaveProperty('args')
    })

    it('with no voters the Token community preset asks no deposit (and keeps an edited one)', () => {
        const withDeposit = sub({type: 'DAO_TYPE_STAKE', presetId: 'token-community', rules: presetRules('token-community', 'factory/bze1x/honey', SUPPLY)})
        expect(withoutVotersDeposit(withDeposit, SUPPLY).rules).toMatchObject({depositAmount: '', depositDenom: ''})
        expect(withoutVotersDeposit({...withDeposit, votersLater: false}, SUPPLY).rules.depositAmount).toBe('1000')
        expect(withoutVotersDeposit({...withDeposit, presetId: 'custom'}, SUPPLY).rules.depositAmount).toBe('1000')
        expect(withoutVotersDeposit({...withDeposit, rules: {...withDeposit.rules, depositAmount: '250'}}, SUPPLY).rules.depositAmount).toBe('250')
    })
})

describe('rulesPresetName', () => {
    it.each([['small-council', 'Small council'], ['simple-majority', 'Simple majority'], ['token-community', 'Token community']] as const)('names the %s preset', (id, name) => {
        const r = rulesToConfig(presetRules(id, 'factory/bze1x/honey', SUPPLY), ctx())
        if (!('config' in r)) throw new Error(r.error)
        expect(rulesPresetName(r.config)).toBe(name)
    })

    it('anything else is Custom rules, and an unreadable period never throws', () => {
        const r = rulesToConfig({...presetRules('simple-majority'), votingDays: '5'}, ctx())
        if (!('config' in r)) throw new Error(r.error)
        expect(rulesPresetName(r.config)).toBe('Custom rules')
        expect(rulesPresetName({...r.config, voting_period: 'soon'})).toBe('Custom rules')
    })
})

describe('the rules form model', () => {
    const native = 'ubze'
    const sm = presetRules('simple-majority')
    const tc = presetRules('token-community', 'factory/bze1x/honey', SUPPLY)
    const fmt = {nativeDenom: native, depositDenom: 'factory/bze1x/honey', supplyOf: SUPPLY}

    it('offers three presets to a Stakers DAO and no Custom card', () => {
        expect(daoRulesPresets({stake: true}).map(p => p.name)).toEqual(['Small council', 'Simple majority', 'Token community'])
        expect(daoRulesPresets({stake: true, depositDenom: 'factory/bze1x/honey', supplyOf: SUPPLY})[2].rules)
            .toMatchObject({depositAmount: '1000', depositDenom: 'factory/bze1x/honey'})
        expect(DAO_RULE_PRESETS.map(p => p.id)).not.toContain('custom')
    })

    it('offers a member list no Token community preset (it has no token)', () => {
        expect(daoRulesPresets({stake: false, depositDenom: 'ubze', supplyOf: SUPPLY}).map(p => p.name)).toEqual(['Small council', 'Simple majority'])
    })

    it('shows the expedited fields only with expedite on, where-to only with a cost or a keepable deposit', () => {
        expect(visibleRulesFields(sm)).toEqual(['quorumPct', 'thresholdPct', 'votingDays', 'allowExpedite', 'openSubmission', 'cost', 'deposit'])
        expect(visibleRulesFields({...sm, allowExpedite: true})).toEqual(expect.arrayContaining(['expeditedDays', 'expediteQuorumPct', 'expediteThresholdPct']))
        expect(visibleRulesFields({...sm, costAmount: '5'})).toContain('costDestination')
        expect(visibleRulesFields({...sm, costAmount: '0'})).not.toContain('costDestination')
        expect(visibleRulesFields({...sm, depositAmount: '5', refundPolicy: 'ALWAYS'})).toEqual(expect.arrayContaining(['refundPolicy']))
        expect(visibleRulesFields({...sm, depositAmount: '5', refundPolicy: 'ALWAYS'})).not.toContain('keptDepositDestination')
        expect(visibleRulesFields(tc)).toEqual(expect.arrayContaining(['refundPolicy', 'keptDepositDestination']))
    })

    it('lists the edited fields, numbers as numbers, a coin with no amount as none, "" as the native coin', () => {
        expect(rulesEdits(sm, sm, native)).toEqual([])
        expect(rulesEdits({...sm, quorumPct: '40.0', votingDays: ' 7 '}, sm, native)).toEqual([])
        expect(rulesEdits({...sm, quorumPct: '45', openSubmission: true}, sm, native)).toEqual(['quorumPct', 'openSubmission'])
        expect(rulesEdits({...sm, costDenom: 'factory/bze1x/honey'}, sm, native)).toEqual([])
        expect(rulesEdits({...sm, costAmount: '5', costDenom: 'ubze'}, {...sm, costAmount: '5'}, native)).toEqual([])
        expect(rulesEdits({...sm, costAmount: '5', costDenom: 'factory/bze1x/honey'}, {...sm, costAmount: '5'}, native)).toEqual(['cost'])
    })

    it('never counts a hidden field as edited', () => {
        // expedite off: its fields and a keepable-deposit destination are hidden, whatever they say
        expect(rulesEdits({...sm, expediteQuorumPct: '90', keptDepositDestination: 'BURN', costDestination: 'TREASURY'}, sm, native)).toEqual([])
        expect(rulesEdits({...tc, allowExpedite: false}, tc, native)).toEqual(['allowExpedite'])
    })

    it('names the rules: the preset, the preset edited, or Custom rules when nothing matches', () => {
        expect(rulesPresetLabel('token-community', tc, fmt)).toBe('Token community')
        expect(rulesPresetLabel('token-community', {...tc, quorumPct: '40'}, fmt)).toBe('Token community, edited')
        expect(rulesPresetLabel('custom', presetRules('small-council'), fmt)).toBe('Small council')
        expect(rulesPresetLabel('custom', {...sm, votingDays: '5'}, fmt)).toBe('Custom rules')
        expect(matchingRulesPreset(tc, fmt)).toBe('token-community')
        expect(matchingRulesPreset({...sm, votingDays: '5'}, fmt)).toBeUndefined()
        expect(isRulesEdited('simple-majority', sm, fmt)).toBe(false)
        expect(isRulesEdited('simple-majority', {...sm, thresholdPct: '60'}, fmt)).toBe(true)
        expect(isRulesEdited('custom', sm, fmt)).toBe(true)
    })

    it('puts each problem under its field, in field words, and none under a hidden field', () => {
        const c = ctx()
        expect(rulesFieldErrors(sm, c)).toEqual({})
        expect(rulesFieldErrors({...sm, allowExpedite: true, expeditedDays: '10'}, c)).toEqual({expeditedDays: 'At most the voting duration (7 days).'})
        expect(rulesFieldErrors({...sm, allowExpedite: true, expediteQuorumPct: '30'}, c)).toEqual({expediteQuorumPct: 'At least the turnout for a normal vote (40 %).'})
        expect(rulesFieldErrors({...sm, allowExpedite: true, expediteThresholdPct: '20'}, c)).toEqual({expediteThresholdPct: 'At least the yes share for a normal vote (50 %).'})
        expect(rulesFieldErrors({...sm, costAmount: '0.0000001'}, c)).toEqual({cost: 'BZE has at most 6 decimals.'})
        expect(rulesFieldErrors({...sm, quorumPct: '0', thresholdPct: 'x'}, c)).toEqual({quorumPct: 'Above 0 % and at most 100 %.', thresholdPct: 'Enter a percentage.'})
        expect(rulesFieldErrors({...sm, votingDays: '91'}, c).votingDays).toMatch(/^Between /)
        // hidden: the same expedite values say nothing, and the config still builds
        const hidden = {...sm, expeditedDays: '10', expediteQuorumPct: '30'}
        expect(rulesFieldErrors(hidden, c)).toEqual({})
        expect(rulesFieldErrorCount(hidden, c)).toBe(0)
        expect(rulesToConfig(hidden, c)).toHaveProperty('config')
        expect(rulesFieldErrorCount({...sm, quorumPct: '0', thresholdPct: 'x'}, c)).toBe(2)
    })

    it('alignHiddenRules leaves an expedite that is on, or hidden values that pass, alone', () => {
        const r = rulesToConfig(presetRules('small-council'), ctx())
        if (!('config' in r)) throw new Error(r.error)
        expect(alignHiddenRules(r.config, PARAMS)).toBe(r.config)
        const off = {...r.config, allow_expedite: false, expedite_quorum: '0', expedite_threshold: '0', expedited_period: '0s'}
        const aligned = alignHiddenRules(off, PARAMS)
        expect(aligned).toMatchObject({expedite_quorum: r.config.min_quorum, expedite_threshold: r.config.threshold})
        expect(validateDaoConfig(aligned, PARAMS)).toBeUndefined()
    })
})

describe('durations in hours or days', () => {
    const sm = presetRules('simple-majority')
    const tc = presetRules('token-community', 'factory/bze1x/honey')
    const configOf = (rules: typeof sm) => {
        const r = rulesToConfig(rules, ctx())
        if (!('config' in r)) throw new Error(r.error)
        return r.config
    }

    it('a config opens in the unit that fits each period: whole days in days, anything else in hours', () => {
        const hour = configOf({...sm, votingDays: '1', votingUnit: 'hours', allowExpedite: true, expeditedDays: '1', expeditedUnit: 'hours'})
        expect(rulesFromConfig(hour, ctx().decimalsOf)).toMatchObject({votingDays: '1', votingUnit: 'hours', expeditedDays: '1', expeditedUnit: 'hours'})
        expect(rulesFromConfig(configOf(sm), ctx().decimalsOf)).toMatchObject({votingDays: '7', votingUnit: 'days'})
        expect(rulesFromConfig({...configOf(sm), voting_period: '129600s'}, ctx().decimalsOf)).toMatchObject({votingDays: '36', votingUnit: 'hours'})
    })

    it('a period typed in hours is sent in hours, and one with no unit counts in days', () => {
        expect(configOf({...sm, votingDays: '1', votingUnit: 'hours'}).voting_period).toBe('3600s')
        expect(configOf({...sm, votingDays: '36', votingUnit: 'hours'}).voting_period).toBe('129600s')
        expect(configOf({...sm, votingDays: '2', votingUnit: 'days'}).voting_period).toBe('172800s')
        expect(configOf({...sm, votingDays: '2'}).voting_period).toBe('172800s')
        // a hidden expedited period that is not a number follows the voting period, unit included
        expect(configOf({...sm, votingDays: '5', votingUnit: 'hours', expeditedDays: ''}).expedited_period).toBe('18000s')
    })

    it('the errors use the unit and the shared duration text', () => {
        const c = ctx()
        expect(rulesFieldErrors({...sm, votingDays: 'x', votingUnit: 'hours'}, c)).toEqual({votingDays: 'Enter a number of hours.'})
        expect(rulesFieldErrors({...sm, votingDays: '30', votingUnit: 'hours'}, c)).toEqual({})
        expect(rulesFieldErrors({...sm, votingDays: '30', votingUnit: 'hours', allowExpedite: true, expeditedDays: '2'}, c))
            .toEqual({expeditedDays: 'At most the voting duration (1 day 6 hours).'})
        expect(rulesFieldErrors({...sm, votingDays: '0.5', votingUnit: 'hours'}, c)).toEqual({votingDays: 'Between 1 hour and 90 days.'})
    })

    it('the same length of time in another unit is not an edit', () => {
        expect(rulesEdits({...sm, votingDays: '168', votingUnit: 'hours'}, sm, 'ubze')).toEqual([])
        expect(rulesEdits({...sm, votingDays: '7', votingUnit: 'hours'}, sm, 'ubze')).toEqual(['votingDays'])
        expect(rulesEdits({...tc, expeditedDays: '24', expeditedUnit: 'hours'}, tc, 'ubze')).toEqual([])
    })
})

describe('the minimum expedite delay of a stakers DAO', () => {
    // the recorded params: min_expedite_delay 86400s (1 day)
    const tc = presetRules('token-community', 'factory/bze1x/honey')
    const short = {...tc, expeditedDays: '12', expeditedUnit: 'hours' as const}
    const why = 'a stakers DAO settles an expedited vote early at the earliest 1 day after it is submitted, so a shorter one could never settle early.'

    it('refuses a shorter expedited period under its field, and in the config', () => {
        const c = {...ctx(), stake: true}
        expect(rulesFieldErrors(short, c)).toEqual({expeditedDays: `At least 1 day: ${why}`})
        expect(rulesToConfig(short, c)).toEqual({error: `The expedited period must be at least 1 day: ${why}`})
        // exactly the delay passes
        expect(rulesFieldErrors({...short, expeditedDays: '24'}, c)).toEqual({})
        expect(rulesToConfig({...short, expeditedDays: '24'}, c)).toHaveProperty('config')
    })

    it('a member list keeps no delay, and expedite off checks nothing', () => {
        expect(rulesFieldErrors(short, ctx())).toEqual({})
        expect(rulesToConfig(short, ctx())).toHaveProperty('config')
        const off = {...short, allowExpedite: false}
        expect(rulesToConfig(off, {...ctx(), stake: true})).toHaveProperty('config')
    })

    it('a voting duration shorter than the delay says why no expedited duration fits', () => {
        const c = {...ctx(), stake: true}
        const hourly = {...tc, votingDays: '5', votingUnit: 'hours' as const}
        const noFit = `No expedited voting time fits: it must be at most the voting time (5 hours) and at least 1 day, because ${why} Make the voting time at least 1 day, or turn expedited proposals off.`
        // the expedited 1 day is longer than the voting time, and anything shorter is below the delay
        expect(rulesFieldErrors(hourly, c)).toEqual({expeditedDays: noFit})
        expect(rulesFieldErrors({...hourly, expeditedDays: '2', expeditedUnit: 'hours'}, c)).toEqual({expeditedDays: noFit})
        // a member list only hears the voting-duration cap
        expect(rulesFieldErrors(hourly, ctx())).toEqual({expeditedDays: 'At most the voting duration (5 hours).'})
    })

    it('changing an existing DAO: an unchanged shorter expedited period is not checked, a new one is', () => {
        const c = {...ctx(), stake: true, currentRules: short}
        // the same expedite (also as 0.5 days) with another field changed passes
        expect(rulesFieldErrors({...short, quorumPct: '40'}, c)).toEqual({})
        expect(rulesToConfig({...short, quorumPct: '40'}, c)).toHaveProperty('config')
        expect(rulesToConfig({...short, expeditedDays: '0.5', expeditedUnit: 'days'}, c)).toHaveProperty('config')
        // another value below the delay, or expedite turned back on, is checked
        expect(rulesFieldErrors({...short, expeditedDays: '6'}, c)).toEqual({expeditedDays: `At least 1 day: ${why}`})
        expect(rulesToConfig(short, {...c, currentRules: {...short, allowExpedite: false}})).toHaveProperty('error')
    })

    it('a zero or unreadable delay asks nothing', () => {
        for (const min_expedite_delay of ['0s', '?']) {
            expect(rulesFieldErrors(short, {...ctx({params: {...PARAMS, min_expedite_delay}}), stake: true})).toEqual({})
        }
    })

    it('the steps of a stakers DAO refuse it, those of a member list do not', () => {
        expect(validateCreateDaoStep('rules', stakeDraft({rules: short}), ctx())).toBe(`The expedited period must be at least 1 day: ${why}`)
        expect(validateCreateDaoStep('rules', draft({rules: short}), ctx())).toBeUndefined()
        expect(rulesFieldErrorCount(short, {...ctx(), stake: true})).toBe(1)
    })
})

describe('rulesSentence', () => {
    const configOf = (rules: ReturnType<typeof presetRules>) => {
        const r = rulesToConfig(rules, ctx())
        if (!('config' in r)) throw new Error(r.error)
        return r.config
    }
    const sc = configOf(presetRules('small-council'))

    it('writes the voting duration with the shared duration text', () => {
        const hour = configOf({...presetRules('simple-majority'), votingDays: '1', votingUnit: 'hours'})
        expect(rulesSentence(hour, 'members')).toBe('A proposal passes when at least 40 % of all members vote and more than 50 % of the yes and no votes are yes, after 1 hour. No expedited voting.')
        expect(rulesSentence({...hour, voting_period: '3603s'}, 'members')).toContain('after 1 hour.')
        expect(rulesSentence(sc, 'members')).toContain('after 3 days.')
    })

    it('a member list settles an expedited vote right away', () => {
        expect(rulesSentence(sc, 'members')).toMatch(/With expedite, more than 50 % of ALL members voting yes settles it right away\.$/)
    })

    it('a stakers DAO settles it early, at the earliest the params delay after submission', () => {
        expect(rulesSentence(sc, 'voting power', {minExpediteDelay: '86400s'}))
            .toMatch(/With expedite, more than 50 % of ALL voting power voting yes settles it early, at the earliest 1 day after submission\.$/)
        expect(rulesSentence(sc, 'voting power', {minExpediteDelay: '43200s'})).toContain('at the earliest 12 hours after submission.')
        expect(rulesSentence(sc, 'voting power', {minExpediteDelay: '?'})).toContain('at the earliest the minimum expedite delay after submission.')
        expect(rulesSentence(sc, 'voting power', {minExpediteDelay: '0s'})).toMatch(/settles it right away\.$/)
    })
})

describe('member CSV import', () => {
    const [a, b, c] = [addr(2), addr(3), addr(4)]

    it('reads only the first column and skips a header line quietly', () => {
        const read = readMemberCsv(`address,name\n${a},Alice\n"${b}";Bob\n${c}\tCarol\n`)
        expect(read).toEqual({addresses: [a, b, c], leftOut: [], duplicates: 0, further: 0})
        expect(memberCsvWarning(read)).toBeUndefined()
    })

    it('leaves invalid entries out with their file line, blank lines keeping the numbering', () => {
        const read = readMemberCsv(`${a}\n\nnot an address,x\n${b}\r\ncosmos1abc\n`)
        expect(read.addresses).toEqual([a, b])
        expect(read.leftOut).toEqual([3, 5])
        expect(memberCsvWarning(read)).toBe('Some entries were invalid and left out: lines 3, 5.')
    })

    it('a first line that is an address is read, and a header is only the first line', () => {
        expect(readMemberCsv(`${a}\nname`).addresses).toEqual([a])
        expect(readMemberCsv(`${a}\nname`).leftOut).toEqual([2])
        expect(readMemberCsv(`\uFEFF${a}`).addresses).toEqual([a])
    })

    it('counts further addresses on the same line, which are not read', () => {
        const read = readMemberCsv(`${a},${b}\nname,${c} ${b}`)
        expect(read.addresses).toEqual([a])
        expect(read.further).toBe(3)
        expect(read.leftOut).toEqual([2])
        expect(memberCsvWarning(read)).toBe('Some entries were invalid and left out: line 2. 3 further addresses on the same line were not read: only the first column is imported.')
        expect(memberCsvWarning({leftOut: [4], duplicates: 0, further: 1})).toBe(
            'Some entries were invalid and left out: line 4. 1 further address on the same line was not read: only the first column is imported.')
    })

    it('skips addresses already listed or repeated in the file, any case', () => {
        const read = readMemberCsv(`${a.toUpperCase()}\n${b}\n${b}`, [a])
        expect(read.addresses).toEqual([b])
        expect(read.duplicates).toBe(2)
        expect(memberCsvWarning(read)).toBe('2 addresses already in the list were skipped.')
    })

    it('names at most ten left-out lines', () => {
        const read = readMemberCsv(['address', ...Array.from({length: 12}, (_, i) => `bad${i}`)].join('\n'))
        expect(memberCsvWarning(read)).toBe('Some entries were invalid and left out: lines 2, 3, 4, 5, 6, 7, 8, 9, 10, 11 and 2 more.')
    })

    it('the example file has placeholders only, no real address', () => {
        expect(MEMBER_CSV_EXAMPLE.split('\n')[1]).toBe('address_1,name_1')
        expect(MEMBER_CSV_EXAMPLE).not.toMatch(/bze1/)
        expect(readMemberCsv(MEMBER_CSV_EXAMPLE).addresses).toEqual([])
    })
})
