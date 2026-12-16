"use client";

import {useCallback, useEffect, useState} from "react";
import type {GovParams} from "@bze/bze-ui-kit";
import type {GuardianParamsResult} from "@/lib/guardian/gate";
import type {GuardianDeps, GuardianState, RateLimitQuota, TransferChannel} from "@/query/guardian";

// Everything the guardian page reads, each source on its own: one that fails
// never holds back the others, and a reload keeps the last answers on screen
// until the new ones arrive.

export type Loaded<T> = {status: "loading"} | {status: "failed"; error: string} | {status: "ok"; value: T};

export interface GuardianData {
    params: GuardianParamsResult;
    state: Loaded<GuardianState>;
    rateLimits: Loaded<RateLimitQuota[]>;
    channels: Loaded<TransferChannel[]>;
    govParams: Loaded<GovParams>;
    govAuthority: Loaded<string>;
    reload: () => void;
}

const settle = <T>(work: Promise<T>): Promise<Loaded<T>> => work.then(
    (value): Loaded<T> => ({status: "ok", value}),
    (e): Loaded<T> => ({status: "failed", error: e instanceof Error ? e.message : String(e)}),
);

const LOADING = {status: "loading"} as const;

/** `deps` must be stable (a module-level object): a new one reloads everything. */
export function useGuardianData(deps: GuardianDeps): GuardianData {
    const [round, setRound] = useState(0);
    const [params, setParams] = useState<GuardianParamsResult>(LOADING);
    const [state, setState] = useState<Loaded<GuardianState>>(LOADING);
    const [rateLimits, setRateLimits] = useState<Loaded<RateLimitQuota[]>>(LOADING);
    const [channels, setChannels] = useState<Loaded<TransferChannel[]>>(LOADING);
    const [govParams, setGovParams] = useState<Loaded<GovParams>>(LOADING);
    const [govAuthority, setGovAuthority] = useState<Loaded<string>>(LOADING);

    useEffect(() => {
        let live = true;
        // loadParams never rejects; the others say why they failed
        settle(deps.loadParams()).then((r) => {
            if (live) setParams(r.status === "ok" ? r.value : {status: "failed", error: r.status === "failed" ? r.error : ""});
        });
        settle(deps.loadState()).then((r) => live && setState(r));
        settle(deps.loadRateLimits()).then((r) => live && setRateLimits(r));
        settle(deps.loadOpenChannels()).then((r) => live && setChannels(r));
        settle(deps.loadGovParams()).then((r) => live && setGovParams(r));
        settle(deps.loadGovAuthority()).then((r) => live && setGovAuthority(r));
        return () => {
            live = false;
        };
    }, [deps, round]);

    const reload = useCallback(() => setRound((r) => r + 1), []);

    return {params, state, rateLimits, channels, govParams, govAuthority, reload};
}
