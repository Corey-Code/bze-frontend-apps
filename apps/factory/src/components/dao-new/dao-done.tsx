"use client"

import React, { useState } from 'react'
import { type Asset, type DaoCreated, getChainName, getExplorerTxURL } from '@bze/bze-ui-kit'
import { useChain } from '@interchain-kit/react'
import { DoneScreen } from '@/components/done'
import { useReturnTo } from '@/components/guided'
import { TransferAdminDialog } from '@/components/token-page/transfer-admin-dialog'
import { useDenomAdmin } from '@/hooks/useDenomAdmin'
import { nextActions } from '@/lib/next-actions'
import { adminState } from '@/lib/workspace'

/**
 * The Done screen of a new stake DAO (canvas G5). For the token's admin the recommended next step
 * hands the token to it (BFE-387's transfer dialog with the new DAO's address filled in); for
 * everyone else it is opening the DAO in the DAO app.
 */
export function DaoDone({ asset, created }: { asset: Asset; created: DaoCreated }) {
    const returnTo = useReturnTo()
    const { address } = useChain(getChainName())
    const { admin, refresh } = useDenomAdmin(asset.denom)
    const [handing, setHanding] = useState(false)
    const isAdmin = adminState(admin, address) === 'admin'

    const { recommended, more } = nextActions('daoCreated', {
        denom: asset.denom,
        ticker: asset.ticker,
        daoId: created.id,
        handToDao: isAdmin ? () => setHanding(true) : undefined,
    })

    return (
        <>
            <DoneScreen
                avatar={{ ticker: asset.ticker, logo: asset.logo }}
                title={`A DAO for ${asset.ticker} stakers is **live**.`}
                text={`Its voters are the people who stake ${asset.ticker}. The DAO is number ${created.id}.`}
                links={[
                    { label: 'Explorer', href: getExplorerTxURL(created.txHash), app: 'explorer' },
                ]}
                subject="your DAO"
                recommended={recommended}
                more={more}
                back={returnTo}
            />
            {handing && (
                <TransferAdminDialog
                    asset={asset}
                    open
                    onClose={() => setHanding(false)}
                    onTransferred={() => void refresh()}
                    initialAddress={created.address}
                />
            )}
        </>
    )
}
