import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ReactNode } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";

// The Done screen's collaborators are mocked: no chain read for the reward id, no router.
vi.mock("@/hooks/useNavigation", () => ({ useNavigation: () => ({ navigate: vi.fn() }) }));
vi.mock("@/components/guided", () => ({ useReturnTo: () => undefined }));
const { readRewardId } = vi.hoisted(() => ({ readRewardId: { value: "5" as string | undefined } }));
vi.mock("@/lib/reward-new", () => ({ fetchRewardId: async () => readRewardId.value }));
vi.mock("@bze/bze-ui-kit", async (importActual) => ({
    ...await importActual<typeof import("@bze/bze-ui-kit")>(),
    useAsset: () => ({ asset: undefined, isLoading: false }),
    useToast: () => ({ toast: { success: vi.fn() } }),
    getSettings: () => ({ endpoints: { restEndpoint: "https://rest.test" } }),
    getDexApp: () => ({ href: "https://dex.test" }),
}));

import { SimpleRewardDone } from "./simple-reward-done";

const wrapper = ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>;

beforeEach(() => vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
afterEach(() => {
    vi.unstubAllGlobals();
    readRewardId.value = "5";
});

const renderDone = () => render(
    <SimpleRewardDone
        hash="ABC"
        input={{ stakingDenom: "factory/bze1a/uhoney", stakingTicker: "HONEY", prizeDenom: "ubze", prizeTicker: "BZE", perDay: "100", prize: "100 BZE/day × 30 days" }}
    />,
    { wrapper },
);
const stakeLink = () => within(screen.getByRole("article", { name: "Recommended next" })).getByRole("link", { name: /Stake on DEX/ });

describe("SimpleRewardDone", () => {
    it("recommends only Stake on DEX, a link to the new reward's DEX page once its id is read", async () => {
        renderDone();

        await waitFor(() => expect(stakeLink()).toHaveAttribute("href", "https://dex.test/staking/details?id=simple%3A5"));
        expect(screen.queryByTestId("done-more")).not.toBeInTheDocument();
    });

    it("links to the DEX staking list searched for the token while the reward id is unknown", async () => {
        readRewardId.value = undefined;
        renderDone();

        expect(stakeLink()).toHaveAttribute("href", "https://dex.test/staking?search=HONEY");
        // let the (empty) tx read settle
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
        expect(stakeLink()).toHaveAttribute("href", "https://dex.test/staking?search=HONEY");
    });
});
