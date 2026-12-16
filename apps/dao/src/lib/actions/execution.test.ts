import {describe, expect, it} from "vitest";
import type {EncodeObject} from "@bze/bzejs/types";
import {Any} from "@bze/bzejs/google/protobuf/any";
import {buildAcceptAdminNominationMsg, buildAdminExecuteMsg, buildUpdateDaoMetadataMsg} from "@bze/bze-ui-kit";
import {DAO_ADDRESS, OTHER, SUB_ADDRESS, THIRD} from "@/test/composer-fixtures";
import {ADMIN_EXECUTE_TYPE, inspectExecution, MAX_EXECUTION_DEPTH} from "./execution";

const send = (): EncodeObject => ({
    typeUrl: "/cosmos.bank.v1beta1.MsgSend",
    value: {fromAddress: DAO_ADDRESS, toAddress: OTHER, amount: [{denom: "ubze", amount: "5"}]},
});
const rename = (): EncodeObject => buildUpdateDaoMetadataMsg({daoAddress: DAO_ADDRESS, daoId: "4", name: "x", description: ""});
const grant = (): EncodeObject => ({
    typeUrl: "/cosmos.authz.v1beta1.MsgGrant",
    // packed the way the app packs (`Any.fromPartial`): bzejs 4.0.2 no longer reads a bare {typeUrl, value} here
    value: {granter: DAO_ADDRESS, grantee: OTHER, grant: {authorization: Any.fromPartial({typeUrl: "/cosmos.authz.v1beta1.GenericAuthorization", value: new Uint8Array()})}},
});
const exec = (...msgs: EncodeObject[]): EncodeObject => buildAdminExecuteMsg({admin: DAO_ADDRESS, daoId: "7", msgs});
const nest = (levels: number, inner: EncodeObject = send()): EncodeObject => (levels === 0 ? inner : exec(nest(levels - 1, inner)));

describe("inspectExecution", () => {
    it("a plain list runs one execution deep", () => {
        expect(inspectExecution([send(), rename(), buildAcceptAdminNominationMsg({nominee: DAO_ADDRESS, daoId: "9"})])).toEqual({ok: true, depth: 1});
    });

    it("counts the admin executes nested inside each other, along the deepest branch", () => {
        expect(inspectExecution([nest(1)])).toEqual({ok: true, depth: 2});
        expect(inspectExecution([send(), nest(3), nest(1)])).toEqual({ok: true, depth: 4});
        expect(MAX_EXECUTION_DEPTH).toBe(5);
        expect(inspectExecution([nest(MAX_EXECUTION_DEPTH - 1)])).toEqual({ok: true, depth: MAX_EXECUTION_DEPTH});
        expect(inspectExecution([nest(MAX_EXECUTION_DEPTH)])).toEqual({ok: true, depth: MAX_EXECUTION_DEPTH + 1});
    });

    it.each([
        ["an authz grant", () => grant(), /MsgGrant.*the chain refuses/],
        ["an authz exec", (): EncodeObject => ({typeUrl: "/cosmos.authz.v1beta1.MsgExec", value: {grantee: DAO_ADDRESS, msgs: []}}), /MsgExec.*the chain refuses/],
        ["a fee allowance", (): EncodeObject => ({typeUrl: "/cosmos.feegrant.v1beta1.MsgGrantAllowance", value: {granter: DAO_ADDRESS, grantee: OTHER}}), /MsgGrantAllowance.*the chain refuses/],
        ["a settle message", (): EncodeObject => ({typeUrl: "/bze.dao.MsgSettleProposal", value: {sender: DAO_ADDRESS, proposalId: 3n}}), /settle message/],
    ])("refuses %s, at the top and inside a nested admin execute", (_name, make, message) => {
        const top = inspectExecution([send(), make()]);
        expect(top).toMatchObject({ok: false, index: 1, error: expect.stringMatching(message)});
        const nested = inspectExecution([nest(1, make())]);
        expect(nested).toMatchObject({ok: false, index: 0, error: expect.stringMatching(/message 1 inside it/)});
        expect(nested.ok === false && nested.error).toMatch(message);
    });

    it("a message it cannot read back is an error, never skipped", () => {
        expect(inspectExecution([{typeUrl: "/not.a.Type", value: {}}])).toMatchObject({ok: false, index: 0, error: expect.stringMatching(/could not be read back/)});
    });

    it("knows the type it counts", () => {
        expect(ADMIN_EXECUTE_TYPE).toBe(exec(send()).typeUrl);
        expect(SUB_ADDRESS).toBeTruthy();
    });
});

describe("inspectExecution: who signs, at every level", () => {
    const sendFrom = (from: string): EncodeObject => ({typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: {fromAddress: from, toAddress: OTHER, amount: [{denom: "ubze", amount: "5"}]}});
    const asDao = (...msgs: EncodeObject[]) => buildAdminExecuteMsg({admin: DAO_ADDRESS, daoId: "7", msgs});
    const signing = {dao: DAO_ADDRESS, addressOf: (id: string) => (id === "7" ? SUB_ADDRESS : undefined)};

    it("passes messages signed by the DAO that runs them: the top DAO, then the target of each nested execute", () => {
        expect(inspectExecution([sendFrom(DAO_ADDRESS), asDao(sendFrom(SUB_ADDRESS))], signing)).toEqual({ok: true, depth: 2});
    });

    it("refuses a foreign signer below the top level, which only the chain's own check would catch", () => {
        const result = inspectExecution([asDao(sendFrom(THIRD))], signing);
        expect(result).toMatchObject({ok: false, index: 0, error: expect.stringMatching(/message 1 inside it is signed by .*must be signed by that DAO only/)});
        // the top DAO's own signature is not the sub-DAO's
        expect(inspectExecution([asDao(sendFrom(DAO_ADDRESS))], signing)).toMatchObject({ok: false});
    });

    it("refuses a foreign signer at depth 2", () => {
        const deep = asDao(buildAdminExecuteMsg({admin: SUB_ADDRESS, daoId: "8", msgs: [sendFrom(THIRD)]}));
        const known = {...signing, addressOf: (id: string) => ({"7": SUB_ADDRESS, "8": OTHER}[id])};
        expect(inspectExecution([deep], known)).toMatchObject({ok: false, error: expect.stringMatching(/message 1 inside it, message 1 inside it is signed by/)});
    });

    it("refuses a nested DAO whose account is not known, never passes it", () => {
        expect(inspectExecution([asDao(sendFrom(SUB_ADDRESS))], {...signing, addressOf: () => undefined})).toMatchObject({ok: false, error: expect.stringMatching(/not known here/)});
    });

    it("a top-level message signed by someone else is refused too", () => {
        expect(inspectExecution([sendFrom(OTHER)], signing)).toMatchObject({ok: false, index: 0});
    });
});
