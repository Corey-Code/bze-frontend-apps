'use client';

import React from "react";
import {Flex} from "@chakra-ui/react";
import {type Asset, testnetRibbonHeight} from "@bze/bze-ui-kit";

import {useTokenWallet} from "@/hooks/token-site/useTokenWallet";

import {TsButton, TsLinkButton, ts} from "./kit";

// The bar's own height (48 px buttons inside 12 px + 20 px padding and a 1 px border, rounded up).
const BAR_HEIGHT = 96;

/**
 * Height the page leaves free at the bottom on phones so the bar never covers the footer: the
 * bar plus the testnet ribbon under it (none on mainnet).
 */
export function phoneActionBarSpace(): string {
    return `${BAR_HEIGHT + testnetRibbonHeight()}px`;
}

/**
 * Fixed bottom bar on phones (below `md`): "Get T" and, when there is something to stake in,
 * "Stake". On testnet it sits on top of the testnet ribbon instead of under it.
 */
export function PhoneActionBar({asset, hasStake}: { asset: Asset; hasStake: boolean }) {
    const {open} = useTokenWallet();
    const ribbon = testnetRibbonHeight();

    return (
        <Flex
            data-testid="phone-action-bar"
            display={{base: "flex", md: "none"}}
            position="fixed"
            left="0"
            right="0"
            bottom={ribbon > 0 ? `${ribbon}px` : "0"}
            zIndex="sticky"
            gap="10px"
            px="20px"
            pt="12px"
            pb="20px"
            bg={`color-mix(in oklab, ${ts.bg} 92%, transparent)`}
            borderTopWidth="1px"
            borderStyle="solid"
            borderColor={ts.border}
        >
            <TsButton variant="primary" flex="1" minH="48px" onClick={() => open("get")}>Get {asset.ticker}</TsButton>
            {hasStake && <TsLinkButton variant="ghost" flex="1" minH="48px" href="#stake">Stake {asset.ticker}</TsLinkButton>}
        </Flex>
    );
}
