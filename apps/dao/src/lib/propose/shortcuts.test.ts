import {describe, expect, it} from "vitest";
import {DAO, DAO_ADDRESS, FOURTH, OTHER, WALLET} from "@/test/composer-fixtures";
import {
    acceptPrefilledToast, acceptShortcutDraft, acceptShortcutHref, acceptShortcutOf, acceptTitle, composerLinkOf, withoutComposerLink,
    isLastMember, LAST_MEMBER_TEXT, prefilledToast, shortcutApplies, shortcutDraft, shortcutHref, shortcutInDraft, shortcutLabel, shortcutOf,
} from "./shortcuts";

describe("isLastMember", () => {
    it("is the only member of a member list, unless nobody can propose now", () => {
        expect(isLastMember({...DAO, members: [WALLET]}, WALLET)).toBe(true);
        expect(isLastMember({...DAO, members: [WALLET]}, WALLET.toUpperCase())).toBe(true);
        expect(isLastMember({...DAO, members: [WALLET]}, WALLET, {kind: "blocked"})).toBe(false);
        expect(isLastMember({...DAO, members: [WALLET, OTHER]}, WALLET)).toBe(false);
        expect(isLastMember({...DAO, members: [OTHER]}, WALLET)).toBe(false);
        expect(isLastMember({...DAO, members: [WALLET]}, null)).toBe(false);
        expect(isLastMember({...DAO, type: "DAO_TYPE_STAKE", members: [WALLET]}, WALLET)).toBe(false);
    });
    it("says why Leave is not offered", () => {
        expect(LAST_MEMBER_TEXT).toBe("You're the last member. A DAO needs at least one, so Leave is offered again once someone else is added.");
    });
});

const key = () => "k1";
const dao = {type: DAO.type, members: [WALLET, OTHER], address: DAO_ADDRESS, config: {...DAO.config, open_submission: true}};

describe("the shortcut link", () => {
    it("names a shortcut only for join and leave", () => {
        expect(shortcutOf("?shortcut=join")).toBe("join");
        expect(shortcutOf("shortcut=leave&x=1")).toBe("leave");
        for (const search of ["", "?shortcut=", "?shortcut=remove", "?shortcut=JOIN", "?other=join"]) expect(shortcutOf(search)).toBeNull();
    });

    it("links from the DAO page to the composer", () => {
        expect(shortcutHref("4", "join")).toBe("/dao/4/propose?shortcut=join");
        expect(shortcutHref("4", "leave")).toBe("/dao/4/propose?shortcut=leave");
    });
});

describe("the draft a shortcut opens", () => {
    it("join: adds the connected wallet, with a title that names it", () => {
        const draft = shortcutDraft("join", dao, FOURTH, key);
        expect(draft?.title).toMatch(/^Add bze1.*as a member$/);
        expect(draft).toMatchObject({summary: "", expedited: false, actions: [{key: "k1", type: "update-members", fields: {add: FOURTH, remove: ""}}]});
    });

    it("leave: removes the connected wallet", () => {
        const draft = shortcutDraft("leave", dao, WALLET, key);
        expect(draft?.title).toMatch(/^Remove bze1.*as a member$/);
        expect(draft?.actions[0].fields).toEqual({add: "", remove: WALLET});
    });

    it("takes the address from the wallet in lowercase, whatever case it is written in", () => {
        expect(shortcutDraft("join", dao, FOURTH.toUpperCase(), key)?.actions[0].fields.add).toBe(FOURTH);
    });

    it("join needs a DAO open to submissions, leave needs another member to stay", () => {
        expect(shortcutDraft("join", {...dao, config: {...dao.config, open_submission: false}}, FOURTH, key)).toBeNull();
        expect(shortcutDraft("leave", {...dao, members: [WALLET]}, WALLET, key)).toBeNull();
    });

    it("does not apply to a member joining, a non-member leaving, a stake DAO, or no wallet", () => {
        expect(shortcutDraft("join", dao, WALLET, key)).toBeNull();
        expect(shortcutDraft("leave", dao, FOURTH, key)).toBeNull();
        expect(shortcutDraft("join", {...dao, type: "DAO_TYPE_STAKE"}, FOURTH, key)).toBeNull();
        expect(shortcutDraft("join", dao, null, key)).toBeNull();
        expect(shortcutDraft("join", dao, DAO_ADDRESS, key)).toBeNull();
    });
});

describe("when a shortcut is offered", () => {
    const open = {...dao, members: [WALLET, OTHER]};

    it("Request to join: a member list open to anyone, a wallet that is not a member", () => {
        expect(shortcutApplies("join", open, FOURTH)).toBe(true);
        expect(shortcutApplies("join", {...open, config: {...open.config, open_submission: false}}, FOURTH)).toBe(false);
        expect(shortcutApplies("join", open, WALLET)).toBe(false);
        expect(shortcutApplies("join", open, WALLET.toUpperCase())).toBe(false);
        expect(shortcutApplies("join", open, DAO_ADDRESS)).toBe(false);
        expect(shortcutApplies("join", {...open, type: "DAO_TYPE_STAKE", members: []}, FOURTH)).toBe(false);
        expect(shortcutApplies("join", open, null)).toBe(false);
    });

    it("Leave: a member who is not the last one, whether or not the DAO is open to anyone", () => {
        expect(shortcutApplies("leave", open, WALLET)).toBe(true);
        expect(shortcutApplies("leave", {...open, config: {...open.config, open_submission: false}}, WALLET)).toBe(true);
        expect(shortcutApplies("leave", open, FOURTH)).toBe(false);
        expect(shortcutApplies("leave", open, null)).toBe(false);
        expect(shortcutApplies("leave", {...open, type: "DAO_TYPE_STAKE"}, WALLET)).toBe(false);
    });

    it("Leave is not offered to the last member", () => {
        expect(shortcutApplies("leave", {...open, members: [WALLET]}, WALLET)).toBe(false);
        expect(shortcutDraft("leave", {...open, members: [WALLET]}, WALLET, key)).toBeNull();
    });

    it("names the DAO on the button", () => {
        expect(shortcutLabel("join", "Hive Council")).toBe("Request to join Hive Council");
        expect(shortcutLabel("leave", "Hive Council")).toBe("Leave Hive Council");
    });
});

describe("a DAO that cannot take a proposal", () => {
    const open = {...dao, members: [WALLET, OTHER]};
    const blocked = {kind: "blocked" as const};

    it("gets neither shortcut, by button or by link", () => {
        expect(shortcutApplies("join", open, FOURTH, blocked)).toBe(false);
        expect(shortcutApplies("leave", open, WALLET, blocked)).toBe(false);
        expect(shortcutDraft("join", open, FOURTH, key, blocked)).toBeNull();
        expect(shortcutDraft("leave", open, WALLET, key, blocked)).toBeNull();
    });

    it("any other status keeps them", () => {
        for (const kind of ["allowed", "maybe", "unknown", "not-a-voter"] as const) {
            expect(shortcutApplies("join", open, FOURTH, {kind})).toBe(true);
            expect(shortcutApplies("leave", open, WALLET, {kind})).toBe(true);
        }
        expect(shortcutApplies("leave", open, WALLET, null)).toBe(true);
    });
});

describe("the shortcut a draft holds", () => {
    const members = (fields: Record<string, string>) => ({key: "k", type: "update-members", fields});

    it("is leave while the wallet's removal is in the list, join while its addition is", () => {
        expect(shortcutInDraft([members({add: "", remove: WALLET})], WALLET)).toBe("leave");
        expect(shortcutInDraft([{key: "p", type: "pay", fields: {}}, members({add: `${OTHER}\n${FOURTH}`, remove: ""})], FOURTH.toUpperCase())).toBe("join");
    });

    it("is none once that action is gone, for someone else's change, or without a wallet", () => {
        expect(shortcutInDraft([], WALLET)).toBeNull();
        expect(shortcutInDraft([members({add: OTHER, remove: ""})], WALLET)).toBeNull();
        expect(shortcutInDraft([members({add: "", remove: WALLET})], null)).toBeNull();
    });
});

describe("prefilledToast", () => {
    it("names the shortcut and the DAO, and asks to review", () => {
        expect(prefilledToast("join", "Founders")).toBe("Form prefilled to request joining Founders. Review it and submit.");
        expect(prefilledToast("leave", "Founders")).toBe("Form prefilled to leave Founders. Review it and submit.");
    });
});

describe("the Propose accepting link", () => {
    const incoming = [{id: "9", name: "Wax Works", address: "bze1waxworks"}];
    const key = () => "k1";

    it("names the nominating DAO by number, and nothing else counts", () => {
        expect(acceptShortcutHref("4", "9")).toBe("/dao/4/propose?shortcut=accept&dao=9");
        expect(acceptShortcutOf("?shortcut=accept&dao=9")).toBe("9");
        for (const search of ["?shortcut=accept", "?shortcut=accept&dao=", "?shortcut=accept&dao=x9", "?shortcut=join&dao=9", "?dao=9"]) expect(acceptShortcutOf(search)).toBeNull();
        // the members shortcuts do not take it for one of theirs
        expect(shortcutOf("?shortcut=accept&dao=9")).toBeNull();
    });

    it("opens the accept action and the title, only for a confirmed nomination", () => {
        expect(acceptShortcutDraft("9", incoming, key)).toEqual({
            title: "Accept the admin role of Wax Works", summary: "", expedited: false,
            actions: [{key: "k1", type: "accept-nomination", fields: {daoId: "9"}}],
        });
        expect(acceptShortcutDraft("10", incoming, key)).toBeNull();
        expect(acceptShortcutDraft("9", null, key)).toBeNull();
        expect(acceptShortcutDraft("9", incoming, key, {kind: "blocked"})).toBeNull();
    });

    it("words the title and the toast as the board does", () => {
        expect(acceptTitle("Wax Works")).toBe("Accept the admin role of Wax Works");
        expect(acceptPrefilledToast("Wax Works")).toBe("Form prefilled to accept Wax Works's nomination. Review it and submit.");
    });
});

describe("the link the composer opens with", () => {
    it("is a join / leave shortcut or an accept, else none", () => {
        expect(composerLinkOf("?shortcut=leave")).toEqual({kind: "shortcut", shortcut: "leave"});
        expect(composerLinkOf("?shortcut=join&ref=x")).toEqual({kind: "shortcut", shortcut: "join"});
        expect(composerLinkOf("?shortcut=accept&dao=9")).toEqual({kind: "accept", daoId: "9"});
        for (const search of ["", "?shortcut=remove", "?shortcut=accept", "?dao=9"]) expect(composerLinkOf(search)).toBeNull();
    });

    it("is dropped from the query once used, every other parameter kept", () => {
        expect(withoutComposerLink("?shortcut=leave")).toBe("");
        expect(withoutComposerLink("?shortcut=accept&dao=9")).toBe("");
        expect(withoutComposerLink("?ref=home&shortcut=join")).toBe("?ref=home");
        // a dao parameter that is not an accept link's is not the link's to drop
        expect(withoutComposerLink("?dao=9&x=1")).toBe("?dao=9&x=1");
        expect(withoutComposerLink("")).toBe("");
    });
});
