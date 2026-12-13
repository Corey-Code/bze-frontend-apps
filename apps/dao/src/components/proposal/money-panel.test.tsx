import {describe, expect, it} from "vitest";
import {render, screen} from "@testing-library/react";
import {ChakraProvider, defaultSystem} from "@chakra-ui/react";
import type {Dao, DaoParams} from "@bze/bze-ui-kit";
import {modelFromChain} from "@/lib/proposal-model";
import type {ProposalPageData} from "@/lib/proposal-loader";
import {CONFIG, PROPOSAL, RESPONSE} from "@/test/proposal-fixtures";
import {MoneyPanel} from "./timeline-money";

const DAO_ADDRESS = "bze1daoxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";

const dataOf = (dao: Dao | null): ProposalPageData => {
    const model = modelFromChain({...RESPONSE, proposal: {...PROPOSAL, status: "REJECTED", pinned_config: {...CONFIG, kept_deposit_destination: "TREASURY"}}}, null, "Club", "DAO_TYPE_STAKE");
    return {
        model: {...model, outcome: {...model.outcome, depositRefunded: false, depositDestination: DAO_ADDRESS} as NonNullable<typeof model.outcome>},
        dao: {ok: true, value: dao}, params: {ok: true, value: {min_expedite_delay: "86400s"} as DaoParams}, scanDetail: null, scanFailed: false, weightDenom: null,
    };
};

const renderPanel = (dao: Dao | null) =>
    render(<ChakraProvider value={defaultSystem}><MoneyPanel data={dataOf(dao)} formatCoin={(c) => `${c.amount} ${c.denom}`} /></ChakraProvider>);

describe("MoneyPanel", () => {
    it("a deposit kept by the DAO's own address goes to the DAO's treasury", () => {
        renderPanel({address: DAO_ADDRESS} as Dao);
        expect(screen.getByTestId("deposit-released")).toHaveTextContent("Kept, sent to the DAO's treasury");
        expect(screen.getByTestId("money-panel")).not.toHaveTextContent("bze1da");
    });

    it("without the DAO's address the destination stays a short address", () => {
        renderPanel(null);
        expect(screen.getByTestId("deposit-released")).toHaveTextContent("Kept, sent to bze1da…xxxxx");
    });
});
