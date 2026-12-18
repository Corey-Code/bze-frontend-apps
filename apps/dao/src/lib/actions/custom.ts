import BigNumber from 'bignumber.js';
import {encodeMsgValue, hasMsgCodec, msgValueFromJson, msgValueToJson} from '@bze/bze-ui-kit';
import type {EncodeObject} from '@bze/bzejs/types';
import {signersOf} from './signers';
import type {ActionContext, ActionEntry} from './types';

export const CUSTOM_ID = 'custom';

/** Larger than any proposal can carry (the chain's default is 20,000 bytes of messages): refuse before parsing. */
export const MAX_CUSTOM_JSON_CHARS = 100_000;

const MSG_PLACEHOLDER = '/cosmos.bank.v1beta1.MsgSend';
const ADMIN_EXECUTE = '/bze.dao.MsgAdminExecute';
const SETTLE = '/bze.dao.MsgSettleProposal';
const AUTHZ_EXEC = '/cosmos.authz.v1beta1.MsgExec';
/** The settle message's amino name, as a nested message is typed ({type, value}). */
const SETTLE_AMINO = 'bze/x/dao/MsgSettleProposal';

/** Whether a settle message type appears anywhere in the typed JSON (an authz exec nests its messages). */
const mentionsSettle = (value: unknown): boolean => {
    if (typeof value === 'string') return value === SETTLE || value === SETTLE.slice(1) || value === SETTLE_AMINO;
    if (Array.isArray(value)) return value.some(mentionsSettle);
    if (isObject(value)) return Object.values(value).some(mentionsSettle);
    return false;
};

/** The path of the first number JSON.parse could have rounded (or that is not a whole number), or null. */
const firstUnsafeNumber = (value: unknown, path = 'the message'): string | null => {
    if (typeof value === 'number') return Number.isSafeInteger(value) ? null : path;
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
            const found = firstUnsafeNumber(value[i], `${path}[${i}]`);
            if (found) return found;
        }
    } else if (isObject(value)) {
        for (const [key, item] of Object.entries(value)) {
            const found = firstUnsafeNumber(item, path === 'the message' ? key : `${path}.${key}`);
            if (found) return found;
        }
    }
    return null;
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const isDefault = (v: unknown): boolean =>
    v === '' || v === 0 || v === '0' || v === false || v === null || (Array.isArray(v) && v.length === 0);

/** A nested message the codec reads back with only defaults: what one typed as null becomes. */
const isEmptyMessage = (v: unknown): boolean => isObject(v) && Object.values(v).every((item) => isDefault(item) || isZeroDecimal(item));

/** A message typed in the amino form, {type, value}, as the codec reads a nested one. */
const isAminoMsg = (v: unknown): v is {type: string; value: Record<string, unknown>} =>
    isObject(v) && Object.keys(v).length === 2 && typeof v.type === 'string' && isObject(v.value);

/** The SDK's denom rule (sdk.ValidateDenom's default regex). */
const COIN_DENOM = /^[a-zA-Z][a-zA-Z0-9/:._-]{2,127}$/;

/** The DAO config's optional coins. Once set, each needs what the chain's Coin.Validate wants: a valid denom and a whole amount, not negative. */
const PROPOSAL_COINS = ['proposal_cost', 'proposal_deposit'];
const isValidCoin = (coin: unknown): boolean =>
    isObject(coin) && typeof coin.denom === 'string' && COIN_DENOM.test(coin.denom) && typeof coin.amount === 'string' && /^\d+$/.test(coin.amount);
const badCoin = (path: string, coin: unknown): string =>
    `"${path}" is ${show(coin)}: a set coin needs a denom and a whole amount, like {"denom": "ubze", "amount": "1000000"}; leave it out for none`;

/**
 * The first DAO config coin typed as set but not valid, anywhere in the typed message, or null. Checked on
 * the typed JSON too because the read-back cannot tell a left-out amount from "0".
 */
const firstBadTypedCoin = (typed: unknown, path = ''): string | null => {
    if (Array.isArray(typed)) {
        for (let i = 0; i < typed.length; i++) {
            const found = firstBadTypedCoin(typed[i], `${path}[${i}]`);
            if (found) return found;
        }
        return null;
    }
    if (!isObject(typed)) return null;
    for (const [key, item] of Object.entries(typed)) {
        const here = path ? `${path}.${key}` : key;
        if (PROPOSAL_COINS.includes(key) && item !== null && !isValidCoin(item)) return badCoin(here, item);
        const found = firstBadTypedCoin(item, here);
        if (found) return found;
    }
    return null;
};

const PLAIN_DECIMAL = /^\d+(\.\d{1,18})?$/;

/** A ratio typed as a decimal ("0.4", "0") that the codec writes back in the chain's 18-decimal form ("0.400000000000000000"): the same number. */
const isDecimalOf = (typed: unknown, read: unknown): boolean =>
    (typeof typed === 'string' || typeof typed === 'number') && typeof read === 'string' && PLAIN_DECIMAL.test(String(typed)) && PLAIN_DECIMAL.test(read) && read.includes('.') && new BigNumber(String(typed)).isEqualTo(read);

/** A zero the codec writes back as a decimal ("0.000000000000000000"): protobuf's default for a ratio. */
const isZeroDecimal = (v: unknown): boolean => typeof v === 'string' && /^0\.0+$/.test(v);

/** The DAO config's ratios: the chain wants each above 0, a quorum at most 1 and a threshold below 1 (expedite ones too, even with expedite off). */
const DAO_RATIOS = [
    {field: 'min_quorum', below: false},
    {field: 'threshold', below: true},
    {field: 'expedite_quorum', below: false},
    {field: 'expedite_threshold', below: true},
] as const;
const DAO_CONFIG_TYPES = ['/bze.dao.MsgUpdateDaoConfig', '/bze.dao.MsgCreateDao'];
/** The same messages' amino names, as a nested message is typed ({type, value}). */
const DAO_CONFIG_AMINO_TYPES = ['bze/x/dao/MsgUpdateDaoConfig', 'bze/x/dao/MsgCreateDao'];

/** A DAO config message with its ratios typed as JSON numbers (0, 1) turned into the strings the codec reads. */
const configWithRatioStrings = (msg: Record<string, unknown>): Record<string, unknown> => {
    if (!isObject(msg.config)) return msg;
    const config = {...msg.config};
    for (const {field} of DAO_RATIOS) if (typeof config[field] === 'number') config[field] = String(config[field]);
    return {...msg, config};
};

/** The typed value with every DAO config's numeric ratios as strings, at the top and in nested messages. */
const withRatioStrings = (value: unknown, typeUrl?: string): unknown => {
    if (Array.isArray(value)) return value.map((item) => withRatioStrings(item));
    if (!isObject(value)) return value;
    let next: Record<string, unknown> = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withRatioStrings(item)]));
    if (DAO_CONFIG_TYPES.includes(String(typeUrl ?? next['@type']))) next = configWithRatioStrings(next);
    if (DAO_CONFIG_AMINO_TYPES.includes(String(next.type)) && isObject(next.value)) next = {...next, value: configWithRatioStrings(next.value)};
    return next;
};

/**
 * The first DAO config ratio outside what the chain accepts, in the message as it reads back (nested
 * messages included), or null. A ratio typed in 18-decimal atomics ("400000000000000000" for 0.4) reads
 * as that huge number now, and a zero (or a ratio left out) is refused by the chain: both are refused
 * here with the way to write them.
 */
const firstRatioOutOfRange = (read: unknown, path = ''): string | null => {
    if (Array.isArray(read)) {
        for (let i = 0; i < read.length; i++) {
            const found = firstRatioOutOfRange(read[i], `${path}[${i}]`);
            if (found) return found;
        }
        return null;
    }
    if (!isObject(read)) return null;
    if (DAO_CONFIG_TYPES.includes(String(read['@type']))) {
        const config = isObject(read.config) ? read.config : {};
        const at = (field: string) => `${path ? `${path}.` : ''}config.${field}`;
        for (const {field, below} of DAO_RATIOS) {
            const value = config[field] ?? '0';
            const ratio = new BigNumber(String(value));
            if (ratio.isNaN() || !ratio.isGreaterThan(0) || ratio.isGreaterThan(1) || (below && ratio.isEqualTo(1))) {
                return `"${at(field)}" is ${show(value)}: ratios are decimals like 0.4, above 0 and ${below ? 'below 1' : 'at most 1'}`;
            }
        }
        // The chain's rules between fields, checked after the ratios as the chain does, with or without expedite on.
        const num = (field: string) => new BigNumber(String(config[field] ?? '0'));
        for (const [low, high] of [['min_quorum', 'expedite_quorum'], ['threshold', 'expedite_threshold']]) {
            if (num(high).isLessThan(num(low))) return `"${at(high)}" is ${show(config[high])}, lower than ${low} ${show(config[low])}: the chain refuses it`;
        }
        if (num('expedited_period').isGreaterThan(num('voting_period'))) {
            return `"${at('expedited_period')}" is ${show(config.expedited_period ?? '0')}, longer than voting_period ${show(config.voting_period ?? '0')}: the chain refuses it`;
        }
        for (const field of PROPOSAL_COINS) {
            const coin = config[field];
            if (coin !== undefined && coin !== null && !isValidCoin(coin)) return badCoin(at(field), coin);
        }
    }
    for (const [key, item] of Object.entries(read)) {
        const found = firstRatioOutOfRange(item, path ? `${path}.${key}` : key);
        if (found) return found;
    }
    return null;
};

const show = (v: unknown): string => (typeof v === 'string' ? `"${v}"` : JSON.stringify(v));

/**
 * The first place where what was typed is not what the chain would read back from the encoded bytes
 * (a field the type does not have, a camelCase name, an enum written as a name instead of a number, a
 * number in a wrong place, a nested typo), or null when everything typed is there. A typed value that
 * is the type's default (empty, zero, false) may be absent from the read-back, as protobuf omits it.
 */
export function firstMismatch(typed: unknown, read: unknown, path = ''): string | null {
    const at = path || 'the message';
    if (Array.isArray(typed)) {
        if (!Array.isArray(read) || read.length !== typed.length) return `${at}: ${show(typed)} is not what the chain would read`;
        for (let i = 0; i < typed.length; i++) {
            const found = firstMismatch(typed[i], read[i], `${path}[${i}]`);
            if (found) return found;
        }
        return null;
    }
    if (isAminoMsg(typed) && isObject(read) && typeof read['@type'] === 'string') {
        // A nested message typed in its amino form ({type, value}), read back as {"@type", ...fields}: the codec
        // already picked the type from `type`, so compare the fields.
        const {'@type': _nested, ...fields} = read;
        void _nested;
        return firstMismatch(typed.value, fields, path);
    }
    if (typeof typed === 'object' && typed !== null) {
        const readObject = typeof read === 'object' && read !== null && !Array.isArray(read) ? (read as Record<string, unknown>) : {};
        for (const [key, value] of Object.entries(typed)) {
            const here = path ? `${path}.${key}` : key;
            if (!(key in readObject)) {
                if (isDefault(value) || (typeof value === 'object' && value !== null && Object.keys(value).length === 0)) continue;
                return `"${here}" is not a field of this type, or its value is not valid for it`;
            }
            const found = firstMismatch(value, readObject[key], here);
            if (found) return found;
        }
        return null;
    }
    if (String(typed) === String(read) || isDecimalOf(typed, read) || (isDefault(typed) && (read === undefined || isDefault(read) || isZeroDecimal(read))) || (typed === null && isEmptyMessage(read))) return null;
    return `"${at}" is ${show(typed)} but the chain would read ${show(read)}`;
}

export type CustomMessage =
    | {ok: true; typeUrl: string; msg: EncodeObject; /** The message as the chain will read it, with its `@type`. */ json: Record<string, unknown>}
    | {ok: false; error: string};

/**
 * One message typed as JSON, checked before it can be added. The text is untrusted: it is parsed with
 * `JSON.parse` only, must name a type the ui-kit can encode, is read through that type's codec (never
 * spread into a message), has to be signed by the DAO and by nobody else, and is encoded once to prove
 * it fits the wire format. The returned `json` is read back from the encoded bytes, i.e. what is signed.
 */
export function parseCustomMessage(text: string, ctx: Pick<ActionContext, 'dao'>): CustomMessage {
    const source = text.trim();
    if (source === '') return {ok: false, error: 'Paste the message as JSON.'};
    if (source.length > MAX_CUSTOM_JSON_CHARS) return {ok: false, error: 'This message is far larger than a proposal can carry.'};

    let parsed: unknown;
    try {
        parsed = JSON.parse(source);
    } catch (e) {
        return {ok: false, error: `This is not valid JSON: ${(e as Error).message}`};
    }
    if (!isObject(parsed)) return {ok: false, error: 'The message must be one JSON object, not a list or a value.'};

    const typeUrl = parsed['@type'];
    if (typeof typeUrl !== 'string' || !typeUrl.startsWith('/')) return {ok: false, error: 'Add the message type as "@type", like "/cosmos.bank.v1beta1.MsgSend".'};
    if (!hasMsgCodec(typeUrl)) return {ok: false, error: `This app cannot encode ${typeUrl}. Only the message types of the BZE apps are supported.`};

    const unsafe = firstUnsafeNumber(parsed);
    if (unsafe) {
        return {ok: false, error: `"${unsafe}" is a number JSON cannot hold exactly (above 9007199254740991, or not a whole number): write it as a string, like "12345678901234567890".`};
    }

    if (typeUrl === SETTLE || (typeUrl === AUTHZ_EXEC && mentionsSettle(parsed))) {
        return {ok: false, error: 'A DAO execution cannot run a settle message (MsgSettleProposal), not even inside an authz exec: the chain refuses it when the actions run.'};
    }

    const {'@type': _type, ...body} = parsed;
    void _type;

    const signers = signersOf(typeUrl, body);
    if (!signers) return {ok: false, error: `The app cannot tell who signs ${typeUrl}.`};
    if (signers.addresses.length === 0) return {ok: false, error: `Set "${signers.field}" to the DAO's address, ${ctx.dao.address}: the DAO has to be the one who signs.`};
    const wrong = signers.addresses.find((a) => a.toLowerCase() !== ctx.dao.address.toLowerCase());
    if (wrong !== undefined) {
        return {ok: false, error: `"${signers.field}" is ${wrong}, but these messages run as the DAO and must be signed by the DAO only (${ctx.dao.address}). The chain refuses any other signer.`};
    }

    if (typeUrl === ADMIN_EXECUTE && String(body.dao_id ?? '') === ctx.dao.id) {
        return {ok: false, error: 'A DAO cannot run messages as itself through admin execute: add the message itself instead.'};
    }

    let value: unknown;
    let read: Record<string, unknown>;
    try {
        value = msgValueFromJson(typeUrl, withRatioStrings(body, typeUrl) as Record<string, unknown>);
        encodeMsgValue(typeUrl, value);
        read = msgValueToJson(typeUrl, value);
    } catch (e) {
        return {ok: false, error: `The fields do not fit ${typeUrl}: ${(e as Error).message}. Write enums as numbers and durations as nanoseconds.`};
    }

    const mismatch = firstMismatch(body, read);
    if (mismatch) {
        return {ok: false, error: `${mismatch}. Use the protobuf field names in snake_case, enums as numbers and durations as nanoseconds.`};
    }

    const badTypedCoin = firstBadTypedCoin(body);
    if (badTypedCoin) return {ok: false, error: `${badTypedCoin}.`};

    const json = {'@type': typeUrl, ...read};
    const outOfRange = firstRatioOutOfRange(json);
    if (outOfRange) return {ok: false, error: `${outOfRange}.`};

    return {ok: true, typeUrl, msg: {typeUrl, value}, json};
}

/** What the editor shows while it is empty: a bank send from the DAO, with a recipient to fill in. */
export const customPlaceholder = (daoAddress: string): string =>
    JSON.stringify({'@type': MSG_PLACEHOLDER, from_address: daoAddress, to_address: 'bze1…', amount: [{denom: 'ubze', amount: '1000000'}]}, null, 2);

/** Advanced: one message of any type the ui-kit can encode, typed as JSON. */
export const customEntry: ActionEntry = {
    id: CUSTOM_ID,
    label: 'Custom message (advanced)',
    description: 'Run any other message as the DAO, written as JSON.',
    available: () => true,
    initialFields: () => ({json: ''}),
    validate(fields, ctx) {
        const result = parseCustomMessage(fields.json ?? '', ctx);
        return result.ok ? undefined : result.error;
    },
    build(fields, ctx) {
        const result = parseCustomMessage(fields.json ?? '', ctx);
        if (!result.ok) throw new Error(result.error);
        return result.msg;
    },
};
