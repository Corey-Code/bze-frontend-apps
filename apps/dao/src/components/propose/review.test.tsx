import {describe, expect, it} from "vitest";
import {render, screen} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import {SizeMeter} from "./review";

const renderMeter = (size: number, count = 1) => render(
    <ChakraProvider value={defaultSystem}>
        <SizeMeter size={size} max={20000} count={count} maxActions={16} />
    </ChakraProvider>,
);

describe("SizeMeter", () => {
    it("shows nothing below 80% of the byte limit: no counter, no bar", () => {
        const {container} = renderMeter(15999, 16);
        expect(screen.queryByTestId("size-meter")).toBeNull();
        expect(screen.queryByRole("meter")).toBeNull();
        expect(container).not.toHaveTextContent(/bytes|actions/);
    });

    it("from 80 % it warns, with the bytes", () => {
        renderMeter(16400);
        expect(screen.getByTestId("size-meter")).toHaveAttribute("data-level", "near");
        expect(screen.getByTestId("size-text")).toHaveTextContent(/^Actions are near the size limit \(16,400 of 20,000 bytes\)\.$/);
    });

    it("over the bytes limit: the danger line", () => {
        renderMeter(21400);
        expect(screen.getByTestId("size-meter")).toHaveAttribute("data-level", "over");
        expect(screen.getByRole("alert")).toHaveTextContent(/^21,400 of 20,000 bytes: remove an action or make one smaller$/);
    });

    it("over the action count: the danger line", () => {
        renderMeter(100, 17);
        expect(screen.getByTestId("size-meter")).toHaveAttribute("data-level", "over");
        expect(screen.getByRole("alert")).toHaveTextContent(/^17 of 16 actions: remove an action$/);
    });
});
