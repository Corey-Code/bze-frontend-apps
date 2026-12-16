// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, render, screen} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import type {ReactNode} from "react";
import type {DaoSourceUsage} from "../query/dao_source_usage";
import {buildDaoSourceNotice, DaoSourceNotice} from "./dao-source-notice";

// The component reads the usage through this hook; a fixed answer stands in for BZE Scan.
const usageMock = vi.hoisted(() => ({current: {daos: [], openProposals: []} as DaoSourceUsage}));
vi.mock("../hooks/useDaoSourceUsage", () => ({useDaoSourceUsage: () => ({...usageMock.current, loading: false})}));

afterEach(cleanup);

const proposal = (id: string) => ({id, title: `P${id}`, daoId: "3", votingEnd: null});
const wrap = (node: ReactNode) => render(<ChakraProvider value={defaultSystem}>{node}</ChakraProvider>);
const text = (usage: DaoSourceUsage, action: "stake" | "exit", noun?: string) => {
    const notice = buildDaoSourceNotice(usage, action, noun);
    if (!notice) return null;
    wrap(<div data-testid="out">{notice.body}</div>);
    return {tone: notice.tone, text: screen.getByTestId("out").textContent};
};

describe("buildDaoSourceNotice", () => {
    const daos = [{id: "3", name: "Club"}];

    it("says nothing when no DAO uses the source", () => {
        expect(buildDaoSourceNotice({daos: [], openProposals: []}, "stake")).toBeNull();
        expect(buildDaoSourceNotice({daos: [], openProposals: []}, "exit")).toBeNull();
    });

    it("warns a join or top-up about the open proposals", () => {
        expect(text({daos, openProposals: [proposal("1"), proposal("2")]}, "stake")).toEqual({
            tone: "warning",
            text: "This program's stake votes in DAO Club. Stake you add now won't count on its 2 open proposals; the stake you already have here still counts, before or after you vote.",
        });
    });

    it("uses the singular for one open proposal", () => {
        expect(text({daos, openProposals: [proposal("1")]}, "stake")?.text).toContain("its 1 open proposal;");
    });

    it("shows one muted line when DAOs use the source but nothing is open", () => {
        expect(text({daos, openProposals: []}, "stake")).toEqual({tone: "muted", text: "This program's stake votes in DAO Club."});
    });

    it("warns an exit about the open proposals, and is silent without any", () => {
        expect(text({daos, openProposals: [proposal("1"), proposal("2")]}, "exit")).toEqual({
            tone: "warning",
            text: "Leaving now lowers your votes on 2 open proposals of DAO Club, and joining again won't bring them back.",
        });
        expect(buildDaoSourceNotice({daos, openProposals: []}, "exit")).toBeNull();
    });

    it("calls the source a program by default, or by the noun it is given", () => {
        expect(text({daos, openProposals: [proposal("1")]}, "stake")?.text).toMatch(/^This program's stake votes in DAO Club\./);
        cleanup();
        expect(text({daos, openProposals: [proposal("1")]}, "stake", "reward")?.text).toBe(
            "This reward's stake votes in DAO Club. Stake you add now won't count on its 1 open proposal; the stake you already have here still counts, before or after you vote.",
        );
        cleanup();
        expect(text({daos, openProposals: []}, "stake", "reward")).toEqual({tone: "muted", text: "This reward's stake votes in DAO Club."});
        cleanup();
        // the leaving text names no source, so the noun changes nothing there
        expect(text({daos, openProposals: [proposal("1")]}, "exit", "reward")?.text).toBe(
            "Leaving now lowers your votes on 1 open proposal of DAO Club, and joining again won't bring them back.",
        );
    });

    it("names every DAO of the source", () => {
        const two = [{id: "3", name: "Club"}, {id: "4", name: "Guild"}];
        expect(text({daos: two, openProposals: [proposal("1")]}, "exit")?.text).toContain("of DAOs Club, Guild,");
    });

    it("links each DAO name to the DAO app", () => {
        wrap(<div>{buildDaoSourceNotice({daos, openProposals: []}, "stake")?.body}</div>);
        expect(screen.getByRole("link", {name: "Club"}).getAttribute("href")).toMatch(/\/dao\/3$/);
    });

    it("encodes the DAO id in the link", () => {
        wrap(<div>{buildDaoSourceNotice({daos: [{id: "a/b?c", name: "Odd"}], openProposals: []}, "stake")?.body}</div>);
        expect(screen.getByRole("link", {name: "Odd"}).getAttribute("href")).toMatch(/\/dao\/a%2Fb%3Fc$/);
    });
});

describe("DaoSourceNotice", () => {
    const usage: DaoSourceUsage = {daos: [{id: "3", name: "Club"}], openProposals: [proposal("1"), proposal("2")]};

    it("calls the source a program without a noun", () => {
        usageMock.current = usage;
        wrap(<DaoSourceNotice source="sr/1" action="stake"/>);
        const notice = screen.getByTestId("dao-source-notice");
        expect(notice.getAttribute("data-tone")).toBe("warning");
        expect(notice.textContent).toContain("This program's stake votes in DAO Club. Stake you add now won't count on its 2 open proposals; the stake you already have here still counts, before or after you vote.");
    });

    it("uses the noun it is given, also in the muted line", () => {
        usageMock.current = usage;
        wrap(<DaoSourceNotice source="dr/ubze" action="stake" noun="reward"/>);
        expect(screen.getByTestId("dao-source-notice").textContent).toContain("This reward's stake votes in DAO Club.");
        cleanup();

        usageMock.current = {daos: usage.daos, openProposals: []};
        wrap(<DaoSourceNotice source="dr/ubze" action="stake" noun="reward" render={({tone, body}) => <p data-testid="custom" data-tone={tone}>{body}</p>}/>);
        expect(screen.getByTestId("custom").textContent).toBe("This reward's stake votes in DAO Club.");
        expect(screen.getByTestId("custom").getAttribute("data-tone")).toBe("muted");
    });
});
