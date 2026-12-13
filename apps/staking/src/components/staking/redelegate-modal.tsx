'use client';

import {useEffect, useState, useMemo} from 'react';
import {Box, Button, chakra, Flex, Input, InputGroup} from '@chakra-ui/react';
import {
    useAssets,
    useSDKTx,
    usePausedMessages,
    PausedActionNotice,
    useCanAffordTx,
    useToast,
    getChainNativeAssetDenom,
    prettyAmount,
    uAmountToBigNumberAmount,
    amountToUAmount,
    sanitizeNumberInput,
    getChainName,
    truncateAddress,
    hgVariant,
    dateTimeText,
    Notice,
} from '@bze/bze-ui-kit';
import {useChain} from '@interchain-kit/react';
import {WalletState} from '@interchain-kit/core';
import BigNumber from 'bignumber.js';
import {cosmos} from '@bze/bzejs';
import type {ValidatorSDKType} from '@bze/bzejs/cosmos/staking/v1beta1/staking';
import {LuSearch, LuWallet} from 'react-icons/lu';
import {isPositiveAmount} from '@/lib/delegate-amount';
import {AmountField, ProgressLine, QuickAmounts, StakingDialog} from '@/components/ui/staking/dialog';
import {ValidatorAvatar} from './validator-avatar';
import {redelegationLockedUntil, restRedelegationsReader, type RedelegationsReader} from '@/lib/redelegation-lock';
import {showTxSuccess} from '@/lib/tx-toast';

interface RedelegateModalProps {
    isOpen: boolean;
    onClose: () => void;
    sourceValidator: ValidatorSDKType | null;
    allValidators: ValidatorSDKType[];
    delegatedAmount: BigNumber;
    onSuccess: () => void;
    logos?: Record<string, string>;
    /** Reads the wallet's pending redelegations; the chain's REST by default. */
    redelegationsReader?: RedelegationsReader;
}

export function RedelegateModal({isOpen, onClose, sourceValidator, allValidators, delegatedAmount, onSuccess, logos = {}, redelegationsReader = restRedelegationsReader}: RedelegateModalProps) {
    const {nativeAsset} = useAssets();
    const {address, status, connect} = useChain(getChainName());
    const isConnected = status === WalletState.Connected;
    const {tx, progressTrack} = useSDKTx();
    const {isPaused} = usePausedMessages(['/cosmos.staking.v1beta1.MsgBeginRedelegate']);
    const {toast} = useToast();
    const [amount, setAmount] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [destValidator, setDestValidator] = useState<ValidatorSDKType | null>(null);
    const [search, setSearch] = useState('');
    // Stake moved into the source validator can't move again until that move completes: the chain
    // refuses it. Read up front so Move is disabled; until the read answers (or if it fails) Move
    // stays enabled and the fee simulation stops the transaction instead.
    const [lock, setLock] = useState<{key: string; until: Date | null} | null>(null);
    const sourceAddress = sourceValidator?.operator_address;
    const lockKey = `${address ?? ''}|${sourceAddress ?? ''}`;

    useEffect(() => {
        if (!isOpen || !address || !sourceAddress) return;
        let cancelled = false;
        redelegationsReader.delegatorRedelegations(address, sourceAddress)
            .then(entries => {
                if (!cancelled) setLock({key: lockKey, until: redelegationLockedUntil(entries, sourceAddress, new Date())});
            })
            .catch(e => console.error('Failed to read the pending redelegations', e));
        return () => { cancelled = true; };
    }, [isOpen, address, sourceAddress, lockKey, redelegationsReader]);

    const lockedUntil = lock?.key === lockKey ? lock.until : null;

    const decimals = nativeAsset?.decimals ?? 6;
    const delegatedHuman = uAmountToBigNumberAmount(delegatedAmount, decimals);
    const amountValid = isPositiveAmount(amount);
    // Max redelegates the full delegation (not a wallet balance), but the wallet must still
    // hold the gas fee for the transaction.
    const feeCheck = useCanAffordTx({spec: isConnected ? 'redelegate' : undefined});

    const filteredValidators = useMemo(() => {
        return allValidators
            .filter(v => v.operator_address !== sourceValidator?.operator_address)
            .filter(v => {
                if (!search) return true;
                return (v.description?.moniker?.toLowerCase() ?? '').includes(search.toLowerCase());
            })
            .sort((a, b) => new BigNumber(a.tokens).minus(new BigNumber(b.tokens)).toNumber());
    }, [allValidators, sourceValidator, search]);

    const handleRedelegate = async () => {
        if (!address || !sourceValidator || !amountValid || !destValidator) {
            toast.error('Invalid input', 'Please select a destination validator and enter an amount');
            return;
        }

        const uAmount = amountToUAmount(amount, decimals);
        if (new BigNumber(uAmount).gt(delegatedAmount)) {
            toast.error('Exceeds your stake', 'Amount exceeds what you have staked with this validator');
            return;
        }
        if (!feeCheck.canAfford) {
            toast.error('Not enough for the network fee', feeCheck.message);
            return;
        }

        setIsSubmitting(true);
        try {
            const {beginRedelegate} = cosmos.staking.v1beta1.MessageComposer.withTypeUrl;
            const msg = beginRedelegate({
                delegatorAddress: address,
                validatorSrcAddress: sourceValidator.operator_address,
                validatorDstAddress: destValidator.operator_address,
                amount: {
                    denom: getChainNativeAssetDenom(),
                    amount: uAmount,
                },
            });

            const done = `Moved ${amount} ${nativeAsset?.ticker} to ${destValidator.description?.moniker}`;
            // A failing simulation means the chain refuses the move (e.g. a move into the source
            // validator that hasn't completed): stop before signing, so no fee is paid.
            const success = await tx([msg], {
                abortOnSimulationError: true,
                successToast: false,
                onSuccess: (res) => showTxSuccess(toast, res, 'Stake moved', done),
            });
            if (success) {
                onSuccess();
            }
        } catch (e) {
            console.error('Redelegate failed:', e);
            toast.error('Move failed', 'Transaction failed. Please try again.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const setQuickAmount = (fraction: number) => {
        const val = delegatedHuman.multipliedBy(fraction).decimalPlaces(decimals).toString();
        setAmount(val);
    };

    return (
        <StakingDialog
            isOpen={isOpen}
            onClose={onClose}
            busy={isSubmitting}
            width="512px"
            title={`Move stake from ${sourceValidator?.description?.moniker ?? ''}`}
        >
            {/* Destination Validator Selection */}
            <Flex direction="column" gap="8px">
                <chakra.span fontSize="14px" fontWeight="600">Destination Validator</chakra.span>
                {destValidator ? (
                    <Flex justify="space-between" align="center" gap="8px" px="12px" py="10px" borderRadius="hg.md" bg="app.subtle" borderWidth="1px" borderColor="app.border">
                        <Flex align="center" gap="8px" minW="0">
                            <ValidatorAvatar
                                src={logos[destValidator.operator_address]}
                                name={destValidator.description?.moniker}
                                size="24px"
                            />
                            <chakra.strong fontSize="14px" whiteSpace="nowrap" overflow="hidden" textOverflow="ellipsis">
                                {destValidator.description?.moniker || truncateAddress(destValidator.operator_address)}
                            </chakra.strong>
                        </Flex>
                        <Button size="xs" variant="ghost" color="hg.link" onClick={() => setDestValidator(null)}>Change</Button>
                    </Flex>
                ) : (
                    <>
                        <InputGroup startElement={<LuSearch size={14} />}>
                            <Input
                                placeholder="Search validators..."
                                aria-label="Search validators"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                h="40px"
                                borderRadius="hg.md"
                            />
                        </InputGroup>
                        <Box maxH="300px" overflowY="auto" borderWidth="1px" borderColor="hg.hairline" borderRadius="hg.md" aria-label="Destination validator">
                            {filteredValidators.map(v => (
                                <chakra.button
                                    key={v.operator_address}
                                    type="button"
                                    display="flex"
                                    w="full"
                                    justifyContent="space-between"
                                    alignItems="center"
                                    gap="8px"
                                    px="12px"
                                    py="9px"
                                    bg="transparent"
                                    color="fg"
                                    textAlign="start"
                                    cursor="pointer"
                                    borderBottomWidth="1px"
                                    borderColor="hg.divider"
                                    _hover={{bg: 'app.subtle'}}
                                    _focusVisible={{bg: 'app.subtle', outline: 'none', boxShadow: 'inset 0 0 0 2px var(--chakra-colors-app-focus-ring)'}}
                                    onClick={() => {
                                        setDestValidator(v);
                                        setSearch('');
                                    }}
                                >
                                    <Flex align="center" gap="8px" minW="0">
                                        <ValidatorAvatar
                                            src={logos[v.operator_address]}
                                            name={v.description?.moniker}
                                            size="24px"
                                        />
                                        <chakra.span fontSize="14px" whiteSpace="nowrap" overflow="hidden" textOverflow="ellipsis">
                                            {v.description?.moniker || truncateAddress(v.operator_address)}
                                        </chakra.span>
                                    </Flex>
                                    <chakra.span fontSize="12px" color="hg.text.faint" flex="none">
                                        {new BigNumber(v.commission?.commission_rates?.rate ?? '0').multipliedBy(100).decimalPlaces(1).toString()}% commission
                                    </chakra.span>
                                </chakra.button>
                            ))}
                        </Box>
                    </>
                )}
            </Flex>

            {isPaused && <PausedActionNotice />}

            {lockedUntil && (
                <Notice status="warning">
                    Stake moved here can move again from {dateTimeText(lockedUntil)}.
                </Notice>
            )}

            <AmountField
                value={amount}
                onChange={(value) => setAmount(sanitizeNumberInput(value, decimals))}
                aside={`Staked: ${prettyAmount(delegatedHuman)} ${nativeAsset?.ticker ?? ''}`}
                ticker={nativeAsset?.ticker}
                disabled={!isConnected}
            >
                <QuickAmounts onPick={setQuickAmount} disabled={!isConnected} />
            </AmountField>

            {feeCheck.message && (
                <chakra.span fontSize="12px" color="hg.danger.text" textAlign="center">{feeCheck.message}</chakra.span>
            )}

            <ProgressLine>{progressTrack}</ProgressLine>

            {!isConnected ? (
                <Button
                    variant={hgVariant('primary')}
                    size="lg"
                    w="full"
                    onClick={() => { onClose(); connect(); }}
                >
                    <LuWallet /> Connect Wallet
                </Button>
            ) : (
                <Button
                    variant={hgVariant('primary')}
                    size="lg"
                    onClick={handleRedelegate}
                    loading={isSubmitting}
                    disabled={isPaused || lockedUntil !== null || !amountValid || !address || !destValidator || !feeCheck.canAfford}
                    w="full"
                >
                    Move {amountValid ? `${amount} ${nativeAsset?.ticker}` : ''}
                </Button>
            )}
        </StakingDialog>
    );
}
