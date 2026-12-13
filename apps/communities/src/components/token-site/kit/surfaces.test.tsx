import {describe, expect, it} from "vitest";
import {render, screen} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import {forbidNetwork} from "@bze/vitest-preset/no-network";

import {TsNotice} from "./index";

forbidNetwork();

function notice(tone?: "info" | "warning" | "danger") {
    render(
        <ChakraProvider value={defaultSystem}>
            <TsNotice tone={tone}>Heads up</TsNotice>
        </ChakraProvider>,
    );
    return screen.getByRole("note");
}

describe("TsNotice", () => {
    it("is an info tint without an icon by default", () => {
        const el = notice();
        expect(el).toHaveAttribute("data-tone", "info");
        expect(el.querySelector("svg")).toBeNull();
        expect(el).toHaveTextContent("Heads up");
    });

    it("draws the warning tone with the warning icon", () => {
        const el = notice("warning");
        expect(el).toHaveAttribute("data-tone", "warning");
        expect(el.querySelector("svg")).not.toBeNull();
        expect(el).toHaveTextContent("Heads up");
    });

    it("keeps the danger tone with its icon", () => {
        const el = notice("danger");
        expect(el).toHaveAttribute("data-tone", "danger");
        expect(el.querySelector("svg")).not.toBeNull();
    });
});
