// Who may use the guardian forms. The chain checks the signer of every guardian
// message, so the page only spares a wrong wallet a refused transaction: it
// locks the forms on a *confirmed* mismatch and never on a failed read. This is
// an incident tool, and a node that cannot answer must not lock the guardian out.

/** x/guardian params as the page read them. */
export type GuardianParamsResult =
    | {status: "loading"}
    | {status: "failed"; error: string}
    /** `guardian` is "" when governance set none. */
    | {status: "ok"; guardian: string};

export type GuardianGate =
    /** No wallet: nothing can be signed yet. */
    | {kind: "no-wallet"; formsEnabled: false}
    | {kind: "loading"; formsEnabled: true}
    /** The params could not be read: the forms stay usable, the chain decides. */
    | {kind: "unknown"; formsEnabled: true; error: string}
    | {kind: "match"; formsEnabled: true}
    | {kind: "mismatch"; formsEnabled: false; guardian: string}
    /** Governance set no guardian: only the governance authority can sign these messages. */
    | {kind: "none"; formsEnabled: false};

/** Bech32 addresses compare case-insensitively (a valid one is all lower or all upper case). */
export const sameAddress = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

export function guardianGate(params: GuardianParamsResult, address: string | undefined): GuardianGate {
    if (!address) return {kind: "no-wallet", formsEnabled: false};
    switch (params.status) {
        case "loading":
            return {kind: "loading", formsEnabled: true};
        case "failed":
            return {kind: "unknown", formsEnabled: true, error: params.error};
        case "ok":
            if (params.guardian === "") return {kind: "none", formsEnabled: false};
            return sameAddress(params.guardian, address)
                ? {kind: "match", formsEnabled: true}
                : {kind: "mismatch", formsEnabled: false, guardian: params.guardian};
    }
}
