'use client';

import {useState} from 'react';
import {Button, chakra, Dialog, Flex, Portal} from '@chakra-ui/react';
import type {Dao, DaoCoin, DaoParams} from '@bze/bze-ui-kit';
import {hgVariant, Notice, TokenLogo, useAssets, useBalances, WalletSendForm} from '@bze/bze-ui-kit';
import {describeRules, RULE_GROUPS} from '@/lib/dao-rules';
import {treasuryView, type TreasuryRow} from '@/lib/dao-treasury';
import type {Part} from '@/lib/dao-view-loader';
import {Card, Eyebrow} from './bits';
import {Panel} from './panel';
import {useCoinFormat} from './use-coin-format';

/** The token's logo; the coloured letter badge when it has none or it does not load (R9). */
const TreasuryTokenLogo = ({row, size, fontSize, testId}: {row: TreasuryRow; size: string; fontSize: string; testId: string}) => (
    <TokenLogo
        src={row.logo || undefined}
        symbol={row.ticker}
        size={size}
        customFallback={(
            <chakra.span
                aria-hidden
                w="full"
                h="full"
                borderRadius="999px"
                bgImage={`linear-gradient(135deg, ${row.badge.from}, ${row.badge.to})`}
                color={row.badge.ink}
                fontWeight="800"
                fontSize={fontSize}
                display="inline-flex"
                alignItems="center"
                justifyContent="center"
                data-testid={testId}
            >
                {row.badge.letter}
            </chakra.span>
        )}
    />
);

/** W11: the wallet's shared send form in a dialog, with the DAO's address as the recipient. */
const SendToTreasury = ({daoAddress}: {daoAddress: string}) => {
    const [open, setOpen] = useState(false);
    const {assetsBalances} = useBalances();
    return (
        <>
            <Button variant={hgVariant('secondary')} size="sm" h="32px" px="12px" fontSize="13px" alignSelf="flex-start" onClick={() => setOpen(true)} data-testid="treasury-send">
                Send to treasury
            </Button>
            <Dialog.Root open={open} onOpenChange={(e) => setOpen(e.open)} placement="center" scrollBehavior="inside" lazyMount unmountOnExit>
                <Portal>
                    <Dialog.Backdrop />
                    <Dialog.Positioner>
                        <Dialog.Content aria-label="Send to treasury" maxW={{base: '92vw', md: '440px'}} bg="hg.card" borderWidth="1px" borderColor="hg.hairline" borderRadius="20px" boxShadow="hg.popover" data-testid="treasury-send-dialog">
                            <Dialog.Body p="24px">
                                <WalletSendForm balances={assetsBalances} onClose={() => setOpen(false)} selectedTicker="" defaultRecipient={daoAddress} />
                            </Dialog.Body>
                        </Dialog.Content>
                    </Dialog.Positioner>
                </Portal>
            </Dialog.Root>
        </>
    );
};

/**
 * The DAO account's balances: the USD total on the right of the title, one row per token with its logo.
 * `sendTo` (the DAO's address, given while a wallet is connected) adds "Send to treasury".
 */
export const TreasuryPanel = ({treasury, sendTo}: {treasury: Part<DaoCoin[]>; sendTo?: string}) => {
    const coins = useCoinFormat();
    const {getAsset} = useAssets();
    const view = treasury.ok
        ? treasuryView(treasury.value, {ticker: coins.ticker, amount: coins.amountOf, usdValue: coins.usdValue, logo: (denom) => getAsset(denom)?.logo})
        : null;
    const total = view?.total
        ? (
            <Flex direction="column" align="flex-end" display={{base: 'none', md: 'flex'}}>
                <chakra.strong fontSize="15px" color="fg" data-testid="treasury-total" data-partial={view.partial ? 'true' : undefined}>
                    {view.total}
                </chakra.strong>
                {view.partial && <chakra.span fontSize="12px" color="hg.text.faint" data-testid="treasury-partial">priced tokens only</chakra.span>}
            </Flex>
        )
        : undefined;

    return (
        <Card title="Treasury" titleId="treasury-title" aside={total} gap="10px" testId="treasury-panel">
            {!treasury.ok && <Notice status="warning">The treasury balances could not be read from the chain right now.</Notice>}
            {view && view.rows.length === 0 && <chakra.p m="0" fontSize="14px" color="fg.muted" data-testid="treasury-empty">The treasury is empty.</chakra.p>}
            {view && view.rows.length > 0 && (
                // I2: on a phone the treasury is a plain ticker → amount list, with the small logo (R9)
                <chakra.dl m="0" display={{base: 'flex', md: 'none'}} flexDirection="column" data-testid="treasury-phone">
                    {view.rows.map((row, i) => (
                        <chakra.div key={row.denom} display="grid" gridTemplateColumns="minmax(0, 1fr) auto" gap="16px" py="7px" borderTopWidth={i === 0 ? '0' : '1px'} borderColor="hg.divider" data-testid="treasury-phone-row">
                            <chakra.dt fontSize="14px" color="fg.muted" overflowWrap="anywhere" display="flex" alignItems="center" gap="8px" minW="0">
                                <TreasuryTokenLogo row={row} size="18px" fontSize="9px" testId="treasury-phone-badge" />
                                <chakra.span minW="0">{row.ticker}</chakra.span>
                            </chakra.dt>
                            <chakra.dd m="0" fontSize="14px" color="fg" fontVariantNumeric="tabular-nums">{row.amount}</chakra.dd>
                        </chakra.div>
                    ))}
                </chakra.dl>
            )}
            {view && view.rows.length > 0 && (
                <chakra.div display={{base: 'none', md: 'block'}}>
                    {view.rows.map((row) => (
                        <Flex key={row.denom} justify="space-between" align="center" gap="12px" py="10px" borderTopWidth="1px" borderColor="hg.divider" data-testid="treasury-row">
                            <Flex align="center" gap="10px" minW="0">
                                <TreasuryTokenLogo row={row} size="28px" fontSize="11px" testId="treasury-badge" />
                                <chakra.strong fontSize="14px" overflowWrap="anywhere" minW="0">{row.ticker}</chakra.strong>
                            </Flex>
                            <Flex direction="column" align="flex-end" flex="none">
                                <chakra.strong fontSize="14px" fontVariantNumeric="tabular-nums" data-testid="treasury-amount">{row.amount}</chakra.strong>
                                {row.usd && <chakra.span fontSize="12px" color="hg.text.faint" data-testid="treasury-usd">{row.usd}</chakra.span>}
                            </Flex>
                        </Flex>
                    ))}
                </chakra.div>
            )}
            {sendTo && <SendToTreasury daoAddress={sendTo} />}
        </Card>
    );
};

/** The voting rules in plain words, grouped, each with the number and a short explanation. */
export const RulesRows = ({dao, params}: {dao: Pick<Dao, 'type' | 'config'>; params: Part<DaoParams>}) => {
    const coins = useCoinFormat();
    const rules = describeRules(dao.type, dao.config, params.ok ? params.value : null, coins.format);
    return (
        <chakra.div display="flex" flexDirection="column" gap="16px">
            {RULE_GROUPS.map((group) => {
                const rows = rules.rows.filter((row) => row.group === group.id);
                if (rows.length === 0) return null;
                return (
                    <chakra.div key={group.id} display="flex" flexDirection="column" gap="0" data-testid={`rules-group-${group.id}`}>
                        <chakra.div pb="6px"><Eyebrow>{group.title}</Eyebrow></chakra.div>
                        <chakra.dl m="0" display="flex" flexDirection="column">
                            {rows.map((row, i) => (
                                <chakra.div
                                    key={row.id}
                                    display="grid"
                                    gridTemplateColumns={{base: 'minmax(0, 1fr)', md: '190px minmax(0, 1fr)'}}
                                    gap={{base: '2px', md: '16px'}}
                                    py={{base: '8px', md: '12px'}}
                                    borderTopWidth={i === 0 ? '0' : '1px'}
                                    borderColor="hg.divider"
                                    data-testid={`rule-${row.id}`}
                                >
                                    <chakra.dt fontSize={{base: '13px', md: '14px'}} color="fg.muted" minW="0">{row.label}</chakra.dt>
                                    <chakra.dd m="0" display="flex" flexDirection="column" gap="4px" minW="0">
                                        <chakra.span fontSize={{base: '13px', md: '14px'}} lineHeight="1.5" color="fg" overflowWrap="anywhere">{row.value}</chakra.span>
                                        <chakra.span fontSize="12px" lineHeight="1.5" color="hg.text.faint" overflowWrap="anywhere" data-testid={`rule-${row.id}-meaning`}>{row.meaning}</chakra.span>
                                    </chakra.dd>
                                </chakra.div>
                            ))}
                        </chakra.dl>
                    </chakra.div>
                );
            })}
        </chakra.div>
    );
};

/** The voting rules as a card. */
export const RulesPanel = ({dao, params}: {dao: Dao; params: Part<DaoParams>}) => (
    <Panel id="rules" title="Voting rules" testId="rules-panel">
        <RulesRows dao={dao} params={params} />
    </Panel>
);
