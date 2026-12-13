import {getExplorerTxURL, openExternalLink, type TxSuccessResponse} from '@bze/bze-ui-kit';

/** The part of ui-kit's toast this needs. */
export interface ClickableSuccessToast {
    clickableSuccess(title: string, actionFn: () => void, actionLabel?: string, description?: string): void;
}

/**
 * The one success toast of a staking action: what happened, with a "View on Explorer" link to the tx.
 * The dialogs turn useTx's generic "Transaction Successful" off (`successToast: false`).
 */
export function showTxSuccess(toast: ClickableSuccessToast, res: TxSuccessResponse, title: string, description?: string): void {
    toast.clickableSuccess(title, () => openExternalLink(getExplorerTxURL(res.txhash)), 'View on Explorer', description);
}
