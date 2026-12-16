import {useState} from "react";
import {describe, expect, it, vi} from "vitest";
import {act, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import {OTHER, THIRD} from "@/test/composer-fixtures";
import type {DaoSearchAnswer, DaoSearchClient, FoundDao} from "@/lib/dao-search";
import {DaoSearchProvider, NomineeField} from "./nominee-field";

const HIVE: FoundDao = {id: "3", name: "Hive Council", address: OTHER, governed: "Governed by a member list"};

const client = (over: Partial<DaoSearchClient> = {}): DaoSearchClient => ({
    search: vi.fn(async (): Promise<DaoSearchAnswer> => ({state: "ok", items: [HIVE]})),
    byAddress: vi.fn(async (a: string) => (a === OTHER ? HIVE : null)),
    ...over,
});

const Harness = ({search, onValue = () => {}, start = ""}: {search: DaoSearchClient | null; onValue?: (v: string) => void; start?: string}) => {
    const [value, setValue] = useState(start);
    return (
        <ChakraProvider value={defaultSystem}>
            <DaoSearchProvider value={search}>
                <NomineeField value={value} onChange={(v) => { setValue(v); onValue(v); }} />
            </DaoSearchProvider>
        </ChakraProvider>
    );
};

describe("the nominee field", () => {
    it("typing a name lists DAOs; picking one keeps its address and shows its name with the accept line", async () => {
        let value = "";
        const search = client();
        render(<Harness search={search} onValue={(v) => { value = v; }} />);
        fireEvent.change(screen.getByTestId("nominee"), {target: {value: "hive"}});
        // a name is not a nominee
        expect(value).toBe("");
        const result = await screen.findByTestId("nominee-result-3");
        expect(search.search).toHaveBeenCalledWith("hive");
        expect(result).toHaveTextContent("Hive Council");
        expect(result).toHaveTextContent("Governed by a member list");
        fireEvent.click(result);
        expect(value).toBe(OTHER);
        expect(await screen.findByTestId("nominee-picked-name")).toHaveTextContent("Hive Council");
        expect(screen.getByTestId("nominee-dao-line")).toHaveTextContent("Hive Council is a DAO: its voters will need to pass a proposal to accept.");

        fireEvent.click(screen.getByTestId("nominee-clear"));
        expect(value).toBe("");
        expect(screen.getByTestId("nominee")).toHaveValue("");
    });

    it("a pasted address is the nominee as it is; a DAO's address shows the same picked card, an account's stays as typed", async () => {
        let value = "";
        render(<Harness search={client()} onValue={(v) => { value = v; }} />);
        fireEvent.change(screen.getByTestId("nominee"), {target: {value: THIRD}});
        expect(value).toBe(THIRD);
        await waitFor(() => expect(screen.getByTestId("nominee")).toHaveValue(THIRD));
        expect(screen.queryByTestId("nominee-picked")).toBeNull();
        fireEvent.change(screen.getByTestId("nominee"), {target: {value: OTHER}});
        expect(await screen.findByTestId("nominee-picked-name")).toHaveTextContent("Hive Council");
    });

    it("never looks up the addresses it is told to keep as typed (the DAO itself, its admin)", async () => {
        const search = client();
        render(
            <ChakraProvider value={defaultSystem}>
                <DaoSearchProvider value={search}><NomineeField value={OTHER} onChange={() => {}} noLookup={[OTHER]} /></DaoSearchProvider>
            </ChakraProvider>,
        );
        expect(screen.getByTestId("nominee")).toHaveValue(OTHER);
        expect(search.byAddress).not.toHaveBeenCalled();
    });

    it("leaves the DAO being handed over (and the other kept addresses) out of the name results", async () => {
        const search = client({search: async () => ({state: "ok", items: [HIVE, {...HIVE, id: "4", name: "Hive Two", address: THIRD}]})});
        render(
            <ChakraProvider value={defaultSystem}>
                <DaoSearchProvider value={search}><NomineeField value="" onChange={() => {}} noLookup={[OTHER]} /></DaoSearchProvider>
            </ChakraProvider>,
        );
        fireEvent.change(screen.getByTestId("nominee"), {target: {value: "hive"}});
        expect(await screen.findByTestId("nominee-result-4")).toBeTruthy();
        expect(screen.queryByTestId("nominee-result-3")).toBeNull();
    });

    it("a restored nominee that is a DAO shows its name at once", async () => {
        render(<Harness search={client()} start={OTHER} />);
        expect(await screen.findByTestId("nominee-picked-name")).toHaveTextContent("Hive Council");
    });

    it("fast keystrokes search once, for the last text; a field that goes away mid-delay never searches", async () => {
        vi.useFakeTimers();
        try {
            const search = client();
            const view = render(<Harness search={search} />);
            for (const text of ["hi", "hiv", "hive"]) fireEvent.change(screen.getByTestId("nominee"), {target: {value: text}});
            await act(async () => { await vi.advanceTimersByTimeAsync(400); });
            expect(search.search).toHaveBeenCalledTimes(1);
            expect(search.search).toHaveBeenCalledWith("hive");

            fireEvent.change(screen.getByTestId("nominee"), {target: {value: "meadow"}});
            view.unmount();
            await act(async () => { await vi.advanceTimersByTimeAsync(400); });
            expect(search.search).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it("with Scan down it says to paste the address", async () => {
        render(<Harness search={client({search: async () => ({state: "unavailable"})})} />);
        fireEvent.change(screen.getByTestId("nominee"), {target: {value: "hive"}});
        expect(await screen.findByTestId("nominee-search-down")).toHaveTextContent("Paste the address instead.");
    });

    it("takes the whole width of its field, while typing and once a DAO is picked", async () => {
        render(<Harness search={client()} />);
        const wrapper = screen.getByTestId("nominee").parentElement!;
        expect(wrapper).toHaveStyle({position: "relative", width: "100%"});
        expect(wrapper.parentElement).toHaveStyle({width: "100%"});
        fireEvent.change(screen.getByTestId("nominee"), {target: {value: OTHER}});
        expect(await screen.findByTestId("nominee-picked")).toHaveStyle({width: "100%"});
    });

    it("without a search it is a plain address field", () => {
        let value = "";
        render(<Harness search={null} onValue={(v) => { value = v; }} />);
        expect(screen.getByTestId("nominee")).toHaveAttribute("placeholder", "bze1…");
        fireEvent.change(screen.getByTestId("nominee"), {target: {value: THIRD}});
        expect(value).toBe(THIRD);
    });
});
