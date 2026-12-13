export interface HistoryOrder {
    "order_id": number;
    "price": string | number;
    "base_volume": string | number;
    "quote_volume": string | number;
    "executed_at": string;
    "order_type": string;
    "maker": string;
    "taker": string;
}

export interface SwapHistory {
    "order_id": number;
    "price": string | number;
    "base_volume": string | number;
    "quote_volume": string | number;
    "executed_at": string;
    "order_type": string;
    "maker": string;
    "taker": string;
    "pool_id": string;
    "base": string;
    "quote": string;
    /**
     * The transaction's hash (uppercase hex). A swap over several pools is one row per pool, all with the same
     * hash. Left out for a block-level swap, and by servers that do not send it yet.
     */
    "tx_hash"?: string;
}
