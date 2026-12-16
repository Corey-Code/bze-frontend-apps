"use client"

import React from 'react'
import { LuLandmark } from 'react-icons/lu'
import { type DaoCreated, getExplorerTxURL } from '@bze/bze-ui-kit'
import { DoneScreen } from '@/components/done'
import { useReturnTo } from '@/components/guided'
import { nextActions } from '@/lib/next-actions'

/** The Done screen of a new member-list DAO: open it, fund its treasury, make a proposal. No token to hand over. */
export function MemberDaoDone({ created }: { created: DaoCreated }) {
    const returnTo = useReturnTo()
    const { recommended, more } = nextActions('daoCreated', { daoId: created.id })
    return (
        <DoneScreen
            avatar={{ ticker: 'DAO', icon: <LuLandmark size={36} aria-hidden /> }}
            title="Your DAO is **live**."
            text={`Its voters are the members you listed, one vote each. The DAO is number ${created.id}.`}
            links={[
                { label: 'Explorer', href: getExplorerTxURL(created.txHash), app: 'explorer' },
            ]}
            subject="your DAO"
            recommended={recommended}
            more={more}
            back={returnTo}
        />
    )
}
