import { HIVE_GLOW_LAYOUT } from "../theme/hive-glow-tokens"
import { isTestnetChain } from "./chain"

/** Height in px of the testnet ribbon (`TestnetBanner`), fixed to the bottom of the viewport. */
export const TESTNET_RIBBON_HEIGHT: number = HIVE_GLOW_LAYOUT.testnetRibbon

/**
 * The space in px the testnet ribbon takes at the bottom of the viewport: its height on
 * testnet, 0 on mainnet (where there is no ribbon). Fixed bottom bars sit above it.
 */
export const testnetRibbonHeight = (): number => (isTestnetChain() ? TESTNET_RIBBON_HEIGHT : 0)
