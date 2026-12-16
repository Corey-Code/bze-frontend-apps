import {useEffect} from 'react';
import type {SubmitState} from './useProposalSubmit';

/**
 * When a submit is done, goes to the new proposal; without an id (the proposal exists but its id could not be
 * read) it stays, and the page says where to find it.
 */
export function useProposalRedirect(state: SubmitState, push: (path: string) => void): void {
    useEffect(() => {
        if (state.phase === 'done' && state.proposalId) push(`/proposal/${state.proposalId}`);
    }, [state, push]);
}
