'use client'

import { useMemo } from 'react'
import { useAssets } from '@bze/bze-ui-kit'
import { checkTokenIdentity, type TokenIdentityCheck } from '@/components/token-wizard/validation'

/**
 * The identity check against the app's listed tokens, for every form that sets a token's name or
 * ticker (the create wizard, the Manage metadata card): the native ticker/name are errors, a
 * verified token's or a pool share's are warnings. `ownDenom` is the token being edited, so it
 * never matches itself; pass '' for a field the form doesn't edit.
 */
export function useTokenIdentity(name: string, symbol: string, ownDenom?: string): TokenIdentityCheck {
    const { assets } = useAssets()
    return useMemo(
        () => checkTokenIdentity(name, symbol, assets ?? [], ownDenom),
        [assets, name, symbol, ownDenom]
    )
}
