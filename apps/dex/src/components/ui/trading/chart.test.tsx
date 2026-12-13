import { describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { render } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { HIVE_GLOW_DARK } from "@bze/bze-ui-kit";

// The chart library draws on a canvas jsdom does not have: it is mocked to record the options the
// chart is created with. The colour mode is pinned to dark.
const { createChart } = vi.hoisted(() => {
    const series = () => ({ priceScale: () => ({ applyOptions: () => {} }), setData: () => {} });
    const chart = {
        addSeries: () => series(),
        timeScale: () => ({ setVisibleRange: () => {} }),
        resize: () => {},
        remove: () => {},
    };
    return { createChart: vi.fn(() => chart) };
});
vi.mock("lightweight-charts", () => ({
    ColorType: { Solid: "solid" },
    CandlestickSeries: "candlestick",
    HistogramSeries: "histogram",
    createChart,
}));
vi.mock("@/components/ui/color-mode", () => ({
    useColorModeValue: <T,>(_light: T, dark: T) => dark,
}));

import { LightweightChart } from "./chart";

const wrapper = ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>;

describe("LightweightChart", () => {
    it("draws the vertical grid lines in the same theme colour as the horizontal ones", () => {
        const priceData = [{ open: 1, high: 2, low: 1, close: 2, time: 1_700_000_000, value: 5 }];
        render(<LightweightChart priceData={priceData} chartType="1D" />, { wrapper });

        expect(createChart).toHaveBeenCalled();
        const options = (createChart.mock.calls[0] as unknown[])[1] as { grid: { horzLines: { color: string }; vertLines: { color: string } } };
        expect(options.grid.horzLines.color).toBe(HIVE_GLOW_DARK.inset);
        expect(options.grid.vertLines.color).toBe(HIVE_GLOW_DARK.inset);
    });
});
