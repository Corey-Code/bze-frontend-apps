import { ASSET_TYPE_LP, validateBZEBech32Address } from '@bze/bze-ui-kit'

// Chain rules verified against x/tokenfactory (2026-07-07): subdenom ≤ 44 chars,
// no `_` or `/`. Name/symbol limits are UX choices for sane wallet/explorer display,
// except the symbol minimum: the lowercased symbol becomes the bank metadata's
// display denom, which must pass sdk.ValidateDenom (3–128 chars) — verified
// 2026-09-09, a 2-char symbol makes the whole creation tx fail. From bze v8.3.0
// (BZE-215) the subdenom itself must also pass sdk.ValidateDenom: a letter first
// and at least 3 characters.
export const MIN_NAME_LENGTH = 2
export const MAX_NAME_LENGTH = 64
export const MIN_SYMBOL_LENGTH = 3
export const MAX_SYMBOL_LENGTH = 12
export const MIN_SUBDENOM_LENGTH = 3
export const MAX_SUBDENOM_LENGTH = 44

/**
 * Every factory token uses 6 decimals — the ecosystem standard. The wizard
 * states this instead of offering a field; no other value is ever used.
 */
export const TOKEN_DECIMALS = 6

/**
 * The subdenom is always derived from the symbol, following the ecosystem's
 * micro-unit convention (ubze, uvdl, ...): "u" + lowercased symbol. The "u"
 * prefix makes it start with a letter, and any symbol validateSymbol accepts
 * yields at least MIN_SUBDENOM_LENGTH characters, so validateSubdenom accepts it.
 */
export function suggestSubdenom(symbol: string): string {
    const sanitized = symbol.toLowerCase().replace(/[^a-z0-9.-]/g, '')
    return sanitized ? `u${sanitized}` : ''
}

// All validators return an error message, or '' when the value is valid.

export function validateName(name: string): string {
    const trimmed = name.trim()
    if (!trimmed) return 'Name is required.'
    if (trimmed.length < MIN_NAME_LENGTH) return `Name must be at least ${MIN_NAME_LENGTH} characters.`
    if (trimmed.length > MAX_NAME_LENGTH) return `Name must be at most ${MAX_NAME_LENGTH} characters.`
    return ''
}

export function validateSymbol(symbol: string): string {
    if (!symbol) return 'Ticker is required.'
    if (symbol.length < MIN_SYMBOL_LENGTH) return `Ticker must be at least ${MIN_SYMBOL_LENGTH} characters.`
    if (symbol.length > MAX_SYMBOL_LENGTH) return `Ticker must be at most ${MAX_SYMBOL_LENGTH} characters.`
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(symbol)) {
        return 'Ticker must start with a letter and contain only letters and digits.'
    }
    return ''
}

/** The chain's native token. Its ticker and name can't be reused by a factory token. */
export const NATIVE_TOKEN_TICKER = 'BZE'
export const NATIVE_TOKEN_NAME = 'BeeZee'

/** What the identity check needs to know about a token the app already lists. */
export interface KnownToken {
    denom?: string;
    ticker?: string;
    name?: string;
    verified?: boolean;
    /** The asset type; an LP share (ASSET_TYPE_LP) is named as a pool share in the warning. */
    type?: string;
}

export interface TokenIdentityCheck {
    /** Blocking: the name is the native token's. */
    nameError: string;
    /** Blocking: the ticker is the native token's. */
    symbolError: string;
    /** Non-blocking: the ticker or name is already a verified token's or a pool share's. */
    warnings: string[];
}

/** Who already owns a ticker or name, in the warning: a pool share, or the verified token's other identifier. */
const ownerOf = (match: KnownToken, other: string | undefined, fallback: string | undefined) =>
    match.type === ASSET_TYPE_LP ? 'a BZE pool share' : `${other || fallback} (verified)`

const sameText = (a: string | undefined, b: string) => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase()

/**
 * Compares the new token's ticker and name with the native token (an error) and with the
 * verified tokens in `known`, LP shares included (a warning: the chain allows duplicates, but
 * holders may confuse them). An LP share is named as a pool share, not as a verified token.
 * Case-insensitive; empty values are never compared. `ownDenom` is the token being edited, when it
 * already exists: it is never compared with itself.
 */
export function checkTokenIdentity(
    name: string,
    symbol: string,
    known: readonly KnownToken[],
    ownDenom?: string,
): TokenIdentityCheck {
    const trimmedName = name.trim()
    const trimmedSymbol = symbol.trim()
    const isNativeName = trimmedName !== '' && sameText(trimmedName, NATIVE_TOKEN_NAME)
    const isNativeSymbol = trimmedSymbol !== '' && sameText(trimmedSymbol, NATIVE_TOKEN_TICKER)

    const warnings: string[] = []
    const verified = known.filter(t =>
        t.verified &&
        !(ownDenom && t.denom === ownDenom) &&
        !sameText(t.ticker, NATIVE_TOKEN_TICKER) &&
        !sameText(t.name, NATIVE_TOKEN_NAME)
    )
    if (trimmedSymbol && !isNativeSymbol) {
        const match = verified.find(t => sameText(t.ticker, trimmedSymbol))
        if (match) {
            warnings.push(`${match.ticker} is already the ticker of ${ownerOf(match, match.name, match.ticker)}. Holders may confuse the two.`)
        }
    }
    if (trimmedName && !isNativeName) {
        const match = verified.find(t => sameText(t.name, trimmedName))
        if (match) {
            warnings.push(`${match.name} is already the name of ${ownerOf(match, match.ticker, match.name)}. Holders may confuse the two.`)
        }
    }

    return {
        nameError: isNativeName ? `${NATIVE_TOKEN_NAME} is the name of the chain's native token. Pick another one.` : '',
        symbolError: isNativeSymbol
            ? `${NATIVE_TOKEN_TICKER} is the ticker of ${NATIVE_TOKEN_NAME}, the chain's native token. Pick another one.`
            : '',
        warnings,
    }
}

export function validateSubdenom(subdenom: string): string {
    if (!subdenom) return 'Subdenom is required.'
    if (subdenom.length > MAX_SUBDENOM_LENGTH) {
        return `Subdenom must be at most ${MAX_SUBDENOM_LENGTH} characters.`
    }
    if (subdenom.includes('_') || subdenom.includes('/')) {
        return 'Subdenom cannot contain "_" or "/".'
    }
    if (!/^[A-Za-z0-9.-]+$/.test(subdenom)) {
        return 'Subdenom can only contain letters, digits, dots, and dashes.'
    }
    if (subdenom.length < MIN_SUBDENOM_LENGTH) {
        return `Subdenom must be at least ${MIN_SUBDENOM_LENGTH} characters.`
    }
    if (!/^[A-Za-z]/.test(subdenom)) return 'Subdenom must start with a letter.'
    return ''
}

export const MAX_DESCRIPTION_LENGTH = 512

export function validateDescription(description: string): string {
    if (description.length > MAX_DESCRIPTION_LENGTH) {
        return `Description must be at most ${MAX_DESCRIPTION_LENGTH} characters.`
    }
    return ''
}

/** Generic token amount check — also used by the manage flows (mint/burn). */
export function validateAmount(amount: string, decimals: number): string {
    const trimmed = amount.trim()
    if (!trimmed) return 'Amount is required.'
    if (!/^\d+(\.\d+)?$/.test(trimmed)) return 'Enter a valid positive number.'
    if (!/[1-9]/.test(trimmed)) return 'Amount must be greater than zero.'
    const fraction = trimmed.split('.')[1]
    if (fraction && fraction.length > decimals) {
        return `At most ${decimals} decimal places (the token's decimals).`
    }
    return ''
}

/**
 * The admin picked in the Permissions step when it isn't the creator. `own` is the connected
 * address: choosing it here would only repeat the "My wallet" choice.
 */
export function validateAdminAddress(address: string, own: string | undefined): string {
    const trimmed = address.trim()
    if (!trimmed) return 'Enter the address that becomes the admin.'
    const result = validateBZEBech32Address(trimmed)
    if (!result.isValid) return result.message
    if (own && trimmed === own) return "That's your own wallet. Pick My wallet instead."
    return ''
}

export function validateInitialSupply(supply: string, decimals: number): string {
    const error = validateAmount(supply, decimals)
    return error ? error.replace('Amount', 'Initial supply') : ''
}
