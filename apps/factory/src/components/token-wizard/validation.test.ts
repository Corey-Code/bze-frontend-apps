import { describe, it, expect } from "vitest";

import {
    MAX_DESCRIPTION_LENGTH,
    MAX_NAME_LENGTH,
    MAX_SUBDENOM_LENGTH,
    MAX_SYMBOL_LENGTH,
    MIN_SUBDENOM_LENGTH,
    checkTokenIdentity,
    suggestSubdenom,
    validateAdminAddress,
    validateAmount,
    validateDescription,
    validateInitialSupply,
    validateName,
    validateSubdenom,
    validateSymbol,
} from "./validation";

describe("suggestSubdenom", () => {
    it("prefixes a sanitised, lowercased symbol with 'u'", () => {
        expect(suggestSubdenom("HONEY")).toBe("uhoney");
        expect(suggestSubdenom("MyToken")).toBe("umytoken");
    });

    it("strips characters outside [a-z0-9.-]", () => {
        expect(suggestSubdenom("A B$C")).toBe("uabc");
    });

    it("is empty when nothing survives sanitisation", () => {
        expect(suggestSubdenom("$$$")).toBe("");
        expect(suggestSubdenom("")).toBe("");
    });

    it("always yields a subdenom the chain accepts for any valid symbol", () => {
        for (const symbol of ["ABC", "abc", "Z99", "Bze2", "A".repeat(MAX_SYMBOL_LENGTH)]) {
            expect(validateSymbol(symbol)).toBe("");
            expect(validateSubdenom(suggestSubdenom(symbol))).toBe("");
        }
    });
});

describe("validateName", () => {
    it("accepts a normal name", () => {
        expect(validateName("Honey Token")).toBe("");
    });

    it("requires a non-blank name", () => {
        expect(validateName("")).toBe("Name is required.");
        expect(validateName("   ")).toBe("Name is required.");
    });

    it("enforces the minimum length after trimming", () => {
        expect(validateName("A")).toBe("Name must be at least 2 characters.");
    });

    it("enforces the maximum length", () => {
        expect(validateName("x".repeat(MAX_NAME_LENGTH + 1))).toBe(
            `Name must be at most ${MAX_NAME_LENGTH} characters.`,
        );
    });
});

describe("validateSymbol", () => {
    it("accepts a valid symbol", () => {
        expect(validateSymbol("HONEY")).toBe("");
        expect(validateSymbol("Bze2")).toBe("");
    });

    it("requires a symbol", () => {
        expect(validateSymbol("")).toBe("Ticker is required.");
    });

    it("enforces min and max length", () => {
        expect(validateSymbol("A")).toBe("Ticker must be at least 3 characters.");
        // The lowercased symbol becomes the metadata display denom, which the chain
        // validates with sdk.ValidateDenom (minimum 3 characters).
        expect(validateSymbol("AB")).toBe("Ticker must be at least 3 characters.");
        expect(validateSymbol("ABC")).toBe("");
        expect(validateSymbol("A".repeat(MAX_SYMBOL_LENGTH + 1))).toBe(
            `Ticker must be at most ${MAX_SYMBOL_LENGTH} characters.`,
        );
    });

    it("must start with a letter and be alphanumeric", () => {
        const err = "Ticker must start with a letter and contain only letters and digits.";
        expect(validateSymbol("1AB")).toBe(err);
        expect(validateSymbol("A-B")).toBe(err);
    });
});

describe("validateSubdenom", () => {
    it("accepts a valid subdenom", () => {
        expect(validateSubdenom("uhoney")).toBe("");
        expect(validateSubdenom("u.token-1")).toBe("");
        expect(validateSubdenom("abc")).toBe("");
    });

    it("requires a subdenom", () => {
        expect(validateSubdenom("")).toBe("Subdenom is required.");
    });

    it("enforces the maximum length", () => {
        expect(validateSubdenom("u".repeat(MAX_SUBDENOM_LENGTH + 1))).toBe(
            `Subdenom must be at most ${MAX_SUBDENOM_LENGTH} characters.`,
        );
    });

    it("rejects underscores and slashes with a specific message", () => {
        expect(validateSubdenom("u_token")).toBe('Subdenom cannot contain "_" or "/".');
        expect(validateSubdenom("u/token")).toBe('Subdenom cannot contain "_" or "/".');
    });

    it("rejects other disallowed characters", () => {
        expect(validateSubdenom("u token")).toBe(
            "Subdenom can only contain letters, digits, dots, and dashes.",
        );
    });

    // bze v8.3.0 (BZE-215) runs sdk.ValidateDenom on the subdenom in CheckTx.
    it("enforces the chain's minimum length", () => {
        expect(validateSubdenom("ab")).toBe(
            `Subdenom must be at least ${MIN_SUBDENOM_LENGTH} characters.`,
        );
    });

    it("must start with a letter", () => {
        for (const subdenom of ["2mars", "1000000000", ".abc", "-abc"]) {
            expect(validateSubdenom(subdenom)).toBe("Subdenom must start with a letter.");
        }
    });
});

describe("validateDescription", () => {
    it("accepts an empty or normal description", () => {
        expect(validateDescription("")).toBe("");
        expect(validateDescription("A community token.")).toBe("");
    });

    it("enforces the maximum length", () => {
        expect(validateDescription("x".repeat(MAX_DESCRIPTION_LENGTH + 1))).toBe(
            `Description must be at most ${MAX_DESCRIPTION_LENGTH} characters.`,
        );
    });
});

describe("validateAmount", () => {
    it("accepts a positive integer or decimal within the decimals budget", () => {
        expect(validateAmount("100", 6)).toBe("");
        expect(validateAmount("1.5", 6)).toBe("");
        expect(validateAmount("0.000001", 6)).toBe("");
    });

    it("requires an amount", () => {
        expect(validateAmount("", 6)).toBe("Amount is required.");
        expect(validateAmount("   ", 6)).toBe("Amount is required.");
    });

    it("rejects non-numeric or signed input", () => {
        expect(validateAmount("abc", 6)).toBe("Enter a valid positive number.");
        expect(validateAmount("1.2.3", 6)).toBe("Enter a valid positive number.");
        expect(validateAmount("-5", 6)).toBe("Enter a valid positive number.");
    });

    it("rejects zero", () => {
        expect(validateAmount("0", 6)).toBe("Amount must be greater than zero.");
        expect(validateAmount("0.000", 6)).toBe("Amount must be greater than zero.");
    });

    it("rejects more fractional digits than the token's decimals", () => {
        expect(validateAmount("1.1234567", 6)).toBe(
            "At most 6 decimal places (the token's decimals).",
        );
        expect(validateAmount("1.12", 2)).toBe("");
        expect(validateAmount("1.123", 2)).toBe(
            "At most 2 decimal places (the token's decimals).",
        );
    });
});

describe("validateInitialSupply", () => {
    it("accepts a valid supply", () => {
        expect(validateInitialSupply("1000000", 6)).toBe("");
    });

    it("re-labels the amount error for the supply field", () => {
        expect(validateInitialSupply("", 6)).toBe("Initial supply is required.");
        expect(validateInitialSupply("0", 6)).toBe("Initial supply must be greater than zero.");
    });

    it("leaves messages without the word 'Amount' unchanged", () => {
        expect(validateInitialSupply("abc", 6)).toBe("Enter a valid positive number.");
    });
});

describe("validateAdminAddress", () => {
    const OWN = "bze1z3mkcr2jz424w6m49frgjmy9uhlrx69phqwg3l";
    const OTHER = "bze13gzq40che93tgfm9kzmkpjamah5nj0j73pyhqk";

    it("accepts another BZE address, trimmed", () => {
        expect(validateAdminAddress(OTHER, OWN)).toBe("");
        expect(validateAdminAddress(`  ${OTHER} `, OWN)).toBe("");
        expect(validateAdminAddress(OTHER, undefined)).toBe("");
    });

    it("requires an address", () => {
        expect(validateAdminAddress("  ", OWN)).toBe("Enter the address that becomes the admin.");
    });

    it("rejects malformed and foreign addresses", () => {
        expect(validateAdminAddress("bze1nope", OWN)).toBe("Invalid address");
        expect(validateAdminAddress("cosmos1z3mkcr2jz424w6m49frgjmy9uhlrx69ptcgwkr", OWN)).not.toBe("");
    });

    it("refuses the connected wallet", () => {
        expect(validateAdminAddress(OWN, OWN)).toBe("That's your own wallet. Pick My wallet instead.");
    });
});

describe("checkTokenIdentity", () => {
    const known = [
        { ticker: "BZE", name: "BeeZee", verified: true },
        { ticker: "ATOM", name: "Cosmos Hub", verified: true },
        { ticker: "VDL", name: "Vidulum", verified: true },
        { ticker: "HONEY", name: "Honey", verified: false },
    ];

    it("blocks the native ticker and name, case-insensitively", () => {
        const result = checkTokenIdentity("  beeZEE ", "bze", known);
        expect(result.nameError).toBe("BeeZee is the name of the chain's native token. Pick another one.");
        expect(result.symbolError).toBe("BZE is the ticker of BeeZee, the chain's native token. Pick another one.");
        expect(result.warnings).toEqual([]);
    });

    it("blocks the native ticker and name even before the asset list loads", () => {
        const result = checkTokenIdentity("BeeZee", "BZE", []);
        expect(result.nameError).not.toBe("");
        expect(result.symbolError).not.toBe("");
    });

    it("warns, without an error, when the ticker or name is a verified token's", () => {
        const result = checkTokenIdentity("vidulum", "atom", known);
        expect(result.nameError).toBe("");
        expect(result.symbolError).toBe("");
        expect(result.warnings).toEqual([
            "ATOM is already the ticker of Cosmos Hub (verified). Holders may confuse the two.",
            "Vidulum is already the name of VDL (verified). Holders may confuse the two.",
        ]);
    });

    it("ignores unverified tokens, unrelated names and empty values", () => {
        expect(checkTokenIdentity("Honey", "HONEY", known)).toEqual({ nameError: "", symbolError: "", warnings: [] });
        expect(checkTokenIdentity("Bumblebee", "BUMBLE", known)).toEqual({ nameError: "", symbolError: "", warnings: [] });
        expect(checkTokenIdentity("", "", known)).toEqual({ nameError: "", symbolError: "", warnings: [] });
    });

    it("names an LP share match as a pool share, not as a verified token", () => {
        const withLp = [...known, { ticker: "ATOM/BZE LP", name: "ATOM/BZE LP Shares", verified: true, type: "LP" }];
        const result = checkTokenIdentity("atom/bze lp shares", "HONEY", withLp);
        expect(result.nameError).toBe("");
        expect(result.warnings).toEqual([
            "ATOM/BZE LP Shares is already the name of a BZE pool share. Holders may confuse the two.",
        ]);
        expect(checkTokenIdentity("Honey", "atom/bze lp", withLp).warnings).toEqual([
            "ATOM/BZE LP is already the ticker of a BZE pool share. Holders may confuse the two.",
        ]);
    });

    it("keeps the verified wording for a verified token next to an LP share", () => {
        const withLp = [...known, { ticker: "ATOM/BZE LP", name: "ATOM/BZE LP Shares", verified: true, type: "LP" }];
        expect(checkTokenIdentity("Vidulum", "ATOM", withLp).warnings).toEqual([
            "ATOM is already the ticker of Cosmos Hub (verified). Holders may confuse the two.",
            "Vidulum is already the name of VDL (verified). Holders may confuse the two.",
        ]);
    });

    it("never compares the edited token with itself, but still with the others", () => {
        const listed = [...known, { denom: "factory/bze1x/uvdl", ticker: "VDL", name: "Vidulum", verified: true }];
        expect(checkTokenIdentity("Vidulum", "", listed.slice(3), "factory/bze1x/uvdl").warnings).toEqual([]);
        expect(checkTokenIdentity("Cosmos Hub", "", listed, "factory/bze1x/uvdl").warnings).toEqual([
            "Cosmos Hub is already the name of ATOM (verified). Holders may confuse the two.",
        ]);
        expect(checkTokenIdentity("BeeZee", "", listed, "factory/bze1x/uvdl").nameError).not.toBe("");
    });

    it("tolerates listed tokens without a ticker or name", () => {
        expect(checkTokenIdentity("Honey", "HONEY", [{ verified: true }]).warnings).toEqual([]);
    });
});
