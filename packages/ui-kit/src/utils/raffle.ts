import BigNumber from "bignumber.js";

/**
 * The burning raffle's shared texts and its per-transaction limit, the same in every app that lets
 * people join a raffle (Burner, Communities) or shows one (Factory). A raffle is a contribution, not
 * a bet: the wording speaks of contributing and entries, never of tickets.
 */

/** The chain refuses a join of more entries than this in one transaction (x/burner `maxAllowedTickets`). */
export const RAFFLE_MAX_TICKETS_PER_TX = 50;

/** Why a join above {@link RAFFLE_MAX_TICKETS_PER_TX} can't go through: the form check and the chain refusal say the same. */
export const RAFFLE_MAX_TICKETS_ERROR = `You can contribute up to ${RAFFLE_MAX_TICKETS_PER_TX} times per transaction`;

/** Where a contribution goes, as the chain does it: into the pot, winners paid from it, the rest burned at the end. */
export const RAFFLE_POT_STORY = "Contributions go into the pot. Winners are paid from it. What is left when the raffle ends is burned.";

/** The odds, said plainly next to the join form. */
export const RAFFLE_ODDS_NOTE = "Every entry is drawn on its own, and most contributions don't win.";

/** The label of a raffle's price for one entry (the chain's `ticket_price`). */
export const RAFFLE_ENTRY_PRICE_LABEL = "Contribution per entry";

/**
 * `''` when a join of `entries` fits in one transaction, otherwise {@link RAFFLE_MAX_TICKETS_ERROR}.
 * Only the limit is checked here: a missing or non-whole count is the form's own message.
 */
export function raffleEntriesLimitError(entries: BigNumber.Value): string {
    const count = new BigNumber(entries);
    if (count.isNaN()) return "";

    return count.gt(RAFFLE_MAX_TICKETS_PER_TX) ? RAFFLE_MAX_TICKETS_ERROR : "";
}
