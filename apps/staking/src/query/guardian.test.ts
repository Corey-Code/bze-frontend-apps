import {describe, expect, it, vi} from "vitest";
import {loadGovAuthority, loadGuardianParams, loadOpenTransferChannels, loadRateLimits} from "./guardian";

const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), {status})) as unknown as typeof fetch;

describe("loadGuardianParams", () => {
    it("reads the guardian address", async () => {
        const fetchFn = answer(200, {params: {guardian: "bze1guardian"}});
        expect(await loadGuardianParams(fetchFn)).toEqual({status: "ok", guardian: "bze1guardian"});
        expect(String((fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0])).toMatch(/\/bze\/guardian\/v1\/params$/);
    });

    it("reads an empty guardian as none set", async () => {
        expect(await loadGuardianParams(answer(200, {params: {guardian: ""}}))).toEqual({status: "ok", guardian: ""});
    });

    // A body without the field is not a confirmed "no guardian": it must never lock the forms.
    it("reads a body without the guardian field as a failed read", async () => {
        expect(await loadGuardianParams(answer(200, {params: {}}))).toEqual({status: "failed", error: "unexpected answer"});
        expect(await loadGuardianParams(answer(200, {}))).toEqual({status: "failed", error: "unexpected answer"});
    });

    it("reports a failed read instead of a guardian: a 501, a network error, an odd body", async () => {
        expect(await loadGuardianParams(answer(501, {}))).toEqual({status: "failed", error: "HTTP 501"});
        expect((await loadGuardianParams(vi.fn(async () => { throw new Error("offline"); }) as unknown as typeof fetch)).status).toBe("failed");
        expect((await loadGuardianParams(answer(200, {params: {guardian: 7}}))).status).toBe("failed");
    });
});

describe("loadRateLimits", () => {
    it("lists every limit with its percents", async () => {
        const body = {rate_limits: [
            {path: {denom: "ubze", channel_or_client_id: "channel-0"}, quota: {max_percent_send: "10", max_percent_recv: "0", duration_hours: "24"}, flow: {}},
            {path: {denom: "broken"}, quota: {}},
        ]};
        expect(await loadRateLimits(answer(200, body))).toEqual([
            {denom: "ubze", channelId: "channel-0", maxPercentSend: "10", maxPercentRecv: "0", durationHours: "24"},
        ]);
    });

    it("rejects when the list cannot be read", async () => {
        await expect(loadRateLimits(answer(501, {}))).rejects.toThrow("HTTP 501");
        await expect(loadRateLimits(answer(200, {}))).rejects.toThrow();
    });
});

describe("loadOpenTransferChannels", () => {
    it("keeps the open transfer channels only", async () => {
        const body = {channels: [
            {channel_id: "channel-0", port_id: "transfer", state: "STATE_OPEN", counterparty: {channel_id: "channel-141"}},
            {channel_id: "channel-1", port_id: "transfer", state: "STATE_CLOSED", counterparty: {channel_id: "channel-2"}},
            {channel_id: "channel-2", port_id: "icahost", state: "STATE_OPEN", counterparty: {channel_id: "channel-9"}},
        ]};
        expect(await loadOpenTransferChannels(answer(200, body))).toEqual([{channelId: "channel-0", counterpartyChannelId: "channel-141"}]);
    });

    it("rejects when the list cannot be read", async () => {
        await expect(loadOpenTransferChannels(answer(500, {}))).rejects.toThrow("HTTP 500");
    });
});

describe("loadGovAuthority", () => {
    it("reads the gov module account's address", async () => {
        const body = {account: {"@type": "/cosmos.auth.v1beta1.ModuleAccount", base_account: {address: "bze1gov"}, name: "gov"}};
        expect(await loadGovAuthority(answer(200, body))).toBe("bze1gov");
    });

    it("rejects an odd answer or a failed read, never an empty signer", async () => {
        await expect(loadGovAuthority(answer(200, {account: {}}))).rejects.toThrow("unexpected answer");
        await expect(loadGovAuthority(answer(404, {}))).rejects.toThrow("HTTP 404");
    });
});
