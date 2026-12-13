'use client';

import React, {useState} from "react";
import {Box, chakra, Skeleton} from "@chakra-ui/react";
import {DEFAULT_DENOM_BRANDING, isFactoryDenom, useAsset, useLiquidityPools} from "@bze/bze-ui-kit";

import {useEarnOpportunities} from "@/hooks/token-site/useEarnOpportunities";
import {useTokenBrandKit} from "@/hooks/token-site/useTokenBrandKit";
import {TokenFeeModeProvider} from "@/hooks/token-site/useTokenFeeMode";
import {TokenWalletProvider} from "@/hooks/token-site/useTokenWallet";
import {siteSections} from "@/lib/token-site/sections";
import {canStake} from "@/lib/token-site/stake";
import {isTradable} from "@/lib/token-site/swap";

import {TokenSiteTheme, ts, tsContainer} from "./kit";
import {ActivitySnippet} from "./activity";
import {BurnRaffle, BurnSection} from "./burn";
import {EarnSection} from "./earn";
import {Hero} from "./hero";
import {KeyNumbers} from "./key-numbers";
import {PhoneActionBar, phoneActionBarSpace} from "./phone-action-bar";
import {SiteFooter} from "./site-footer";
import {StakeSection} from "./stake";
import {SiteHeader} from "./site-header";
import {TokenDetails} from "./token-details";
import {TokenNotFound} from "./token-not-found";
import {TradeSection} from "./trade";
import {WalletDrawer} from "./wallet";

function Loading() {
    return (
        <Box {...tsContainer} py={{base: "72px", md: "120px"}} data-testid="token-site-loading">
            <Skeleton height="320px" borderRadius="16px"/>
        </Box>
    );
}

/**
 * The token's standalone site (`/token?denom=…`), themed by its on-chain brand kit and free of
 * BeeZee chrome (Business Logic R1–R3). Only factory denoms get a site.
 */
export function TokenSite({denom}: { denom: string }) {
    const {asset, isLoading} = useAsset(denom);

    // A resolved non-factory denom (BZE, IBC) exists in the assets map but has no site.
    const resolved = asset && isFactoryDenom(asset.denom) ? asset : undefined;
    const kit = useTokenBrandKit(resolved?.denom);
    const {pools} = useLiquidityPools();
    const {opportunities} = useEarnOpportunities(resolved?.denom);
    // Undefined until the holders pool has loaded; the first Earn card is featured only without one.
    const [hasHoldersPool, setHasHoldersPool] = useState<boolean>();
    // Undefined until the fixed-term programs have loaded: whether one staking T still runs.
    const [hasRunningPrograms, setHasRunningPrograms] = useState<boolean>();

    // A known token renders at once, even while balances reload; "not found" waits for the assets.
    if ((!resolved && isLoading) || (resolved && !kit)) {
        return <TokenSiteTheme kit={DEFAULT_DENOM_BRANDING}><Loading/></TokenSiteTheme>;
    }

    if (!resolved || !kit) {
        return <TokenNotFound/>;
    }

    // Stake, Burn and Activity always exist (R5, R10), Earn while something pays T (R7), Trade while T sits in a pool (R8).
    const sections = siteSections({
        denom: resolved.denom,
        hasEarn: opportunities.length > 0,
        hasTrade: isTradable(resolved.denom, pools),
        page: "main",
    });
    // "Stake T" in the hero and the phone bar only once there is something to stake in.
    const hasStake = canStake({hasPool: hasHoldersPool, hasPrograms: hasRunningPrograms});

    return (
        <TokenSiteTheme kit={kit}>
            <TokenFeeModeProvider denom={resolved.denom}>
                <TokenWalletProvider>
                    <Box position="relative" pb={{base: phoneActionBarSpace(), md: "0"}}>
                        <Box
                            aria-hidden="true"
                            data-testid="token-site-glow"
                            position="absolute"
                            insetX="0"
                            top="0"
                            h={{base: "520px", md: "760px"}}
                            bgImage={ts.glow}
                            pointerEvents="none"
                        />
                        <SiteHeader asset={resolved} sections={sections}/>
                        <chakra.main position="relative">
                            <Hero asset={resolved} hasStake={hasStake}/>
                            <KeyNumbers denom={resolved.denom}/>
                            <StakeSection
                                asset={resolved}
                                hasPool={hasHoldersPool}
                                hasPrograms={hasRunningPrograms}
                                onPoolKnown={setHasHoldersPool}
                                onProgramsKnown={setHasRunningPrograms}
                            />
                            <EarnSection asset={resolved} opportunities={opportunities} featureFirst={hasHoldersPool === false}/>
                            <TradeSection asset={resolved}/>
                            <BurnSection asset={resolved} raffle={<BurnRaffle asset={resolved}/>}/>
                            <ActivitySnippet asset={resolved}/>
                            <TokenDetails asset={resolved}/>
                        </chakra.main>
                        <SiteFooter asset={resolved}/>
                        <PhoneActionBar asset={resolved} hasStake={hasStake}/>
                    </Box>
                    <WalletDrawer asset={resolved}/>
                </TokenWalletProvider>
            </TokenFeeModeProvider>
        </TokenSiteTheme>
    );
}
