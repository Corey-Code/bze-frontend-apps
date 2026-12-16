import {describe, expect, it} from "vitest";
import {packDaoMsgs} from "@bze/bze-ui-kit";
import {ctxWith, DAO, DAO_ADDRESS, OTHER, WALLET} from "@/test/composer-fixtures";
import {customEntry, customPlaceholder, firstMismatch, MAX_CUSTOM_JSON_CHARS, parseCustomMessage} from "./custom";

const SEND = "/cosmos.bank.v1beta1.MsgSend";
const send = (over: Record<string, unknown> = {}) =>
    JSON.stringify({"@type": SEND, from_address: DAO_ADDRESS, to_address: OTHER, amount: [{denom: "ubze", amount: "5"}], ...over});

describe("a custom message", () => {
    it("decodes through the codec and reads back what would be signed", () => {
        const result = parseCustomMessage(send(), ctxWith());
        expect(result).toMatchObject({
            ok: true,
            typeUrl: SEND,
            json: {"@type": SEND, from_address: DAO_ADDRESS, to_address: OTHER, amount: [{denom: "ubze", amount: "5"}]},
        });
        if (result.ok) expect(packDaoMsgs([result.msg])).toHaveLength(1);
    });

    it("accepts the signer in another letter case", () => {
        expect(parseCustomMessage(send({from_address: DAO_ADDRESS.toUpperCase()}), ctxWith()).ok).toBe(true);
    });

    it.each([
        ["", /Paste the message/],
        ["{", /not valid JSON/],
        ["[1]", /one JSON object/],
        ["5", /one JSON object/],
        ["null", /one JSON object/],
        [JSON.stringify({from_address: "x"}), /"@type"/],
        [JSON.stringify({"@type": "MsgSend"}), /"@type"/],
        [JSON.stringify({"@type": "/cosmos.bank.v1beta1.MsgNope"}), /cannot encode/],
    ])("refuses %j", (text, message) => {
        const result = parseCustomMessage(text, ctxWith());
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error).toMatch(message);
    });

    it("refuses a message that is too long before parsing it", () => {
        const result = parseCustomMessage(" ".repeat(10) + "x".repeat(MAX_CUSTOM_JSON_CHARS + 1), ctxWith());
        expect(result).toEqual({ok: false, error: expect.stringMatching(/far larger/)});
    });

    it("requires the DAO to be the signer: another account, or none", () => {
        const other = parseCustomMessage(send({from_address: WALLET}), ctxWith());
        expect(other).toEqual({ok: false, error: expect.stringContaining(`"from_address" is ${WALLET}`)});
        const none = parseCustomMessage(send({from_address: ""}), ctxWith());
        expect(none).toEqual({ok: false, error: expect.stringContaining(`Set "from_address" to the DAO's address`)});
    });

    it("checks every input of a multi-send", () => {
        const body = (second: string) => JSON.stringify({
            "@type": "/cosmos.bank.v1beta1.MsgMultiSend",
            inputs: [{address: DAO_ADDRESS, coins: [{denom: "ubze", amount: "1"}]}, {address: second, coins: [{denom: "ubze", amount: "1"}]}],
            outputs: [{address: OTHER, coins: [{denom: "ubze", amount: "2"}]}],
        });
        expect(parseCustomMessage(body(DAO_ADDRESS), ctxWith()).ok).toBe(true);
        expect(parseCustomMessage(body(WALLET), ctxWith())).toMatchObject({ok: false});
    });

    it("reads the module-specific signer fields (creator, authority, delegator)", () => {
        const delegate = (who: string) => JSON.stringify({"@type": "/cosmos.staking.v1beta1.MsgDelegate", delegator_address: who, validator_address: "bzevaloper1x", amount: {denom: "ubze", amount: "1"}});
        expect(parseCustomMessage(delegate(DAO_ADDRESS), ctxWith()).ok).toBe(true);
        expect(parseCustomMessage(delegate(WALLET), ctxWith()).ok).toBe(false);
        const mint = (who: string) => JSON.stringify({"@type": "/bze.tokenfactory.MsgMint", creator: who, coins: "5factory/x/y"});
        expect(parseCustomMessage(mint(WALLET), ctxWith())).toMatchObject({ok: false, error: expect.stringContaining('"creator"')});
    });

    it("refuses a DAO admin-executing itself, accepts it for another DAO", () => {
        const exec = (daoId: string) => JSON.stringify({"@type": "/bze.dao.MsgAdminExecute", admin: DAO_ADDRESS, dao_id: daoId, msgs: []});
        expect(parseCustomMessage(exec(DAO.id), ctxWith())).toEqual({ok: false, error: expect.stringMatching(/cannot run messages as itself/)});
        expect(parseCustomMessage(exec("9"), ctxWith()).ok).toBe(true);
    });

    it("refuses a field the type does not have: camelCase or a typo is never silently dropped", () => {
        const result = parseCustomMessage(send({toAddress: OTHER, memo_text: "hi"}), ctxWith());
        expect(result).toEqual({ok: false, error: expect.stringMatching(/"toAddress" is not a field of this type/)});
        // an explicit default is not an unknown field
        expect(parseCustomMessage(send({}), ctxWith()).ok).toBe(true);
    });

    it("refuses a body the codec cannot read", () => {
        const result = parseCustomMessage(send({amount: "5ubze"}), ctxWith());
        expect(result.ok).toBe(false);
    });

    it("is an entry whose validate and build agree", () => {
        const fields = {json: send()};
        expect(customEntry.validate(fields, ctxWith())).toBeUndefined();
        expect(customEntry.build(fields, ctxWith()).typeUrl).toBe(SEND);
        expect(customEntry.validate({json: ""}, ctxWith())).toMatch(/Paste the message/);
        expect(() => customEntry.build({json: "{"}, ctxWith())).toThrow();
        expect(customEntry.initialFields(ctxWith())).toEqual({json: ""});
    });

    it("shows a placeholder, not a value: an untouched editor is never a valid message", () => {
        expect(JSON.parse(customPlaceholder(DAO_ADDRESS))).toMatchObject({"@type": SEND, from_address: DAO_ADDRESS});
        expect(customEntry.validate({json: ""}, ctxWith())).toMatch(/Paste the message/);
    });

    describe("a settle message can never run in a proposal", () => {
        const SETTLE_TYPE = "/bze.dao.MsgSettleProposal";

        it("is refused on its own, even signed by the DAO", () => {
            const text = JSON.stringify({"@type": SETTLE_TYPE, sender: DAO_ADDRESS, proposal_id: "3"});
            expect(parseCustomMessage(text, ctxWith())).toEqual({ok: false, error: expect.stringMatching(/cannot run a settle message/)});
        });

        it("is refused inside an authz exec, at any depth", () => {
            const inner = {"@type": SETTLE_TYPE, sender: DAO_ADDRESS, proposal_id: "3"};
            const exec = (msgs: unknown) => JSON.stringify({"@type": "/cosmos.authz.v1beta1.MsgExec", grantee: DAO_ADDRESS, msgs});
            expect(parseCustomMessage(exec([inner]), ctxWith())).toEqual({ok: false, error: expect.stringMatching(/not even inside an authz exec/)});
            const nested = {"@type": "/cosmos.authz.v1beta1.MsgExec", grantee: DAO_ADDRESS, msgs: [inner]};
            expect(parseCustomMessage(exec([nested]), ctxWith())).toMatchObject({ok: false, error: expect.stringMatching(/settle/)});
        });
    });

    describe("numbers JSON cannot hold exactly", () => {
        it("refuses an integer above 2^53 - 1 instead of reading it rounded", () => {
            const result = parseCustomMessage(send({amount: [{denom: "ubze", amount: 9007199254740993}]}), ctxWith());
            expect(result).toEqual({ok: false, error: expect.stringContaining('"amount[0].amount" is a number JSON cannot hold exactly')});
            expect(result.ok === false && result.error).toMatch(/write it as a string/);
        });

        it("refuses 2^53 itself and a number that is not whole", () => {
            expect(parseCustomMessage(send({extra: 9007199254740992}), ctxWith()).ok).toBe(false);
            expect(parseCustomMessage(send({amount: [{denom: "ubze", amount: 1.5}]}), ctxWith())).toMatchObject({ok: false, error: expect.stringContaining("write it as a string")});
        });

        it("accepts the largest safe integer, and the same value as a string", () => {
            const enumField = JSON.stringify({"@type": "/bze.dao.MsgUpdateMembers", authority: DAO_ADDRESS, dao_id: 9007199254740991, add: [OTHER]});
            expect(parseCustomMessage(enumField, ctxWith()).ok).toBe(true);
            expect(parseCustomMessage(send({amount: [{denom: "ubze", amount: "9007199254740993"}]}), ctxWith()).ok).toBe(true);
        });
    });

    describe("what is typed is what the chain would read", () => {
        const config = (over: Record<string, unknown> = {}) => ({
            min_quorum: "0.4", threshold: "0.5", voting_period: "259200000000000", allow_expedite: false, expedited_period: "0",
            expedite_quorum: "0.5", expedite_threshold: "0.6", open_submission: false, deposit_refund_policy: 2,
            cost_destination: 1, kept_deposit_destination: 0, ...over,
        });
        const update = (cfg: Record<string, unknown>) => JSON.stringify({"@type": "/bze.dao.MsgUpdateDaoConfig", authority: DAO_ADDRESS, dao_id: "4", config: cfg});

        it("an enum as a number reads back as typed", () => {
            const result = parseCustomMessage(update(config()), ctxWith());
            expect(result).toMatchObject({ok: true, json: {config: {deposit_refund_policy: 2}}});
        });

        it("an enum written as its name (the chain's REST form) is refused, never read as the zero value", () => {
            const result = parseCustomMessage(update(config({deposit_refund_policy: "NEVER"})), ctxWith());
            expect(result.ok).toBe(false);
            if (!result.ok) expect(result.error).toMatch(/enums as numbers/);
        });

        it("a ratio typed as a decimal is the same number the chain reads", () => {
            expect(firstMismatch({r: "0.4"}, {r: "0.400000000000000000"})).toBeNull();
            expect(firstMismatch({r: "0"}, {r: "0.000000000000000000"})).toBeNull();
            expect(firstMismatch({r: "0.4"}, {r: "0.400000000000000001"})).toMatch(/"r" is "0.4"/);
            expect(parseCustomMessage(update(config({min_quorum: "0.400000000000000000"})), ctxWith())).toMatchObject({ok: true, json: {config: {min_quorum: "0.400000000000000000"}}});
        });

        it("a ratio typed as 18-decimal atomics is refused with the way to write it, never signed as that huge number", () => {
            expect(firstMismatch({r: "0.4"}, {r: "400000000000000000"})).toMatch(/"r" is "0.4"/);
            const result = parseCustomMessage(update(config({min_quorum: "400000000000000000"})), ctxWith());
            expect(result).toEqual({ok: false, error: expect.stringMatching(/"config.min_quorum" is "400000000000000000\.0+": ratios are decimals like 0\.4/)});
        });

        it.each([
            ["min_quorum", "1.5"],
            ["expedite_quorum", "2"],
            ["threshold", "1"],
            ["expedite_threshold", "1.000000000000000001"],
        ])("a %s of %s is above what the chain accepts and is refused", (field, value) => {
            const result = parseCustomMessage(update(config({[field]: value})), ctxWith());
            expect(result).toEqual({ok: false, error: expect.stringContaining(`"config.${field}"`)});
            if (!result.ok) expect(result.error).toMatch(/ratios are decimals like 0\.4/);
        });

        it("a quorum of exactly 1 is accepted, as the chain accepts it", () => {
            expect(parseCustomMessage(update(config({min_quorum: "1", expedite_quorum: "1"})), ctxWith())).toMatchObject({ok: true, json: {config: {min_quorum: "1.000000000000000000"}}});
        });

        it.each([
            ["the number 0", 0],
            ['"0"', "0"],
            ["an empty string", ""],
        ])("a ratio typed as %s is refused with the chain's bounds, even an expedite one with expedite off", (_label, zero) => {
            const result = parseCustomMessage(update(config({expedite_quorum: zero})), ctxWith());
            expect(result).toEqual({ok: false, error: expect.stringMatching(/"config.expedite_quorum" is .*: ratios are decimals like 0\.4, above 0 and at most 1/)});
        });

        it("a negative ratio never reaches the chain: the codec refuses it", () => {
            expect(parseCustomMessage(update(config({expedite_quorum: "-0.1"})), ctxWith()))
                .toEqual({ok: false, error: expect.stringMatching(/^The fields do not fit \/bze\.dao\.MsgUpdateDaoConfig: /)});
        });

        it("a ratio left out is zero for the chain, and is refused too", () => {
            const {threshold: _left, ...rest} = config();
            void _left;
            expect(parseCustomMessage(update(rest), ctxWith())).toEqual({ok: false, error: expect.stringMatching(/"config.threshold" .*above 0 and below 1/)});
        });

        it("a ratio typed as the number 1 reads as the decimal 1", () => {
            expect(parseCustomMessage(update(config({min_quorum: 1, expedite_quorum: 1})), ctxWith())).toMatchObject({ok: true, json: {config: {min_quorum: "1.000000000000000000"}}});
        });

        describe("in a DAO config message nested in another message", () => {
            const exec = (cfg: Record<string, unknown>) => JSON.stringify({
                "@type": "/cosmos.authz.v1beta1.MsgExec", grantee: DAO_ADDRESS,
                msgs: [{type: "bze/x/dao/MsgUpdateDaoConfig", value: {authority: OTHER, dao_id: "5", config: cfg}}],
            });
            const adminExecute = (cfg: Record<string, unknown>) => JSON.stringify({
                "@type": "/bze.dao.MsgAdminExecute", admin: DAO_ADDRESS, dao_id: "5",
                msgs: [{type: "bze/x/dao/MsgUpdateDaoConfig", value: {authority: OTHER, dao_id: "5", config: cfg}}],
            });

            it.each([["an authz exec", exec], ["an admin execute", adminExecute]])("a ratio out of range inside %s is refused with its path and the bounds", (_label, wrap) => {
                expect(parseCustomMessage(wrap(config({min_quorum: "400000000000000000"})), ctxWith()))
                    .toEqual({ok: false, error: expect.stringMatching(/"msgs\[0\]\.config\.min_quorum" is "400000000000000000\.0+": ratios are decimals like 0\.4/)});
                expect(parseCustomMessage(wrap(config({threshold: "1"})), ctxWith()))
                    .toEqual({ok: false, error: expect.stringContaining('"msgs[0].config.threshold"')});
            });

            it("a ratio typed as a number is read by the codec, not refused as a field that does not fit", () => {
                expect(parseCustomMessage(exec(config({expedite_quorum: 0})), ctxWith()))
                    .toEqual({ok: false, error: expect.stringMatching(/"msgs\[0\]\.config\.expedite_quorum" is .*above 0/)});
                expect(parseCustomMessage(exec(config({min_quorum: 1, expedite_quorum: 1})), ctxWith()))
                    .toMatchObject({ok: true, json: {msgs: [{"@type": "/bze.dao.MsgUpdateDaoConfig", config: {min_quorum: "1.000000000000000000"}}]}});
            });

            it("a valid nested config is accepted, and a typo in it is still refused by name", () => {
                expect(parseCustomMessage(exec(config()), ctxWith())).toMatchObject({ok: true});
                expect(parseCustomMessage(adminExecute(config({votng_period: "1"})), ctxWith())).toEqual({ok: false, error: expect.stringContaining("msgs[0].config.votng_period")});
            });

            it("a missing nested config is refused with the bounds of its first ratio", () => {
                const text = JSON.stringify({"@type": "/cosmos.authz.v1beta1.MsgExec", grantee: DAO_ADDRESS, msgs: [{type: "bze/x/dao/MsgUpdateDaoConfig", value: {authority: OTHER, dao_id: "5"}}]});
                expect(parseCustomMessage(text, ctxWith())).toEqual({ok: false, error: expect.stringMatching(/"msgs\[0\]\.config\.min_quorum" .*above 0/)});
            });

            it("a nested message whose value the codec would change is refused, not signed as changed", () => {
                const text = JSON.stringify({"@type": "/cosmos.authz.v1beta1.MsgExec", grantee: DAO_ADDRESS, msgs: [{type: "bze/x/dao/MsgUpdateDaoConfig", value: {authority: OTHER, dao_id: "5", config: config({deposit_refund_policy: "NEVER"})}}]});
                expect(parseCustomMessage(text, ctxWith())).toEqual({ok: false, error: expect.stringContaining("msgs[0].config.deposit_refund_policy")});
            });

            it("a settle message typed in its amino form is refused too", () => {
                const text = JSON.stringify({"@type": "/cosmos.authz.v1beta1.MsgExec", grantee: DAO_ADDRESS, msgs: [{type: "bze/x/dao/MsgSettleProposal", value: {sender: DAO_ADDRESS, proposal_id: "3"}}]});
                expect(parseCustomMessage(text, ctxWith())).toEqual({ok: false, error: expect.stringMatching(/not even inside an authz exec/)});
            });
        });

        it("a misnamed ratio gets the field-name hint, not a bounds error for the ratio it left out", () => {
            const {min_quorum: _left, ...rest} = config();
            void _left;
            const result = parseCustomMessage(update({...rest, minQuorum: "0.4"}), ctxWith());
            expect(result).toEqual({ok: false, error: expect.stringMatching(/"config.minQuorum" is not a field.*snake_case/)});
        });

        it.each([
            ["left out", undefined],
            ["null", null],
        ])("a config %s is refused with the bounds of its first ratio", (_label, cfg) => {
            const body: Record<string, unknown> = {"@type": "/bze.dao.MsgUpdateDaoConfig", authority: DAO_ADDRESS, dao_id: "4"};
            if (cfg !== undefined) body.config = cfg;
            expect(parseCustomMessage(JSON.stringify(body), ctxWith())).toEqual({ok: false, error: expect.stringMatching(/"config.min_quorum" .*above 0/)});
        });

        describe("the optional proposal coins", () => {
            it.each([
                ["an empty string", ""],
                ["the number 0", 0],
                ["false", false],
                ["an empty list", []],
            ])("a proposal_cost typed as %s is refused, never signed as a set but empty coin", (_label, typed) => {
                expect(parseCustomMessage(update(config({proposal_cost: typed})), ctxWith())).toMatchObject({ok: false, error: expect.stringContaining("proposal_cost")});
            });

            it.each([
                ["{}", {}],
                ["a coin without a denom", {denom: "", amount: "5"}],
                ["a coin without an amount", {denom: "ubze"}],
            ])("a proposal_deposit set as %s is refused, as the chain refuses it", (_label, coin) => {
                expect(parseCustomMessage(update(config({proposal_deposit: coin})), ctxWith())).toEqual({ok: false, error: expect.stringContaining('"config.proposal_deposit"')});
            });

            it("valid coins are accepted, and null or left out means none", () => {
                const coins = {proposal_cost: {denom: "ubze", amount: "1000000"}, proposal_deposit: {denom: "ubze", amount: "5000000"}};
                expect(parseCustomMessage(update(config(coins)), ctxWith())).toMatchObject({ok: true, json: {config: coins}});
                expect(parseCustomMessage(update(config({proposal_cost: null})), ctxWith())).toMatchObject({ok: true});
                expect(parseCustomMessage(update(config()), ctxWith())).toMatchObject({ok: true});
            });
        });

        describe("the chain's rules between config fields, applied with expedite off too", () => {
            it.each([
                ["expedite_quorum", {expedite_quorum: "0.3"}, /"config.expedite_quorum" is "0.3\d*", lower than min_quorum/],
                ["expedite_threshold", {expedite_threshold: "0.4"}, /"config.expedite_threshold" is "0.4\d*", lower than threshold/],
                ["expedited_period", {expedited_period: "259200000000001"}, /"config.expedited_period" is "259200000000001", longer than voting_period/],
            ])("a lower or longer %s is refused", (_label, over, error) => {
                expect(parseCustomMessage(update(config(over)), ctxWith())).toEqual({ok: false, error: expect.stringMatching(error)});
            });

            it("equal values pass, as on the chain", () => {
                const equal = config({expedite_quorum: "0.4", expedite_threshold: "0.5", expedited_period: "259200000000000"});
                expect(parseCustomMessage(update(equal), ctxWith())).toMatchObject({ok: true});
            });
        });

        it("a duration written in the REST form is refused with the way to write it", () => {
            const result = parseCustomMessage(update(config({voting_period: "259200s"})), ctxWith());
            expect(result).toEqual({ok: false, error: expect.stringContaining("durations as nanoseconds")});
        });

        it("a typo nested inside the message is refused too", () => {
            const result = parseCustomMessage(update(config({votng_period: "1s"})), ctxWith());
            expect(result).toEqual({ok: false, error: expect.stringContaining("config.votng_period")});
        });
    });

    describe("firstMismatch", () => {
        it("accepts what is there and what protobuf leaves out as a default", () => {
            expect(firstMismatch({a: "1", b: "", c: 0, d: false, e: [], f: null, g: {}}, {a: "1"})).toBeNull();
            expect(firstMismatch({n: 5}, {n: "5"})).toBeNull();
            expect(firstMismatch({list: [{x: "1"}]}, {list: [{x: "1"}]})).toBeNull();
        });
        it("names the first thing that differs", () => {
            expect(firstMismatch({a: "1"}, {a: "2"})).toBe('"a" is "1" but the chain would read "2"');
            expect(firstMismatch({a: "1"}, {})).toMatch(/"a" is not a field/);
            expect(firstMismatch({a: {b: "1"}}, {a: {}})).toMatch(/"a.b" is not a field/);
            expect(firstMismatch({l: [1, 2]}, {l: [1]})).toMatch(/l/);
            expect(firstMismatch({l: [{x: "1"}]}, {l: [{x: "9"}]})).toBe('"l[0].x" is "1" but the chain would read "9"');
        });
    });
});
