import { describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { TOKEN_LOGO_PLACEHOLDER, type Asset } from "@bze/bze-ui-kit";

// The token page's header on its own: the title row with the trust and owner badges, the stat cards
// and the logo. The toast and the other apps' links are mocked.
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    return {
        ...actual,
        useToast: () => ({ toast: { success: vi.fn() } }),
        getCommunitiesApp: () => ({ href: "https://communities.example" }),
        getDexApp: () => ({ href: "https://dex.example" }),
        getExplorerBaseURL: () => "https://explorer.example",
    };
});

import { TokenHeader, type HeaderStats } from "./token-header";

const TOK: Asset = {
    denom: "factory/bze1owner/utok",
    type: "Factory",
    ticker: "TOK",
    name: "Tok Token",
    decimals: 6,
    logo: "https://logos.example/tok.png",
    stable: false,
    verified: false,
    supply: 1_000_000n,
};

const STATS: HeaderStats = { supply: "4", held: "1", staked: "2" };

function renderHeader(props: { asset?: Asset; badge?: string; stats?: HeaderStats } = {}) {
    return render(
        <TokenHeader
            asset={props.asset ?? TOK}
            admin="bze1owner"
            mintable={true}
            isAdminLoading={false}
            badge={props.badge}
            stats={props.stats ?? STATS}
        />,
        { wrapper: ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider> },
    );
}

const card = (label: string) => within(screen.getByTestId("token-stats")).getByText(label).parentElement!;

/**
 * The value a CSS property gets from the element's style rules at the narrowest (phone) width: rules
 * outside any media query, or under a `min-width: 0` one. Wider breakpoints' media rules are skipped.
 */
function phoneStyle(el: Element, property: string): string | undefined {
    let value: string | undefined;
    const walk = (rules: CSSRuleList) => {
        for (const rule of Array.from(rules)) {
            if (rule instanceof CSSStyleRule) {
                if (el.matches(rule.selectorText) && rule.style.getPropertyValue(property)) value = rule.style.getPropertyValue(property);
            } else if ("media" in rule) {
                if (/min-width:\s*0(px|rem|em)?\s*\)/.test(String((rule as CSSMediaRule).media.mediaText))) walk((rule as CSSMediaRule).cssRules);
            } else if ("cssRules" in rule) {
                walk((rule as CSSGroupingRule).cssRules);
            }
        }
    };
    for (const sheet of Array.from(document.styleSheets)) {
        try { walk(sheet.cssRules); } catch { /* a sheet jsdom could not parse */ }
    }
    return value;
}

describe("TokenHeader", () => {
    it("puts the owner badge in the title row after the trust badge, wrapping only as a whole", () => {
        renderHeader({ badge: "Created by you · you are admin" });

        const row = screen.getByRole("heading", { level: 1, name: "Tok Token" }).parentElement!;
        const badge = within(row).getByTestId("owner-badge");
        expect(badge).toHaveTextContent("Created by you · you are admin");
        expect(row).toHaveStyle({ flexWrap: "wrap" });
        expect(badge).toHaveStyle({ whiteSpace: "nowrap" });
        // The trust badge comes first, then the owner badge.
        const trust = within(row).getByText("Mintable");
        expect(trust.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("shows no owner badge without one", () => {
        renderHeader();

        expect(screen.queryByTestId("owner-badge")).not.toBeInTheDocument();
    });

    it("with three stat cards, the last one spans the full row on phones", () => {
        renderHeader();

        expect(phoneStyle(card("Staked"), "grid-column")?.replace(/\s+/g, "")).toBe("1/-1");
        expect(phoneStyle(card("Supply"), "grid-column")).toBeUndefined();
        expect(phoneStyle(card("You hold"), "grid-column")).toBeUndefined();
    });

    it("with two stat cards (no wallet), each keeps its half of the row", () => {
        renderHeader({ stats: { supply: "4", staked: "2" } });

        expect(within(screen.getByTestId("token-stats")).queryByText("You hold")).not.toBeInTheDocument();
        expect(phoneStyle(card("Staked"), "grid-column")).toBeUndefined();
    });

    it("a token without a logo (the placeholder) draws its letter disc", () => {
        renderHeader({ asset: { ...TOK, logo: TOKEN_LOGO_PLACEHOLDER } });

        const header = screen.getByTestId("token-header");
        expect(within(header).getByTestId("token-letter-disc")).toHaveTextContent("T");
        expect(header.querySelector("img")).toBeNull();
    });

    it("a token with a logo shows it, not the letter disc", () => {
        renderHeader();

        const header = screen.getByTestId("token-header");
        expect(within(header).queryByTestId("token-letter-disc")).not.toBeInTheDocument();
        expect(within(header).getByAltText("TOK token logo")).toHaveAttribute("src", TOK.logo);
    });
});
