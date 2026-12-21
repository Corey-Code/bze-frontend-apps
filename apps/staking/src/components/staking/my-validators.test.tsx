import { describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import BigNumber from "bignumber.js";
import type { ValidatorSDKType } from "@bze/bzejs/cosmos/staking/v1beta1/staking";
import type { ValidatorWithDelegation } from "@/hooks/useNativeStakingData";

vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        useAssets: () => ({ nativeAsset: { denom: "ubze", ticker: "BZE", decimals: 6 } }),
        useAssetPrice: () => ({ price: undefined }),
    };
});
// The modals stay closed here; their wallet and tx hooks are not under test.
vi.mock("./delegate-modal", () => ({ DelegateModal: () => null }));
vi.mock("./undelegate-modal", () => ({ UndelegateModal: () => null }));
vi.mock("./redelegate-modal", () => ({ RedelegateModal: () => null }));
vi.mock("./claim-rewards-modal", () => ({ ClaimRewardsModal: () => null }));
vi.mock("./withdraw-address-modal", () => ({ WithdrawAddressModal: () => null }));

import { MyValidators } from "./my-validators";

const VALIDATOR = {
    operator_address: "bzevaloper1alice",
    status: "BOND_STATUS_BONDED",
    description: { moniker: "Alice Node" },
    commission: { commission_rates: { rate: "0.05" } },
} as unknown as ValidatorSDKType;

const ITEM = {
    validator: VALIDATOR,
    delegation: { balance: { denom: "ubze", amount: "5000000" } },
    rewards: new BigNumber(0),
} as unknown as ValidatorWithDelegation;

function renderList(items: ValidatorWithDelegation[] = [ITEM]) {
    return render(
        <MyValidators
            myValidators={items}
            allValidators={items.map(item => item.validator)}
            onActionComplete={vi.fn()}
            logos={{}}
        />,
        {
            wrapper: ({ children }: { children: ReactNode }) => (
                <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>
            ),
        },
    );
}

// A bonded validator holding `rewards` uamount of pending rewards (6 decimals: 50 = 0.00005 BZE).
function itemWithRewards(name: string, rewards: string): ValidatorWithDelegation {
    return {
        validator: { ...VALIDATOR, operator_address: `bzevaloper1${name}`, description: { moniker: name } },
        delegation: { balance: { denom: "ubze", amount: "5000000" } },
        rewards: new BigNumber(rewards),
    } as unknown as ValidatorWithDelegation;
}

// The CSS rules that target one of the element's classes, responsive @media rules included.
function rulesFor(el: HTMLElement): string {
    const text = Array.from(document.querySelectorAll("style")).map(s => s.textContent ?? "").join("\n");
    const inserted = Array.from(document.styleSheets).flatMap(sheet => {
        try {
            return Array.from(sheet.cssRules).map(rule => rule.cssText);
        } catch {
            return [];
        }
    });
    return [...text.split("}"), ...inserted].filter(rule => Array.from(el.classList).some(cls => rule.includes(`.${cls}`))).join("\n");
}

describe("MyValidators", () => {
    // three to a row on a phone, "Unstake" used to touch its button's edges
    it("gives the card's action buttons tight padding and gap on phones, the recipe's from md up", () => {
        renderList();

        for (const label of ["Stake", "Unstake", "Move"]) {
            const button = screen.getByRole("button", { name: label });
            const rules = rulesFor(button);
            expect(rules).toMatch(/padding-inline:\s*8px/);
            expect(rules).toMatch(/gap:\s*4px/);
            // size md on phones (lg is 11, sm 9)
            expect(rules).toMatch(/height:\s*var\(--chakra-sizes-10\)/);
            expect(rules).toMatch(/@media[^{]*min-width[^{]*\{[^}]*padding-inline:\s*var\(--chakra-spacing-3\\?\.5\)/);
            expect(rules).toMatch(/@media[^{]*min-width[^{]*\{[^}]*gap:\s*var\(--chakra-spacing-2\)/);
            // the icons stay
            expect(button.querySelector("svg")).not.toBeNull();
        }
    });

    // BFE-314: the claim dialog lists only validators whose own reward is above 0.0001 BZE, so
    // small rewards spread over validators must not show a button that opens an empty dialog.
    it("hides Claim All when no single validator's reward is above 0.0001 BZE, even if their sum is", () => {
        renderList([itemWithRewards("alice", "50"), itemWithRewards("bob", "50"), itemWithRewards("carol", "50")]);

        expect(screen.queryByRole("button", { name: /Claim All/ })).toBeNull();
    });

    it("shows Claim All when at least one validator's reward is above 0.0001 BZE", () => {
        renderList([itemWithRewards("alice", "200"), itemWithRewards("bob", "50"), itemWithRewards("carol", "50")]);

        expect(screen.getByRole("button", { name: /Claim All/ })).toBeTruthy();
    });
});
