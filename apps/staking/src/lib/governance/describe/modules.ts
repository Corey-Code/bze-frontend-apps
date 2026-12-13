import {humanise} from "./actions";
import {moduleOf} from "./params";

// Readable module names, so two actions of different modules never read the
// same ("DAO vote" and "governance vote", not "Vote, Vote"). A module not
// listed keeps its own name.
const MODULE_NAMES: Record<string, string> = {
    dao: "DAO",
    gov: "governance",
    transfer: "IBC transfer",
    client: "IBC client",
    ratelimit: "IBC rate limit",
    tradebin: "DEX",
    burner: "burner",
    rewards: "rewards",
    tokenfactory: "token factory",
    cointrunk: "CoinTrunk",
    guardian: "guardian",
    circuit: "circuit breaker",
    txfeecollector: "fee collector",
    epochs: "epochs",
    bank: "bank",
    staking: "staking",
    distribution: "distribution",
    mint: "mint",
    slashing: "slashing",
    upgrade: "upgrade",
    authz: "authz",
    feegrant: "fee grant",
};

/** `dao` → `DAO`, `tradebin` → `DEX`; an unknown module as it is. */
export function moduleName(module: string): string {
    return MODULE_NAMES[module] ?? module;
}

/**
 * An action named with its module: `/bze.dao.v1.MsgVote` → `DAO vote`,
 * `/cosmos.gov.v1.MsgVote` → `governance vote`,
 * `/ibc.applications.transfer.v1.MsgTransfer` → `IBC transfer` (a module
 * name that already ends in the action isn't repeated).
 * A type URL with no module reads as `humanise` does.
 */
export function actionName(typeUrl: string): string {
    const action = humanise(typeUrl);
    if (!typeUrl.includes(".")) return action;
    const module = moduleName(moduleOf(typeUrl));
    const lower = action.toLowerCase();
    return module.toLowerCase().endsWith(` ${lower}`) ? module : `${module} ${lower}`;
}

/** Type URLs as action names, `A, B, C`, each name once. */
export function actionList(typeUrls: string[]): string {
    return [...new Set(typeUrls.map(actionName))].join(", ");
}
