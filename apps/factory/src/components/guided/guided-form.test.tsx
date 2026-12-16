import { describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/hooks/useNavigation", () => ({ useNavigation: () => ({ navigate: vi.fn() }) }));

import { GuidedForm } from "./guided-form";
import { Question } from "./question";

const wrapper = ({ children }: { children: ReactNode }) => <ChakraProvider value={defaultSystem}>{children}</ChakraProvider>;

const renderForm = (locked?: boolean) => render(
    <GuidedForm
        title="Create a token"
        status={<span>Draft saved in this browser</span>}
        aside={<div data-testid="aside">You will pay</div>}
        locked={locked}
    >
        <Question number={1} total={2} title="Details" state="done" summary="Honey · HONEY" onEdit={vi.fn()} />
    </GuidedForm>,
    { wrapper },
);

describe("GuidedForm", () => {
    it("shows the draft status, the aside and the finished steps' Edit", () => {
        renderForm();
        expect(screen.getByText("Draft saved in this browser")).toBeInTheDocument();
        expect(screen.getByTestId("aside")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Edit Details" })).toBeInTheDocument();
    });

    it("locked (a transaction panel is up): no draft status, no aside, no Edit; the answers stay", () => {
        renderForm(true);
        expect(screen.queryByText("Draft saved in this browser")).not.toBeInTheDocument();
        expect(screen.queryByTestId("aside")).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Edit Details" })).not.toBeInTheDocument();
        expect(screen.getByRole("region", { name: "Details" })).toHaveTextContent("Honey · HONEY");
    });
});
