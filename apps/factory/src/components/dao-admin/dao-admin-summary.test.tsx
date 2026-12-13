import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
    useDaoAdmin: vi.fn<(address?: string) => { dao: undefined }>(() => ({ dao: undefined })),
    validate: vi.fn(),
}));

vi.mock("@/hooks/useDaoAdmin", () => ({
    useDaoAdmin: (address?: string) => m.useDaoAdmin(address),
    useDaoController: () => undefined,
}));
vi.mock("@bze/bze-ui-kit", async (importActual) => {
    const actual = await importActual<typeof import("@bze/bze-ui-kit")>();
    m.validate.mockImplementation(actual.validateBZEBech32Address);
    return { ...actual, validateBZEBech32Address: (address: string) => m.validate(address) };
});

import { DaoAddressNote } from "@/components/dao-admin/dao-admin-summary";

const VALID = "bze1prm55vzlp5u6excqdunwlm4tw254cq94fl9jwy";

describe("DaoAddressNote", () => {
    beforeEach(() => {
        m.useDaoAdmin.mockClear();
        m.validate.mockClear();
    });

    it("an empty (or blank) field is not checked and asks about no DAO", () => {
        const { container, rerender } = render(<DaoAddressNote address="" />);
        rerender(<DaoAddressNote address="   " />);
        expect(m.validate).not.toHaveBeenCalled();
        expect(m.useDaoAdmin).toHaveBeenCalled();
        for (const [address] of m.useDaoAdmin.mock.calls) expect(address).toBeUndefined();
        expect(container).toBeEmptyDOMElement();
    });

    it("an invalid address asks about no DAO", () => {
        render(<DaoAddressNote address="bze1short" />);
        expect(m.validate).toHaveBeenCalledWith("bze1short");
        for (const [address] of m.useDaoAdmin.mock.calls) expect(address).toBeUndefined();
    });

    it("a valid address, trimmed, is looked up", () => {
        render(<DaoAddressNote address={`  ${VALID} `} />);
        expect(m.useDaoAdmin).toHaveBeenLastCalledWith(VALID);
    });
});
