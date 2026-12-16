'use client'

import {useCallback, useEffect, useMemo, useState} from 'react';
import {
    Box,
    Button,
    createListCollection,
    Field,
    HStack,
    Input,
    Portal,
    Select,
    Text,
    VStack,
} from '@chakra-ui/react';
import {useChain} from '@interchain-kit/react';
import {WalletState} from '@interchain-kit/core';
import {TokenLogo} from '../token-logo';
import {hgVariant} from '../../theme/variants';
import {DrawerChosenRow, DrawerKV, DrawerMono, DrawerRoute} from './drawer-kit';
import {
    useWithdrawableBalances,
    type WithdrawableAsset,
    type WithdrawDestinationChain,
} from '../../hooks/useWithdrawableBalances';
import {useBridgeTransfer} from '../../hooks/useBridgeTransfer';
import {useMaxSpendable} from '../../hooks/useMaxSpendable';
import {useCanAffordTx} from '../../hooks/useCanAffordTx';
import {sanitizeNumberInput} from '../../utils/number';
import {amountToUAmount, prettyAmount, uAmountToBigNumberAmount} from '../../utils/amount';
import {networkFeeText} from '../../utils/network_fee';
import {formatDuration} from '../../utils/cross_chain';
import {getChainName} from '../../constants/chain';
import {MaxInputGroup} from '../max-input-group';
import {useIbcRouteStatus} from '../../hooks/useIbcRouteStatus';
import {RouteStoppedNotice} from './route-stopped-notice';
import {usePausedMessages} from '../../hooks/usePausedMessages';
import {PausedActionNotice} from '../paused-action-notice';
import {useRouteLimit} from '../../hooks/useRouteLimit';
import {RouteLimitLine, routeLimitError} from './route-limit';
import {clearRateLimitCache} from '../../query/rate_limit';

const toUAmountBigInt = (amount: string, decimals: number): bigint => {
    const u = amountToUAmount(amount, decimals);
    return /^\d+$/.test(u) ? BigInt(u) : BigInt(0);
}

/**
 * Withdraw flow: send an asset from BeeZee to another chain.
 *
 * Rules:
 *   • The picker shows every non-LP balance with amount > 0.
 *   • IBC vouchers lock the destination to their origin (the direct
 *     counterparty from the IBC trace). Prevents footguns like redirecting
 *     an AtomOne voucher to Osmosis.
 *   • BZE-native + factory tokens can go anywhere BZE has an IBC channel.
 *     Osmosis is pre-selected as default.
 */
export const WithdrawForm = () => {
    const [selectedAsset, setSelectedAsset] = useState<WithdrawableAsset | undefined>();
    const [selectedDestination, setSelectedDestination] = useState<WithdrawDestinationChain | undefined>();
    const [amount, setAmount] = useState('');
    const [amountError, setAmountError] = useState('');

    const {assets: withdrawableAssets, isLoading: isLoadingAssets} = useWithdrawableBalances();
    const {isChannelClosed, isDenomBlocked, refresh: refreshRouteStatus} = useIbcRouteStatus();

    // ─── Asset picker collection ───────────────────────────────────────────
    const assetsCollection = useMemo(() => {
        return createListCollection({
            items: withdrawableAssets.map(wa => ({
                label: wa.balance.ticker,
                value: wa.balance.denom,
                logo: wa.balance.logo,
                displayName: wa.balance.name,
                displayAmount: prettyAmount(uAmountToBigNumberAmount(wa.balance.amount, wa.balance.decimals)),
            })),
        });
    }, [withdrawableAssets]);

    // ─── Destination picker collection (only for open-destination assets) ──
    const destinationsCollection = useMemo(() => {
        type DestinationItem = { label: string; value: string; logo: string; stopped: boolean };
        if (!selectedAsset || selectedAsset.isDestinationLocked) {
            return createListCollection<DestinationItem>({items: []});
        }
        return createListCollection<DestinationItem>({
            items: selectedAsset.destinations.map(d => ({
                label: d.displayName,
                value: d.chainName,
                logo: d.logo,
                stopped: isChannelClosed(d.bzeSideChannelId),
            })),
        });
    }, [selectedAsset, isChannelClosed]);

    // Auto-set destination when the asset changes
    useEffect(() => {
        if (!selectedAsset) {
            setSelectedDestination(undefined);
            return;
        }
        setSelectedDestination(selectedAsset.defaultDestination);
    }, [selectedAsset]);

    // ─── Counterparty wallet ───────────────────────────────────────────────
    const destChainName = selectedDestination?.chainName ?? getChainName();
    const {
        status: destWalletStatus,
        connect: openWalletPicker,
        wallet: destWallet,
    } = useChain(destChainName);

    const handleConnectDest = useCallback(async () => {
        const ws: any = destWallet;
        if (ws && typeof ws.connect === 'function') {
            try {
                await ws.connect();
                return;
            } catch (e) {
                console.error('[bridge] dest connect failed:', e);
            }
        }
        openWalletPicker();
    }, [destWallet, openWalletPicker]);

    // ─── Transfer ──────────────────────────────────────────────────────────
    // Simple IBC route preview — same shape as deposit, just echoes the
    // amount back with ~30s and no fee.
    const routePreview = useMemo(() => {
        if (!selectedAsset || !amount || parseFloat(amount) <= 0) return undefined;
        return {
            estimatedOutput: amount,
            estimatedOutputTicker: selectedAsset.balance.ticker,
            estimatedDurationSeconds: 30,
            fees: [] as { amount: string; ticker: string; usdValue?: string }[],
            txsRequired: 1,
            mechanism: 'ibc' as const,
            warning: undefined,
            rawRoute: undefined,
        };
    }, [selectedAsset, amount]);

    const {executeTransfer, isExecuting, progressMessage} = useBridgeTransfer({
        direction: 'withdraw',
        asset: selectedAsset,
        destination: selectedDestination,
        amount,
        routePreview,
    });

    // ─── Withdraw-side source balance (already known — it's a BZE balance) ─
    const sourceBalance = useMemo(() => {
        if (!selectedAsset) return undefined;
        return {
            display: uAmountToBigNumberAmount(selectedAsset.balance.amount, selectedAsset.balance.decimals),
            decimals: selectedAsset.balance.decimals,
            status: 'ready' as const,
        };
    }, [selectedAsset]);

    // The IBC transfer is signed on BeeZee, so its gas fee comes out of the BZE-side balance:
    // MAX leaves it behind when withdrawing the fee token, and the form refuses amounts that
    // would leave no room for it.
    const maxSpendable = useMaxSpendable(selectedAsset?.balance.denom ?? '', 'ibc-transfer');
    const affordability = useCanAffordTx({
        spec: selectedAsset && amount !== '' ? 'ibc-transfer' : undefined,
        spend: selectedAsset && amount !== ''
            ? {denom: selectedAsset.balance.denom, amount: amountToUAmount(amount, selectedAsset.balance.decimals)}
            : undefined,
    });

    // Daily IBC limit on this route (v8.3.0); the chain refuses a send over what is left.
    const [limitRefresh, setLimitRefresh] = useState(0);
    const routeLimit = useRouteLimit(selectedDestination?.bzeSideChannelId, selectedAsset?.balance.denom, 'send', limitRefresh);
    const limitError = selectedAsset && selectedDestination
        ? routeLimitError(routeLimit, toUAmountBigInt(amount, selectedAsset.balance.decimals), selectedAsset.balance.decimals, selectedAsset.balance.ticker, 'send')
        : '';
    const amountErrorText = amountError !== '' ? amountError : (limitError !== '' ? limitError : (amount !== '' ? affordability.message : ''));

    // Guardian stops (v8.3.0). The balance stays visible; only the transfer is refused.
    const denomBlocked = !!selectedAsset && isDenomBlocked(selectedAsset.balance.denom);
    const channelClosed = !!selectedDestination && isChannelClosed(selectedDestination.bzeSideChannelId);
    // x/circuit: the withdrawal is a MsgTransfer signed on BZE (a deposit is signed on the other chain).
    const {isPaused: transferPaused} = usePausedMessages(['/ibc.applications.transfer.v1.MsgTransfer']);

    const canExecute = useMemo(() => {
        return selectedAsset
            && selectedDestination
            && !denomBlocked
            && !channelClosed
            && !transferPaused
            && amount !== ''
            && amountError === ''
            && limitError === ''
            && affordability.canAfford
            && !isExecuting
            && destWalletStatus === WalletState.Connected
            && sourceBalance
            && sourceBalance.display.isGreaterThan(0);
    }, [selectedAsset, selectedDestination, denomBlocked, channelClosed, transferPaused, amount, amountError, limitError, affordability.canAfford, isExecuting, destWalletStatus, sourceBalance]);

    const handleExecute = useCallback(async () => {
        // Last look before signing: the guardian may have stopped the route while the form was open.
        // The refresh also updates the notice; nothing is signed when the route is stopped now.
        const fresh = await refreshRouteStatus();
        if (selectedAsset && (fresh.isDenomBlocked(selectedAsset.balance.denom) || fresh.isChannelClosed(selectedDestination?.bzeSideChannelId))) return;

        const success = await executeTransfer();
        if (success) {
            clearRateLimitCache();
            setLimitRefresh(n => n + 1);
            setAmount('');
            setSelectedAsset(undefined);
            setSelectedDestination(undefined);
        }
    }, [executeTransfer, refreshRouteStatus, selectedAsset, selectedDestination]);

    // ─── Callbacks ─────────────────────────────────────────────────────────
    const onAssetChange = useCallback((denom: string) => {
        if (!denom) return;
        const asset = withdrawableAssets.find(a => a.balance.denom === denom);
        setSelectedAsset(asset);
        setAmount('');
        setAmountError('');
    }, [withdrawableAssets]);

    const onDestinationChange = useCallback((chainName: string) => {
        if (!chainName || !selectedAsset) return;
        const dest = selectedAsset.destinations.find(d => d.chainName === chainName);
        setSelectedDestination(dest);
    }, [selectedAsset]);

    const onAmountChange = useCallback((value: string) => {
        setAmount(sanitizeNumberInput(value, selectedAsset?.balance.decimals));
        setAmountError('');
    }, [selectedAsset?.balance.decimals]);

    const setMaxAmount = useCallback(() => {
        if (!sourceBalance) return;
        setAmount(maxSpendable.inputValue);
        setAmountError('');
    }, [sourceBalance, maxSpendable.inputValue]);

    const validateAmount = useCallback(() => {
        if (!amount || !sourceBalance) return;
        if (sourceBalance.display.isLessThan(amount)) {
            setAmountError('Insufficient balance');
        }
    }, [amount, sourceBalance]);

    const destDisplayName = selectedDestination?.displayName ?? '';

    return (
        <VStack gap="14px" align="stretch">
            <Text fontSize="14px" color="fg.muted">
                Send assets from BeeZee to other networks
            </Text>

            {/* Empty state */}
            {!isLoadingAssets && withdrawableAssets.length === 0 && (
                <Box px="12px" py="10px" bg="hg.inset" borderRadius="14px">
                    <Text fontSize="14px" color="fg.muted">
                        You don&apos;t have any assets that can be sent to another chain right now.
                    </Text>
                </Box>
            )}

            {/* Asset picker — shows user's BZE balances (non-LP, non-zero) */}
            {withdrawableAssets.length > 0 && (
                <Box>
                    <Select.Root
                        collection={assetsCollection}
                        size="sm"
                        value={selectedAsset ? [selectedAsset.balance.denom] : []}
                        onValueChange={(details) => onAssetChange(details.value[0] || '')}
                    >
                        <Select.Label>Asset</Select.Label>
                        <Select.HiddenSelect/>
                        <Select.Control>
                            <Select.Trigger>
                                <Select.ValueText placeholder="Select asset to send"/>
                            </Select.Trigger>
                            <Select.IndicatorGroup>
                                <Select.Indicator/>
                            </Select.IndicatorGroup>
                        </Select.Control>
                        <Portal>
                            <Select.Positioner>
                                <Select.Content>
                                    {assetsCollection.items.map((item) => (
                                        <Select.Item key={item.value} item={item}>
                                            <HStack gap="2" w="full" justify="space-between">
                                                <HStack gap="2">
                                                    <TokenLogo src={item.logo} symbol={item.label} size="16px"/>
                                                    <Text>{item.label}</Text>
                                                </HStack>
                                                <Text fontSize="xs" color="fg.muted" fontFamily="mono">
                                                    {(item as any).displayAmount}
                                                </Text>
                                            </HStack>
                                            <Select.ItemIndicator/>
                                        </Select.Item>
                                    ))}
                                </Select.Content>
                            </Select.Positioner>
                        </Portal>
                    </Select.Root>
                </Box>
            )}

            {/* Destination — locked for IBC vouchers, picker for native/factory */}
            {selectedAsset && selectedAsset.isDestinationLocked && selectedDestination && (
                <DrawerChosenRow label="Destination">
                    <TokenLogo src={selectedDestination.logo} symbol={destDisplayName} size="18px"/>
                    {destDisplayName}
                </DrawerChosenRow>
            )}

            {selectedAsset && !selectedAsset.isDestinationLocked && (
                <Box>
                    <Select.Root
                        collection={destinationsCollection}
                        size="sm"
                        value={selectedDestination ? [selectedDestination.chainName] : []}
                        onValueChange={(details) => onDestinationChange(details.value[0] || '')}
                    >
                        <Select.Label>Destination</Select.Label>
                        <Select.HiddenSelect/>
                        <Select.Control>
                            <Select.Trigger>
                                <Select.ValueText placeholder="Select destination"/>
                            </Select.Trigger>
                            <Select.IndicatorGroup>
                                <Select.Indicator/>
                            </Select.IndicatorGroup>
                        </Select.Control>
                        <Portal>
                            <Select.Positioner>
                                <Select.Content>
                                    {destinationsCollection.items.map((item) => (
                                        <Select.Item key={item.value} item={item}>
                                            <HStack gap="2">
                                                <TokenLogo src={item.logo} symbol={item.label} size="16px"/>
                                                <Text>{item.label}</Text>
                                                {item.stopped && <Text fontSize="xs" color="hg.warning.text">stopped</Text>}
                                            </HStack>
                                            <Select.ItemIndicator/>
                                        </Select.Item>
                                    ))}
                                </Select.Content>
                            </Select.Positioner>
                        </Portal>
                    </Select.Root>
                </Box>
            )}

            <RouteStoppedNotice denomBlocked={denomBlocked} channelClosed={channelClosed}/>
            {transferPaused && <PausedActionNotice/>}

            {/* Transfer direction label */}
            {selectedAsset && selectedDestination && (
                <Text fontSize="13px" color="hg.text.faint">
                    From BeeZee → {destDisplayName}
                </Text>
            )}

            {/* Amount input */}
            {selectedAsset && selectedDestination && (
                <Box>
                    <Field.Root invalid={amountErrorText !== ''}>
                        <Field.Label>Amount to send</Field.Label>
                        <MaxInputGroup w="full" onMax={setMaxAmount}>
                            <Input
                                size="sm"
                                fontFamily="mono"
                                placeholder="0.00"
                                value={amount}
                                onChange={(e) => onAmountChange(e.target.value)}
                                onBlur={validateAmount}
                            />
                        </MaxInputGroup>
                        <Field.ErrorText>{amountErrorText}</Field.ErrorText>
                        {maxSpendable.isReserving && amountErrorText === '' && (
                            <Field.HelperText>
                                Max leaves room for the network fee: {networkFeeText({amount: prettyAmount(maxSpendable.gasFee.displayAmount), ticker: maxSpendable.gasFee.ticker})}.
                            </Field.HelperText>
                        )}
                    </Field.Root>

                    {!denomBlocked && !channelClosed && (
                        <RouteLimitLine limit={routeLimit} decimals={selectedAsset.balance.decimals} ticker={selectedAsset.balance.ticker} direction="send"/>
                    )}

                    {sourceBalance && (
                        <HStack justify="space-between" mt="6px" fontSize="12px">
                            <Text color="hg.text.faint">Available on BeeZee</Text>
                            <Text fontSize="xs" fontFamily="mono">
                                {prettyAmount(sourceBalance.display)} {selectedAsset.balance.ticker}
                            </Text>
                        </HStack>
                    )}
                </Box>
            )}

            {/* Route preview */}
            {routePreview && amount && (
                <DrawerRoute>
                    <DrawerKV label="Recipient gets" size={14}><DrawerMono size={14}><b>{routePreview.estimatedOutput} {routePreview.estimatedOutputTicker}</b></DrawerMono></DrawerKV>
                    <DrawerKV label="Estimated time" size={12}>{formatDuration(routePreview.estimatedDurationSeconds)}</DrawerKV>
                </DrawerRoute>
            )}

            {/* Wallet connect prompt */}
            {selectedDestination && destWalletStatus !== WalletState.Connected && (
                <VStack gap="10px" align="stretch">
                    <Text fontSize="14px" color="fg.muted" textAlign="center">
                        Connect your wallet on {destDisplayName} to receive funds
                    </Text>
                    <Button size="lg" w="full" variant={hgVariant('primary')} onClick={handleConnectDest}>
                        Connect to {destDisplayName}
                    </Button>
                </VStack>
            )}

            {/* Execute */}
            <Button
                size="lg"
                w="full"
                variant={hgVariant('primary')}
                disabled={!canExecute}
                loading={isExecuting}
                loadingText={progressMessage || "Transferring..."}
                onClick={handleExecute}
            >
                Transfer
            </Button>
        </VStack>
    );
};
