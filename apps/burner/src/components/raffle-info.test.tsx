import { describe, it, expect } from "vitest";
import type { ReactNode } from "react";
import { render } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { RaffleInfo } from "./raffle-info";

const renderInfo = () => render(<RaffleInfo />, {
    wrapper: ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>,
});

describe("RaffleInfo", () => {
    it("tells where a contribution goes: into the pot, winners paid from it, the rest burned at the end", () => {
        const { container } = renderInfo();

        expect(container.textContent).toContain("Contributions go into the pot. Winners are paid from it. What is left when the raffle ends is burned.");
        expect(container.textContent).toContain("most contributions don't win");
    });

    it("never says a contribution is burned at once, nor speaks of tickets or gambling", () => {
        const { container } = renderInfo();
        const text = container.textContent ?? "";

        expect(text).not.toMatch(/permanently removed from circulation/i);
        expect(text).not.toMatch(/all tokens eventually get burned/i);
        expect(text).not.toMatch(/by (permanently )?burning tokens/i);
        expect(text).not.toMatch(/ticket|gambl/i);
    });
});
