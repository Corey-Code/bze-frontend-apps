import type {ReactNode} from "react";
import {describe, expect, it} from "vitest";
import {render, screen} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import {SettleButton} from "./state-card";

const wrap = (ui: ReactNode) => render(<ChakraProvider value={defaultSystem}>{ui}</ChakraProvider>);

describe("SettleButton", () => {
    it("has white text on the amber in light mode, so it is readable", () => {
        wrap(<SettleButton data-testid="settle">Settle now</SettleButton>);
        expect(screen.getByTestId("settle")).toHaveStyle({color: "#FFFFFF"});
    });

    it("keeps its dark text in dark mode", () => {
        wrap(<div className="dark"><SettleButton data-testid="settle">Settle now</SettleButton></div>);
        expect(screen.getByTestId("settle")).toHaveStyle({color: "#1A1200"});
    });
});
