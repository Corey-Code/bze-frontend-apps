export interface NetworkFeeTextInput {
    /** The fee amount, already formatted for display (each app has its own number format). */
    amount: string;
    ticker: string;
    /**
     * True when the fee was simulated for the final messages (`useReviewGasFee().isSimulated`).
     * Otherwise it comes from the gas table, a ceiling: the most the transaction can cost.
     */
    simulated?: boolean;
}

/**
 * The one wording of a network (gas) fee amount, for every app.
 *
 * A fee from the gas table is a ceiling, so it reads "up to 0.0024 BZE"; a simulated fee is
 * the fee the wallet will sign (give or take the wallet's own adjustment) and reads "≈ 0.00111 BZE".
 */
export function networkFeeText({amount, ticker, simulated = false}: NetworkFeeTextInput): string {
    return `${simulated ? '≈' : 'up to'} ${amount} ${ticker}`;
}
