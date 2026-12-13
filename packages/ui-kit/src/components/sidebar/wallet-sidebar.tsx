'use client'
import "@interchain-kit/react/styles.css";
import {useChain} from "@interchain-kit/react";
import {
    Badge,
    Box,
    Button,
    chakra,
    createListCollection,
    Field,
    Flex,
    HStack,
    IconButton,
    Image,
    Input,
    Portal,
    Select,
    Text,
    Textarea,
    VStack,
} from '@chakra-ui/react'
import {LuArrowRightLeft, LuCheck, LuChevronDown, LuChevronUp, LuCircleArrowUp, LuCopy, LuPower, LuSend} from 'react-icons/lu'
import {useCallback, useEffect, useMemo, useState} from 'react'
import {getChainName, getExplorerAccountURL} from "../../constants/chain";
import {AppLink} from "../app-identity/app-button";
import {WalletState} from "@interchain-kit/core";
import {stringTruncateFromCenter} from "../../utils/strings";
import {useBalances} from "../../hooks/useBalances";
import type {AssetBalance} from "../../hooks/useBalances";
import {useAssetPrice} from "../../hooks/usePrices";
import {useAsset} from "../../hooks/useAssets";
import {isIbcDenom, isLpDenom} from "../../utils/denom";

import {amountToUAmount, prettyAmount, uAmountToBigNumberAmount} from "../../utils/amount";
import {getChainNativeAssetDenom} from "../../constants/assets";
import {sanitizeNumberInput} from "../../utils/number";
import {validateBZEBech32Address} from "../../utils/address";
import BigNumber from "bignumber.js";
import {useToast} from "../../hooks/useToast";
import {useSDKTx} from "../../hooks/useTx";
import {useMaxSpendable} from "../../hooks/useMaxSpendable";
import {useCanAffordTx} from "../../hooks/useCanAffordTx";
import {cosmos} from "@bze/bzejs";
import {shortNumberFormat} from "../../utils/formatter";
import {HighlightText} from "../highlight";
import {BridgeForm} from './bridge-form';
import {BuyForm} from './buy-form';
import {PendingTransactions} from './pending-transactions';
import {TxDetailsModal} from './tx-details-modal';
import {useSkipTxTracker} from '../../hooks/useSkipTxTracker';
import {StatusPill, type NoticeStatus} from '../hive-glow/status';
import {hgVariant} from '../../theme/variants';
import {DrawerInset, DrawerMono, DrawerQuickAction, DrawerSectionTitle, DrawerViewHeader} from './drawer-kit';
import {isCrossChainEnabled, isSkipEnabled} from '../../constants/cross_chain';
import {useBridgeAvailability} from '../../hooks/useBridgeAvailability';
import {MaxInputGroup} from '../max-input-group';
import {isBeePocketWallet, walletNameOf} from '../../utils/wallet_sign_mode';

type ViewState = 'balances' | 'send' | 'transfer' | 'buy' | 'txDetails'

interface WalletSidebarContentProps {
    // When set (communities token pages), this denom's balance is pinned at the top of the
    // balances list even when zero, every other balance is collapsed behind an expand control,
    // and the send form preselects it. Unset (dex/burner/staking/index) → today's behaviour.
    featuredDenom?: string
}

interface BalanceItemProps {
    asset: AssetBalance;
    onClick: () => void;
}

const validateAmount = (amount: string, coin: AssetBalance|undefined, onError:(msg: string) => void) => {
    if (!coin) return
    if (amount === "") return

    const amountNumber = BigNumber(amount)
    if (amountNumber.isNaN()) {
        onError('Invalid amount')
        return
    }

    const coinBalance = uAmountToBigNumberAmount(coin.amount, coin.decimals)
    if (coinBalance.isLessThan(amount)) {
        onError('Insufficient balance')
    } else {
        onError('')
    }
}

const BalanceItem = ({asset, onClick}: BalanceItemProps) => {
    const formattedBalanceAmount = useMemo(() => {
        return prettyAmount(uAmountToBigNumberAmount(asset.amount, asset.decimals ?? 0))
    }, [asset.amount, asset.decimals])

    // No price → "—", not "$0". A priced token with a zero balance still shows "$0".
    const {hasPrice} = useAssetPrice(asset.denom)
    const formattedBalanceUSDValue = useMemo(() => {
        return hasPrice ? `$${shortNumberFormat(asset.USDValue)}` : '—'
    }, [asset.USDValue, hasPrice])

    return (
        <Flex
            direction="column"
            gap="6px"
            px="12px"
            py="10px"
            bg="hg.inset"
            borderRadius="12px"
            borderWidth="1px"
            borderColor="hg.hairline"
            _hover={{borderColor: 'app.border'}}
            transition="border-color 0.2s"
            data-testid="balance-row"
            className="group"
        >
            <HStack justify="space-between" gap="8px" minH="26px">
                <HStack gap="8px" minW="0">
                    <Image
                        src={asset.logo}
                        alt={asset.ticker}
                        width="20px"
                        height="20px"
                        borderRadius="full"
                        flex="none"
                    />
                    <chakra.strong fontSize="14px" color="fg">
                        {asset.ticker}
                    </chakra.strong>
                    <Text fontSize="12px" color="hg.text.faint" truncate>
                        {asset.name}
                    </Text>
                    {isIbcDenom(asset.denom) && (
                        <chakra.span fontSize="10px" fontWeight="700" letterSpacing="0.06em" px="6px" py="2px"
                                     borderRadius="6px" color="hg.accent" bg="app.subtle">
                            IBC
                        </chakra.span>
                    )}
                </HStack>
                {/* Always shown on phones (no hover); revealed on hover or keyboard focus from md up. */}
                <Button
                    size="xs"
                    h="26px"
                    variant={hgVariant('secondary')}
                    borderRadius="8px"
                    gap="6px"
                    onClick={onClick}
                    opacity={{base: 1, md: 0}}
                    _groupHover={{opacity: 1}}
                    _groupFocusWithin={{opacity: 1}}
                    transition="opacity 0.15s"
                    data-testid="balance-row-send"
                >
                    <LuSend aria-hidden="true"/>
                    Send
                </Button>
            </HStack>
            <HStack justify="space-between" align="baseline">
                <HighlightText fontSize="14px" fontFamily="mono">
                    {formattedBalanceAmount}
                </HighlightText>
                <HighlightText fontSize="13px" color="hg.text.faint" data-testid="balance-row-usd">
                    {formattedBalanceUSDValue}
                </HighlightText>
            </HStack>
        </Flex>
    )
}

export interface WalletSendFormProps {
    /** The wallet's balances (the coin picker's options). */
    balances: AssetBalance[];
    /** Called after a successful send or on cancel. */
    onClose: () => void;
    /** Ticker to preselect ('' = none). */
    selectedTicker: string;
    /**
     * Recipient to prefill (e.g. a DAO's treasury address); it can still be edited and Cancel
     * brings it back. Omitted, the field starts empty as in the sidebar.
     */
    defaultRecipient?: string;
}

/**
 * The wallet sidebar's "Send Coins" form. Exported on its own so it can be rendered (and
 * tested) outside the sidebar; the sidebar mounts it as `SendForm`.
 */
export const WalletSendForm = ({balances, onClose, selectedTicker, defaultRecipient = ''}: WalletSendFormProps) => {
    // Send form state
    const [isLoading, setIsLoading] = useState(false)
    const [selectedCoin, setSelectedCoin] = useState<AssetBalance|undefined>()

    const [sendAmount, setSendAmount] = useState('')
    const [sendAmountError, setSendAmountError] = useState('')

    const [recipient, setRecipient] = useState(defaultRecipient)
    const [recipientError, setRecipientError] = useState('')

    const [memo, setMemo] = useState('')
    const [memoError, setMemoError] = useState('')

    //other hooks
    const { toast } = useToast()
    const { status, address } = useChain(getChainName());
    const {tx} = useSDKTx(getChainName());
    // MAX leaves the gas fee behind when the sent coin is the one the fee is paid in, and
    // the form refuses amounts that would leave no room for the fee.
    const maxSpendable = useMaxSpendable(selectedCoin?.denom ?? '', 'send');
    const affordability = useCanAffordTx({
        spec: selectedCoin && sendAmount !== '' ? 'send' : undefined,
        spend: selectedCoin && sendAmount !== ''
            ? {denom: selectedCoin.denom, amount: amountToUAmount(sendAmount, selectedCoin.decimals)}
            : undefined,
    });
    const amountErrorText = sendAmountError !== '' ? sendAmountError : (sendAmount !== '' ? affordability.message : '');

    // Create collections for selects
    const coinsCollection = createListCollection({
        items: balances.map(item => ({
            label: `${item.ticker} - ${shortNumberFormat(uAmountToBigNumberAmount(item.amount, item?.decimals ?? 0))}`,
            value: item.ticker,
            logo: item.logo
        }))
    })

    const isValidForm = useMemo(() => {
        return selectedCoin &&
            memoError === "" &&
            recipientError === "" &&
            sendAmountError === "" &&
            affordability.canAfford &&
            sendAmount !== "" &&
            recipient !== ""
    }, [selectedCoin, memoError, recipientError, sendAmountError, affordability.canAfford, sendAmount, recipient])

    const resetSendForm = useCallback(() => {
        setSelectedCoin(undefined)
        setSendAmount('')
        setRecipient(defaultRecipient)
        setMemo('')
    }, [defaultRecipient])

    const handleSend = useCallback(async () => {
        if (!isValidForm) {
            toast.error('Can not send coins!', 'Please check the input data.')
            return
        }

        if (status !== WalletState.Connected) {
            toast.error('Wallet not connected!','Please connect your wallet first.')
            return
        }

        const {send} = cosmos.bank.v1beta1.MessageComposer.withTypeUrl;

        const msg = send({
            fromAddress: address,
            toAddress: recipient,
            amount: [{
                denom: selectedCoin?.denom ?? '',
                amount: amountToUAmount(sendAmount, selectedCoin?.decimals ?? 0)
            }],
        })

        setIsLoading(true)
        await tx([msg], {memo: memo.length > 0 ? memo : undefined});

        // Reset form
        resetSendForm()
        setIsLoading(false)
        onClose()
        //eslint-disable-next-line react-hooks/exhaustive-deps
    }, [address, memo, onClose, recipient, selectedCoin, sendAmount, status])

    const handleCancel = useCallback(() => {
        resetSendForm()
        onClose()
    }, [onClose, resetSendForm])

    const onRecipientChange = useCallback((recipient: string) => {
        setRecipient(recipient)
        if (recipient.length === 0) {
            setRecipientError('')
            return
        }

        const validate = validateBZEBech32Address(recipient)
        if (validate.isValid) {
            setRecipientError('')
        } else {
            setRecipientError(validate.message)
        }
    }, [])

    const onAmountChange = useCallback((amount: string) => {
        setSendAmount(sanitizeNumberInput(amount, selectedCoin?.decimals))
        setSendAmountError('')
    }, [selectedCoin?.decimals])

    const onCoinSelectChange = useCallback((ticker: string) => {
        if (ticker === "") return

        const selectedCoin = balances.find(item => item.ticker === ticker)
        if (selectedCoin) {
            setSelectedCoin(selectedCoin)
            validateAmount(sendAmount, selectedCoin, setSendAmountError)
        }
    }, [sendAmount, balances])

    const setMaxAmount = useCallback(() => {
        if (!selectedCoin) return
        const maxAmount = maxSpendable.inputValue
        onAmountChange(maxAmount)
        validateAmount(maxAmount, selectedCoin, setSendAmountError)
    }, [selectedCoin, maxSpendable.inputValue, onAmountChange])

    const onMemoChange = useCallback((memo: string) => {
        setMemo(memo)
        if (memo.length > 256) {
            setMemoError('Memo must be less than or equal to 256 characters')
        } else {
            setMemoError('')
        }
    }, [])

    useEffect(() => {
        if (selectedTicker !== '') {
            onCoinSelectChange(selectedTicker)
        }
    }, [onCoinSelectChange, selectedTicker])

    return (
        <VStack gap="16px" align="stretch">
            <DrawerViewHeader title="Send Coins" onClose={handleCancel} disabled={isLoading}/>

            <Box>
                <Select.Root
                    collection={coinsCollection}
                    size="sm"
                    value={selectedCoin?.ticker ? [selectedCoin.ticker] : []}
                    onValueChange={(details) => onCoinSelectChange(details.value[0] || '')}
                >
                    <Select.Label>Coin</Select.Label>
                    <Select.HiddenSelect />
                    <Select.Control>
                        <Select.Trigger>
                            <Select.ValueText placeholder="Select coin" />
                        </Select.Trigger>
                        <Select.IndicatorGroup>
                            <Select.Indicator />
                        </Select.IndicatorGroup>
                    </Select.Control>
                    <Portal>
                        <Select.Positioner>
                            <Select.Content>
                                {coinsCollection.items.map((item) => (
                                    <Select.Item key={item.value} item={item}>
                                        <HStack gap="2">
                                            <Image
                                                src={item.logo}
                                                alt={item.value}
                                                width="16px"
                                                height="16px"
                                                borderRadius="full"
                                            />
                                            <Text>{item.label}</Text>
                                        </HStack>
                                        <Select.ItemIndicator />
                                    </Select.Item>
                                ))}
                            </Select.Content>
                        </Select.Positioner>
                    </Portal>
                </Select.Root>

                {selectedCoin && (
                    <DrawerInset mt="6px" px="12px" py="10px">
                        <HStack justify="space-between" fontSize="13px">
                            <Text color="hg.text.faint">
                                Available:
                            </Text>
                            <VStack gap="2px" align="end">
                                <DrawerMono size={14}>
                                    {prettyAmount(uAmountToBigNumberAmount(selectedCoin.amount, selectedCoin.decimals))} {selectedCoin.ticker}
                                </DrawerMono>
                                {selectedCoin.USDValue.gt(0) && (
                                    <Text fontSize="12px" color="hg.text.faint">
                                        ≈ ${shortNumberFormat(selectedCoin.USDValue)}
                                    </Text>
                                )}
                            </VStack>
                        </HStack>
                    </DrawerInset>
                )}
            </Box>

            <Box>
                <Field.Root invalid={amountErrorText !== ""}>
                    <Field.Label>Amount</Field.Label>
                    <MaxInputGroup w="full" maxW="sm" onMax={setMaxAmount} maxDisabled={isLoading}>
                        <Input
                            size="sm"
                            fontFamily="mono"
                            placeholder="Amount to send"
                            value={sendAmount}
                            onChange={(e) => onAmountChange(e.target.value)}
                            onBlur={() => validateAmount(sendAmount, selectedCoin, setSendAmountError)}
                        />
                    </MaxInputGroup>
                    <Field.ErrorText>{amountErrorText}</Field.ErrorText>
                    {maxSpendable.isReserving && amountErrorText === "" && (
                        <Field.HelperText>
                            Max keeps ≈ {prettyAmount(maxSpendable.gasFee.displayAmount)} {maxSpendable.gasFee.ticker} for the network fee.
                        </Field.HelperText>
                    )}
                </Field.Root>
            </Box>
            <Box>
                <Field.Root invalid={recipientError !== ""}>
                    <Field.Label>Recipient Address</Field.Label>
                    <Input
                        size="sm"
                        fontFamily="mono"
                        placeholder="bze...2a1b"
                        value={recipient}
                        onChange={(e) => onRecipientChange(e.target.value)}
                    />
                    <Field.ErrorText>{recipientError}</Field.ErrorText>
                </Field.Root>
            </Box>

            <Box>
                <Field.Root invalid={memoError !== ""}>
                    <Field.Label>Memo
                        <Field.RequiredIndicator
                            fallback={
                                <Badge size="xs" variant={hgVariant('neutral')} borderRadius="hg.pill">
                                    Optional
                                </Badge>
                            }
                        />
                    </Field.Label>
                    <Textarea
                        size="sm"
                        placeholder="Transaction memo"
                        rows={3}
                        value={memo}
                        onChange={(e) => onMemoChange(e.target.value)}
                        resize="none"
                    />
                    <Field.ErrorText>{memoError}</Field.ErrorText>
                </Field.Root>
            </Box>

            <HStack gap="10px">
                <Button
                    size="lg"
                    flex="1"
                    variant={hgVariant('primary')}
                    onClick={handleSend}
                    disabled={!isValidForm || isLoading}
                    loading={isLoading}
                    loadingText={"Sending..."}
                >
                    Send
                </Button>
                <Button
                    size="lg"
                    flex="1"
                    variant={hgVariant('secondary')}
                    onClick={handleCancel}
                    disabled={isLoading}
                >
                    Cancel
                </Button>
            </HStack>
        </VStack>
    )
}

export const WalletSidebarContent = ({ featuredDenom }: WalletSidebarContentProps) => {
    const [viewState, setViewState] = useState<ViewState>('balances')
    const [showAllBalances, setShowAllBalances] = useState(false)
    const [selectedTxId, setSelectedTxId] = useState<string>('')
    // Single tracker instance for the entire sidebar — shared by pending list,
    // tx details view, and buy form via props.
    const txTracker = useSkipTxTracker();
    const [isDisconnecting, setIsDisconnecting] = useState(false)
    const [showCopiedTooltip, setShowCopiedTooltip] = useState(false)
    const [clickedBalance, setClickedBalance] = useState('')
    const crossChainEnabled = useMemo(() => isCrossChainEnabled(), []);
    const {isAvailable: bridgeAvailable} = useBridgeAvailability();
    const skipEnabled = useMemo(() => isSkipEnabled(), []);

    const {
        status,
        username,
        address,
        disconnect,
        connect,
        wallet,
    } = useChain(getChainName());
    const {assetsBalances, isLoading: assetsLoading} = useBalances();
    // BeePocket serves BeeZee only: the flows that sign or read on another chain are not offered.
    const beeZeeOnly = isBeePocketWallet(walletNameOf(wallet));
    const showBridge = bridgeAvailable && !beeZeeOnly;
    const showBuy = skipEnabled && !beeZeeOnly;

    const handleConnect = useCallback(() => {
        connect();
    }, [connect]);

    const balancesWithoutLps = useMemo(() => {
        if (assetsLoading) return [];

        return assetsBalances.filter(asset => !isLpDenom(asset.denom))
    }, [assetsLoading, assetsBalances])

    const nativeDenom = getChainNativeAssetDenom()
    const sortedBalances = useMemo(() => {
        return balancesWithoutLps.sort((a, b) => {
            // 1. Native denom always first
            if (a.denom === nativeDenom) return -1;
            if (b.denom === nativeDenom) return 1;

            // 2. Verified vs non-verified
            if (a.verified && !b.verified) return -1;
            if (!a.verified && b.verified) return 1;

            // 3. Positive balances vs zero balances
            const aHasBalance = a.amount.gt(0);
            const bHasBalance = b.amount.gt(0);

            if (aHasBalance && !bHasBalance) return -1;
            if (!aHasBalance && bHasBalance) return 1;

            // 4. If both have positive balances, sort by USD amount descending
            if (aHasBalance && bHasBalance) {
                return a.USDValue.gt(b.USDValue) ? -1 : 1;
            }

            // 5. For remaining items (both zero balance), maintain stable sort
            return 0;
        })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [balancesWithoutLps])

    // Token-first wallet (Business Logic §7): on a token page the page token is always pinned
    // on top — even at zero balance — so we may have to synthesize a zero AssetBalance from the
    // asset metadata when the user holds none of it. featuredDenom is "" for every other app.
    const {asset: featuredAsset} = useAsset(featuredDenom ?? "")
    const featuredBalance = useMemo<AssetBalance | undefined>(() => {
        if (!featuredDenom) return undefined;

        const held = balancesWithoutLps.find(bal => bal.denom === featuredDenom)
        if (held) return held;

        if (featuredAsset) {
            return {...featuredAsset, amount: BigNumber(0), USDValue: BigNumber(0)}
        }

        return undefined;
    }, [featuredDenom, balancesWithoutLps, featuredAsset])

    // Everything except the featured token, in the standard order, revealed by the expand control.
    const otherBalances = useMemo(() => {
        if (!featuredDenom) return sortedBalances;

        return sortedBalances.filter(bal => bal.denom !== featuredDenom)
    }, [featuredDenom, sortedBalances])

    // The send form must be able to preselect the featured token even when the user holds none of
    // it, so make sure a synthesized zero balance is selectable there.
    const sendBalances = useMemo(() => {
        if (featuredBalance && !sortedBalances.some(bal => bal.denom === featuredBalance.denom)) {
            return [featuredBalance, ...sortedBalances]
        }

        return sortedBalances;
    }, [featuredBalance, sortedBalances])

    const walletAddress = useMemo(() => stringTruncateFromCenter(address ?? "", 16), [address])

    // A finished Latest Buy leaves after a minute; if its details are open, go back to the balances.
    const selectedTxGone = viewState === 'txDetails' && !txTracker.transactions.some(t => t.id === selectedTxId)
    useEffect(() => {
        if (selectedTxGone) setViewState('balances')
    }, [selectedTxGone])

    const handleCopyAddress = () => {
        navigator.clipboard.writeText(address)
        setShowCopiedTooltip(true)
        setTimeout(() => setShowCopiedTooltip(false), 2000)
    }

    const handleCancel = useCallback(() => {
        setViewState('balances')
        setClickedBalance('')
    }, [])

    const onBalanceClick = useCallback((ticker: string) => {
        setClickedBalance(ticker)
        setViewState('send')
    }, [])

    const handleDisconnectAll = useCallback(async () => {
        setIsDisconnecting(true)
        try {
            console.log('Disconnected from all chains')
        } catch (error) {
            console.error('Error disconnecting:', error)
        } finally {
            disconnect()
            setIsDisconnecting(false)
        }
    }, [disconnect])

    const renderQuickActions = () => (
        <VStack gap="8px" w="full" align="stretch">
            <HStack gap="8px" w="full">
                <DrawerQuickAction icon={<LuSend/>} onClick={() => setViewState('send')} disabled={assetsLoading}>
                    Send
                </DrawerQuickAction>
                {showBridge && (
                    <DrawerQuickAction icon={<LuArrowRightLeft/>} onClick={() => setViewState('transfer')}>
                        Deposit / Withdraw
                    </DrawerQuickAction>
                )}
            </HStack>
            {showBuy && (
                <HStack w="full">
                    <DrawerQuickAction icon={<LuCircleArrowUp/>} onClick={() => setViewState('buy')}>
                        Buy BZE
                    </DrawerQuickAction>
                </HStack>
            )}
            {beeZeeOnly && (bridgeAvailable || skipEnabled) && (
                <Text fontSize="12px" color="fg.muted" data-testid="wallet-beezee-only">
                    BeePocket supports BeeZee only. Use another wallet to deposit, withdraw or buy BZE from other networks.
                </Text>
            )}
        </VStack>
    )

    const renderBalancesView = () => (
        <VStack gap="22px" align="stretch">
            {/* Token Balances Section */}
            <VStack gap="8px" align="stretch">
                <DrawerSectionTitle>Balances</DrawerSectionTitle>
                {featuredDenom ? (
                    <>
                        {featuredBalance && (
                            <BalanceItem
                                key={featuredBalance.denom}
                                asset={featuredBalance}
                                onClick={() => onBalanceClick(featuredBalance.ticker)}
                            />
                        )}
                        {otherBalances.length > 0 && (
                            <>
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    color="hg.link"
                                    onClick={() => setShowAllBalances(prev => !prev)}
                                >
                                    {showAllBalances ? <LuChevronUp /> : <LuChevronDown />}
                                    {showAllBalances ? 'Hide other balances' : `Show all balances (${otherBalances.length})`}
                                </Button>
                                {showAllBalances && otherBalances.map((bal) => (
                                    <BalanceItem key={bal.denom} asset={bal} onClick={() => onBalanceClick(bal.ticker)}/>
                                ))}
                            </>
                        )}
                    </>
                ) : (
                    sortedBalances.map((bal) => (
                        <BalanceItem key={bal.denom} asset={bal} onClick={() => onBalanceClick(bal.ticker)}/>
                    ))
                )}
            </VStack>

            {/* Disconnect Button */}
            <Button
                size="md"
                width="full"
                variant={hgVariant('danger')}
                onClick={handleDisconnectAll}
                loading={isDisconnecting}
                loadingText={"Disconnecting..."}
            >
                <LuPower/>
                Disconnect Wallet
            </Button>
        </VStack>
    )

    // The pill prints the wallet state as the wallet library names it; only its tone is ours.
    const statusTone = useMemo<NoticeStatus | 'neutral'>(() => {
        switch (status) {
            case WalletState.Connected:
                return 'success'
            case WalletState.Connecting:
                return 'warning'
            case WalletState.Disconnected:
                return 'danger'
            default:
                return 'neutral'
        }
    }, [status])

    return (
        <VStack gap="22px" align="stretch">
            {/* Wallet Status - Always at top */}
            <VStack gap="12px" align="stretch">
                <HStack justify="space-between">
                    <Text fontSize="13px" fontWeight="600" color="hg.text.secondary">
                        Wallet Status
                    </Text>
                    <StatusPill tone={statusTone} live={status === WalletState.Connecting}>
                        {status}
                    </StatusPill>
                </HStack>
                {status === WalletState.Connected &&
                    <DrawerInset gap="2px" pt="12px" pb="8px" pl="14px" pr="12px" data-testid="wallet-address-card">
                        <Text fontSize="12px" color="hg.text.faint">
                            {username ?? "Address"}
                        </Text>
                        <HStack justify="space-between" gap="8px">
                            <DrawerMono size={14}>
                                {walletAddress}
                            </DrawerMono>
                            {showCopiedTooltip ? (
                                <HStack as="span" role="status" gap="4px" h="32px" px="6px" fontSize="12px" fontWeight="600" color="hg.success.text">
                                    <LuCheck size="14"/>
                                    Copied!
                                </HStack>
                            ) : (
                                <IconButton aria-label="Copy address" size="sm" variant="ghost" color="hg.text.muted" onClick={handleCopyAddress}>
                                    <LuCopy />
                                </IconButton>
                            )}
                        </HStack>
                        <HStack justify="center" mt="6px" pt="6px" borderTopWidth="1px" borderColor="hg.divider">
                            <AppLink app="explorer" href={getExplorerAccountURL(address)}>Explorer</AppLink>
                        </HStack>
                    </DrawerInset>
                }
                {status !== WalletState.Connected &&
                    <Button
                        size="lg"
                        variant={hgVariant('primary')}
                        w="full"
                        onClick={handleConnect}
                    >
                        Connect Wallet
                    </Button>
                }
            </VStack>

            {/* Quick Actions + Content */}
            {status === WalletState.Connected && viewState === 'balances' && renderQuickActions()}
            {status === WalletState.Connected && viewState === 'balances' && txTracker.transactions.length > 0 && (
                <PendingTransactions
                    transactions={txTracker.transactions}
                    onDismiss={txTracker.dismissTransaction}
                    onSelect={(tx) => { setSelectedTxId(tx.id); setViewState('txDetails'); }}
                />
            )}
            {status === WalletState.Connected && viewState === 'balances' && renderBalancesView()}
            {status === WalletState.Connected && viewState === 'send' && <WalletSendForm balances={sendBalances} onClose={handleCancel} selectedTicker={clickedBalance !== '' ? clickedBalance : (featuredBalance?.ticker ?? '')}/>}
            {status === WalletState.Connected && crossChainEnabled && !beeZeeOnly && viewState === 'transfer' && <BridgeForm onClose={() => setViewState('balances')} />}
            {status === WalletState.Connected && showBuy && viewState === 'buy' && <BuyForm onClose={() => setViewState('balances')} addTransaction={txTracker.addTransaction} />}
            {status === WalletState.Connected && viewState === 'txDetails' && selectedTxId && (() => {
                const tx = txTracker.transactions.find(t => t.id === selectedTxId);
                if (!tx) return null;
                return <TxDetailsModal tx={tx} onClose={() => setViewState('balances')}/>;
            })()}
        </VStack>
    )
}
