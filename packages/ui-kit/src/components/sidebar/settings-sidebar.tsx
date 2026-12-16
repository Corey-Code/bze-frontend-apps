'use client'

import {
    VStack,
    HStack,
    Text,
    Switch,
    Button,
    Separator,
    Box,
    Flex,
    Input,
} from '@chakra-ui/react'
import { useTheme } from "next-themes"
import {useState, useEffect, useMemo, useCallback, useId} from 'react'
import { useSettings } from '../../hooks/useSettings'
import {convertToWebSocketUrl, validateEndpoints} from '../../utils/validation'
import {
    CONNECTION_TYPE_NONE,
    CONNECTION_TYPE_POLLING,
    CONNECTION_TYPE_WS,
} from '../../types/settings'
import type { EndpointValidationResults } from '../../types/settings'
import {useToast} from "../../hooks/useToast"
import {useConnectionType} from "../../hooks/useConnectionType"
import {useFeeTokens} from "../../hooks/useFeeTokens"
import {useAssetsContext} from "../../hooks/useAssets"
import {useDenomConfigs} from "../../hooks/useDenomConfigs"
import {
    FEE_TOKEN_NOT_USABLE_NOTE,
    feeTokenExplanation,
    feeTokenNotUsableExplanation,
    feeTokenOptionNote,
} from "../../utils/fee_token_notes"
import {getChainNativeAssetDenom} from "../../constants/assets"
import {Notice, StatusPill, type NoticeStatus} from "../hive-glow/status"
import {hgVariant} from "../../theme/variants"
import {DrawerHelper, DrawerSectionTitle} from "./drawer-kit"
import {CoinPicker} from "../coin-picker"
import {coinOptionFromAsset, unknownCoinOption} from "../../utils/coin-options"

export const SettingsSidebarContent = () => {
    const { setTheme, resolvedTheme} = useTheme()
    const darkModeLabelId = useId()
    const {toast} = useToast()
    const { settings, isLoaded, updateEndpoints, updatePreferredFeeDenom, defaultSettings } = useSettings()
    const {connectionType} = useConnectionType()
    const { feeTokens, isLoading: feeTokensLoading } = useFeeTokens()
    const { assetsMap } = useAssetsContext()

    // Local form state
    const [restEndpoint, setRestEndpoint] = useState('')
    const [rpcEndpoint, setRpcEndpoint] = useState('')
    const [isValidating, setIsValidating] = useState(false)
    const [validationResults, setValidationResults] = useState<EndpointValidationResults>({})
    const [preferredFeeDenom, setPreferredFeeDenom] = useState<string | undefined>(undefined)

    // Initialize form with loaded settings
    useEffect(() => {
        if (isLoaded) {
            setRestEndpoint(settings.endpoints.restEndpoint)
            setRpcEndpoint(settings.endpoints.rpcEndpoint)
            setPreferredFeeDenom(settings.preferredFeeDenom || getChainNativeAssetDenom())
        }
    }, [isLoaded, settings])

    const handleValidateEndpoints = useCallback(async (rest: string, rpc: string) => {
        setIsValidating(true)
        setValidationResults({})

        try {
            const results = await validateEndpoints(rest, rpc)
            setValidationResults({
                rest: results.rest,
                rpc: results.rpc
            })
        } catch (error) {
            console.error(error)
            setValidationResults({
                rest: { isValid: false, error: 'Validation failed' },
                rpc: { isValid: false, error: 'Validation failed' }
            })
        } finally {
            setIsValidating(false)
            setTimeout(() => setValidationResults({}), 10_000)
        }
    }, [])

    const handleSaveSettings = useCallback(async (rest: string, rpc: string, feeDenom?: string) => {
        setValidationResults({})
        const results = await validateEndpoints(rest, rpc)
        if (!results.isValid) {
            setValidationResults({
                rest: results.rest,
                rpc: results.rpc
            })

            setTimeout(() => setValidationResults({}), 10_000)

            return
        }

        const endpointsSuccess = updateEndpoints({
            restEndpoint: rest.trim(),
            rpcEndpoint: convertToWebSocketUrl(rpc.trim())
        })

        const feeTokenSuccess = updatePreferredFeeDenom(feeDenom)

        if (endpointsSuccess && feeTokenSuccess) {
            toast.success('Success!', 'Settings have been saved.')
        }
    }, [updateEndpoints, updatePreferredFeeDenom, toast])

    const handleResetToDefaults = useCallback(() => {
        setRestEndpoint(defaultSettings.endpoints.restEndpoint)
        setRpcEndpoint(defaultSettings.endpoints.rpcEndpoint)
        setPreferredFeeDenom(defaultSettings.preferredFeeDenom)
        setValidationResults({})
    }, [defaultSettings])

    const connectionStatusText = useMemo(() => {
        switch(connectionType) {
            case CONNECTION_TYPE_NONE:
                return 'Failed'
            case CONNECTION_TYPE_POLLING:
                return 'Polling'
            case CONNECTION_TYPE_WS:
                return 'Connected'
        }
    }, [connectionType])

    const connectionStatusTone = useMemo<NoticeStatus>(() => {
        switch(connectionType) {
            case CONNECTION_TYPE_NONE:
                return 'danger'
            case CONNECTION_TYPE_POLLING:
                return 'warning'
            case CONNECTION_TYPE_WS:
            default:
                return 'success'
        }
    }, [connectionType])

    // v8.3.0 factory token settings (gas surcharge, transfer fee) shown before the user picks the token
    const feeTokenConfigs = useDenomConfigs(useMemo(() => feeTokens.map(token => token.denom), [feeTokens]))

    // The saved fee token while it cannot pay fees (pool too shallow, or halted). It stays saved and listed;
    // transactions pay in BZE until it can pay again. Nothing here rewrites the saved choice.
    const savedFeeDenom = settings.preferredFeeDenom
    const notUsableFeeDenom = !feeTokensLoading && feeTokens.length > 0 && savedFeeDenom
        && savedFeeDenom !== getChainNativeAssetDenom() && !feeTokens.some(token => token.denom === savedFeeDenom)
        ? savedFeeDenom
        : undefined
    const notUsableFeeAsset = notUsableFeeDenom ? assetsMap.get(notUsableFeeDenom) : undefined

    // The picker's options: the fee tokens in their order (BZE first), each with its fee note, then the saved one
    // that can't pay fees right now
    const feeTokenOptions = useMemo(() => {
        const options = feeTokens.map(token => coinOptionFromAsset(token, {
            ticker: token.ticker || token.name,
            note: feeTokenOptionNote(feeTokenConfigs.get(token.denom)),
        }))
        if (notUsableFeeDenom) {
            options.push(notUsableFeeAsset
                ? coinOptionFromAsset(notUsableFeeAsset, {ticker: notUsableFeeAsset.ticker || notUsableFeeAsset.name, note: FEE_TOKEN_NOT_USABLE_NOTE})
                : {...unknownCoinOption(notUsableFeeDenom), note: FEE_TOKEN_NOT_USABLE_NOTE})
        }
        return options
    }, [feeTokens, feeTokenConfigs, notUsableFeeDenom, notUsableFeeAsset])

    const selectedFeeToken = feeTokens.find(token => token.denom === preferredFeeDenom)
    const notUsableSelected = notUsableFeeDenom !== undefined && preferredFeeDenom === notUsableFeeDenom
    const notUsableOption = notUsableSelected ? feeTokenOptions[feeTokenOptions.length - 1] : undefined
    const feeTokenExplanationText = notUsableOption
        ? feeTokenNotUsableExplanation(notUsableOption.ticker)
        : selectedFeeToken
            ? feeTokenExplanation(selectedFeeToken.ticker || selectedFeeToken.name, feeTokenConfigs.get(selectedFeeToken.denom))
            : ''


    const handleFeeTokenChange = useCallback((denom: string) => {
        setPreferredFeeDenom(denom || undefined)
    }, [])

    const hasUnsavedChanges =
        restEndpoint !== settings.endpoints.restEndpoint ||
        rpcEndpoint !== settings.endpoints.rpcEndpoint ||
        preferredFeeDenom !== settings.preferredFeeDenom

    const fieldLabel = (text: string) => (
        <Text fontSize="13px" fontWeight="600" color="hg.text.secondary">{text}</Text>
    )

    const validationNotice = (result: { isValid: boolean; error?: string } | undefined, validText: string) => result && (
        <Box role="status">
            <Notice status={result.isValid ? 'success' : 'danger'}>{result.error || validText}</Notice>
        </Box>
    )

    return (
        <VStack gap="22px" align="stretch">
            {/* Appearance Section */}
            <VStack as="section" gap="6px" align="stretch">
                <DrawerSectionTitle>Appearance</DrawerSectionTitle>
                {/* Only the switch toggles: the text sits outside its label so a click on it does nothing. */}
                <Flex justify="space-between" align="center" minH="40px">
                    <Text id={darkModeLabelId} fontSize="14px" fontWeight="400" color="fg">Dark Mode</Text>
                    <Switch.Root
                        ids={{label: darkModeLabelId}}
                        checked={resolvedTheme === 'dark'}
                        onCheckedChange={(details) => {
                            const newTheme = details.checked ? 'dark' : 'light'
                            setTheme(newTheme)
                        }}
                    >
                        <Switch.HiddenInput />
                        <Switch.Control bg="hg.switchOff" _checked={{ bgImage: 'appButton' }} data-testid="dark-mode-switch">
                            <Switch.Thumb />
                        </Switch.Control>
                    </Switch.Root>
                </Flex>
            </VStack>

            <Separator borderColor="hg.divider" />

            {/* Fee Token Preference Section */}
            <VStack as="section" gap="8px" align="stretch">
                <DrawerSectionTitle>Fee Token Preference</DrawerSectionTitle>
                {fieldLabel('Preferred Fee Token')}
                <CoinPicker
                    value={feeTokensLoading ? '' : preferredFeeDenom ?? ''}
                    onChange={handleFeeTokenChange}
                    options={feeTokenOptions}
                    compare={null}
                    ariaLabel="Preferred fee token"
                    placeholder="Native Token (default)"
                    showType={false}
                    size="sm"
                    disabled={feeTokensLoading}
                    testId="fee-token-picker"
                />
                {notUsableOption
                    ? <Box data-testid="fee-token-not-usable"><Notice status="warning">{feeTokenExplanationText}</Notice></Box>
                    : feeTokenExplanationText && <DrawerHelper>{feeTokenExplanationText}</DrawerHelper>}
                <DrawerHelper>
                    Select your preferred token for paying transaction fees. Only tokens with liquidity pools paired with the native token are available.
                </DrawerHelper>
            </VStack>

            <Separator borderColor="hg.divider" />

            {/* BeeZee Endpoints Section */}
            <VStack as="section" gap="14px" align="stretch">
                <DrawerSectionTitle>BeeZee Endpoints</DrawerSectionTitle>

                <HStack justify="space-between" fontSize="14px" color="fg">
                    <Text>Status:</Text>
                    <StatusPill tone={connectionStatusTone}>{connectionStatusText}</StatusPill>
                </HStack>

                {/* REST Endpoint */}
                <VStack gap="6px" align="stretch">
                    {fieldLabel('REST Endpoint')}
                    <DrawerHelper>Note: Endpoint must have CORS enabled to work in browser</DrawerHelper>
                    <Input
                        size="sm"
                        fontFamily="mono"
                        aria-label="REST Endpoint"
                        placeholder="https://rest.getbze.com"
                        value={restEndpoint}
                        aria-invalid={validationResults.rest && !validationResults.rest.isValid ? true : undefined}
                        onChange={(e) => setRestEndpoint(e.target.value)}
                    />
                    {validationNotice(validationResults.rest, 'REST endpoint is valid')}
                </VStack>

                {/* RPC Endpoint */}
                <VStack gap="6px" align="stretch">
                    {fieldLabel('RPC Endpoint')}
                    <DrawerHelper>Note: Must support WebSocket (WS/WSS) connections</DrawerHelper>
                    <Input
                        size="sm"
                        fontFamily="mono"
                        aria-label="RPC Endpoint"
                        placeholder="wss://rpc.getbze.com"
                        value={rpcEndpoint}
                        aria-invalid={validationResults.rpc && !validationResults.rpc.isValid ? true : undefined}
                        onChange={(e) => setRpcEndpoint(e.target.value)}
                    />
                    {validationNotice(validationResults.rpc, 'RPC endpoint is valid')}
                </VStack>

                {/* Validation Button */}
                <Button
                    size="md"
                    variant={hgVariant('secondary')}
                    onClick={() => handleValidateEndpoints(restEndpoint, rpcEndpoint)}
                    loading={isValidating}
                    loadingText="Validating..."
                    disabled={!restEndpoint.trim() || !rpcEndpoint.trim()}
                >
                    Validate Endpoints
                </Button>
            </VStack>

            {/* Action Buttons */}
            <VStack gap="10px" align="stretch">
                <Button
                    size="lg"
                    width="full"
                    variant={hgVariant('primary')}
                    onClick={() => handleSaveSettings(restEndpoint, rpcEndpoint, preferredFeeDenom)}
                    disabled={!hasUnsavedChanges}
                >
                    Save Settings
                </Button>
                <Button
                    size="md"
                    width="full"
                    variant={hgVariant('secondary')}
                    onClick={handleResetToDefaults}
                >
                    Reset to Defaults
                </Button>
            </VStack>
        </VStack>
    )
}
