import {
    getAutomationPaused, getBlockedDenoms, getClosedChannels, getDisabledMessages, getGovParams, getHaltedDenoms, getSettings, type GovParams,
} from "@bze/bze-ui-kit";
import type {GuardianParamsResult} from "@/lib/guardian/gate";

// The guardian page's own reads (raw REST, chain v8.3.0). Unlike ui-kit's
// fail-open readers, these tell a failed read apart from an empty answer: the
// page must say "could not read" rather than "nothing there". Each read takes a
// `fetch` so the tests can drive it.

const TIMEOUT_MS = 6000;

type Fetch = typeof fetch;

const restUrl = (path: string): string => `${getSettings().endpoints.restEndpoint}${path}`;

async function getJson(path: string, fetchFn: Fetch): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetchFn(restUrl(path), {signal: controller.signal});
        if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
        return await response.json();
    } catch (e) {
        if (controller.signal.aborted) throw new Error(`no answer after ${TIMEOUT_MS / 1000} s`);
        throw e;
    } finally {
        clearTimeout(timer);
    }
}

const record = (v: unknown): Record<string, unknown> | undefined =>
    v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** x/guardian params: the guardian address, "" when governance set none, or why it could not be read. Never rejects. */
export async function loadGuardianParams(fetchFn: Fetch = fetch): Promise<GuardianParamsResult> {
    try {
        const guardian = record(record(await getJson("/bze/guardian/v1/params", fetchFn))?.params)?.guardian;
        // the gateway writes default values, so a missing field is an odd answer, never "no guardian"
        if (typeof guardian !== "string") return {status: "failed", error: "unexpected answer"};
        return {status: "ok", guardian};
    } catch (e) {
        return {status: "failed", error: message(e)};
    }
}

/** One IBC rate limit, keyed by its BZE-side denom and channel; the quotas are whole percents. */
export interface RateLimitQuota {
    denom: string;
    channelId: string;
    maxPercentSend: string;
    maxPercentRecv: string;
    durationHours: string;
}

const text = (v: unknown): string | undefined => (typeof v === "string" ? v : typeof v === "number" ? String(v) : undefined);

/** Every IBC rate limit on the chain. Rejects when the list could not be read. */
export async function loadRateLimits(fetchFn: Fetch = fetch): Promise<RateLimitQuota[]> {
    const list = record(await getJson("/Stride-Labs/ibc-rate-limiting/ratelimit/ratelimits", fetchFn))?.rate_limits;
    if (!Array.isArray(list)) throw new Error("unexpected answer");
    return list.flatMap((item): RateLimitQuota[] => {
        const path = record(record(item)?.path);
        const quota = record(record(item)?.quota);
        const denom = text(path?.denom);
        const channelId = text(path?.channel_or_client_id);
        const send = text(quota?.max_percent_send);
        const recv = text(quota?.max_percent_recv);
        if (!denom || !channelId || send === undefined || recv === undefined) return [];
        return [{denom, channelId, maxPercentSend: send, maxPercentRecv: recv, durationHours: text(quota?.duration_hours) ?? ""}];
    });
}

/** An open ICS-20 transfer channel on the BZE side. */
export interface TransferChannel {
    channelId: string;
    /** The channel id on the other chain. */
    counterpartyChannelId: string;
}

/** The open transfer channels. Rejects when the list could not be read. */
export async function loadOpenTransferChannels(fetchFn: Fetch = fetch): Promise<TransferChannel[]> {
    const list = record(await getJson("/ibc/core/channel/v1/channels?pagination.limit=1000", fetchFn))?.channels;
    if (!Array.isArray(list)) throw new Error("unexpected answer");
    return list.flatMap((item): TransferChannel[] => {
        const c = record(item);
        const channelId = text(c?.channel_id);
        if (!channelId || c?.port_id !== "transfer" || c?.state !== "STATE_OPEN") return [];
        return [{channelId, counterpartyChannelId: text(record(c?.counterparty)?.channel_id) ?? ""}];
    });
}

/** The gov module account, which signs a proposal's messages. Rejects when it could not be read. */
export async function loadGovAuthority(fetchFn: Fetch = fetch): Promise<string> {
    const account = record(record(await getJson("/cosmos/auth/v1beta1/module_accounts/gov", fetchFn))?.account);
    const address = text(record(account?.base_account)?.address);
    if (!address) throw new Error("unexpected answer");
    return address;
}

/** What the guardian has switched off so far. */
export interface GuardianState {
    blockedDenoms: string[];
    closedChannels: string[];
    automationPaused: boolean;
    disabledMessages: string[];
    haltedDenoms: string[];
}

/**
 * The current state, from ui-kit's shared readers. Those fail open (an empty list or `false`
 * when a read fails) and keep an answer for up to a minute.
 */
export async function loadGuardianState(): Promise<GuardianState> {
    const [blockedDenoms, closedChannels, automationPaused, disabledMessages, haltedDenoms] = await Promise.all([
        getBlockedDenoms(), getClosedChannels(), getAutomationPaused(), getDisabledMessages(), getHaltedDenoms(),
    ]);
    return {blockedDenoms, closedChannels, automationPaused, disabledMessages, haltedDenoms};
}

/** The page's reads, injected so tests can replace them. */
export interface GuardianDeps {
    loadParams: () => Promise<GuardianParamsResult>;
    loadState: () => Promise<GuardianState>;
    loadRateLimits: () => Promise<RateLimitQuota[]>;
    loadOpenChannels: () => Promise<TransferChannel[]>;
    /** For the undo proposal: x/gov's params (deposit rules) and the gov module account. */
    loadGovParams: () => Promise<GovParams>;
    loadGovAuthority: () => Promise<string>;
}

export const guardianDeps: GuardianDeps = {
    loadParams: () => loadGuardianParams(),
    loadState: loadGuardianState,
    loadRateLimits: () => loadRateLimits(),
    loadOpenChannels: () => loadOpenTransferChannels(),
    loadGovParams: getGovParams,
    loadGovAuthority: () => loadGovAuthority(),
};
