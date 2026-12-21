'use client';

import React, {useState} from "react";
import {chakra, Flex} from "@chakra-ui/react";
import {
    type Asset,
    type TxKind,
    type TxKindSpec,
    type TxSpec,
    uAmountToBigNumberAmount,
    useAssets,
    useAssetsContext,
    useBZETx,
    useCanAffordTx,
    usePausedMessages,
    PausedActionNotice,
} from "@bze/bze-ui-kit";

import {claimAllMessages, type TokenWalletPositions, walletAmount} from "@/lib/token-site/wallet";

import {TsButton, TsCard, ts} from "../kit";

const sourcesLabel = (positions: TokenWalletPositions) => {
    const programs = positions.claimProgramIds.length;
    const parts = [
        ...(positions.claimHoldersPool ? ["pool"] : []),
        ...(programs > 0 ? [`${programs} program${programs === 1 ? "" : "s"}`] : []),
    ];

    return parts.join(" + ");
};

/** The gas spec of the messages `claimAllMessages` sends; undefined when there is nothing to claim. */
const claimAllSpec = (claimHoldersPool: boolean, programs: number): TxSpec | undefined => {
    const spec: Array<TxKind | TxKindSpec> = [];
    if (claimHoldersPool) spec.push("claim-denom-rewards");
    if (programs > 0) spec.push({kind: "claim-staking-reward", count: programs});

    return spec.length > 0 ? spec : undefined;
};

interface RewardsReadyProps {
    asset: Asset;
    address: string;
    positions: TokenWalletPositions;
    /** Reloads the holders pool and the programs once a claim lands. */
    onClaimed: () => Promise<void>;
}

/**
 * Rewards ready to claim from T's holders pool and the programs staking T, and "Claim all": one
 * transaction with only the claims that pay something. Hidden when nothing is pending.
 */
export function RewardsReady({asset, address, positions, onClaimed}: RewardsReadyProps) {
    const {denomTicker, denomDecimals} = useAssets();
    const {updateBalances} = useAssetsContext();
    const {tx, progressTrack} = useBZETx();
    const [isSubmitting, setIsSubmitting] = useState(false);

    const msgs = claimAllMessages(address, asset.denom, positions);
    const {isPaused} = usePausedMessages([...new Set(msgs.map((msg) => msg.typeUrl))]);
    // Claims only cost gas: no spend, no module fee. The hook keys its estimate on the spec's
    // content, so a fresh array each render does not re-estimate.
    const afford = useCanAffordTx({spec: claimAllSpec(positions.claimHoldersPool, positions.claimProgramIds.length)});
    if (msgs.length === 0) return null;

    // While balances or the gas estimate load the button is only disabled, never "can't afford".
    const feeProblem = !afford.isLoading && !afford.canAfford ? afford.message : "";

    const claim = async () => {
        setIsSubmitting(true);
        try {
            if (await tx(msgs)) {
                updateBalances();
                await onClaimed();
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    const coins = positions.pending
        .map((coin) => `${walletAmount(uAmountToBigNumberAmount(coin.amount, denomDecimals(coin.denom)))} ${denomTicker(coin.denom)}`)
        .join(" · ");

    return (
        <TsCard as="section" aria-label="Rewards ready" px="16px" py="14px" borderRadius="14px">
            <Flex align="center" justify="space-between" gap="12px" wrap="wrap">
                <Flex direction="column" gap="2px" minW="0" flex="1 1 160px">
                    <chakra.span color={ts.muted} fontSize="13px">Rewards ready · {sourcesLabel(positions)}</chakra.span>
                    <chakra.span data-testid="wallet-rewards" fontWeight={600} fontVariantNumeric="tabular-nums" overflowWrap="anywhere">
                        {coins}
                    </chakra.span>
                </Flex>
                <TsButton variant="primary" onClick={claim} disabled={isSubmitting || isPaused || afford.isLoading || !afford.canAfford}>
                    {isSubmitting ? (progressTrack || "Waiting for signature…") : "Claim all"}
                </TsButton>
            </Flex>
            {feeProblem && (
                <chakra.p role="alert" data-testid="wallet-rewards-fee" mt="8px" color={ts.danger} fontSize="13px">{feeProblem}</chakra.p>
            )}
            {isPaused && <PausedActionNotice />}
        </TsCard>
    );
}
