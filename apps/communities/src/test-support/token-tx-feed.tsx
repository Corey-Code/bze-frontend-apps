import React from "react";
import {vi} from "vitest";
import {act} from "@testing-library/react";
import type {TendermintEvent} from "@bze/bze-ui-kit";

import {type TokenTxFeed, TokenTxFeedProvider} from "@/hooks/token-site/useTokenLiveUpdates";

/** A chain event with plain attributes. */
export const chainEvent = (type: string, attributes: Record<string, string> = {}): TendermintEvent => ({
    type,
    attributes: Object.entries(attributes).map(([key, value]) => ({key, value, index: true})),
});

/** A `transfer` event moving `amount` (a coins string). */
export const transferEvent = (amount: string) => chainEvent("transfer", {recipient: "bze1to", sender: "bze1from", amount});

/** A NewBlock notification (CometBFT 0.38 shape) at `height`, one events list per transaction. */
export const newBlock = (height: number, ...txEvents: TendermintEvent[][]) => ({
    data: {value: {
        block: {header: {height: String(height)}},
        result_finalize_block: {events: [], tx_results: txEvents.map((events) => ({code: 0, events}))},
    }},
});

/** A token-page feed the test pushes blocks into, with the provider wrapping the tree in it. */
export function fakeTokenTxFeed(programs: { reward_id: string; staking_denom: string }[] = []) {
    const handlers = new Set<(result: unknown) => void>();
    const loadPrograms = vi.fn(async () => programs);
    const feed: TokenTxFeed = {
        subscribe: (handler) => {
            handlers.add(handler);
            return () => { handlers.delete(handler); };
        },
        loadPrograms,
    };
    const push = async (result: unknown) => {
        await act(async () => {
            handlers.forEach((handler) => handler(result));
            // Let a program read (a resolved promise) finish.
            for (let i = 0; i < 5; i++) await Promise.resolve();
        });
    };
    const Provider = ({children}: { children: React.ReactNode }) => <TokenTxFeedProvider feed={feed}>{children}</TokenTxFeedProvider>;

    return {feed, push, loadPrograms, handlers, Provider};
}
