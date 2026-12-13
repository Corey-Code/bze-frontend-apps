import {describe, expect, it, vi} from 'vitest';

const {openMock} = vi.hoisted(() => ({openMock: vi.fn()}));
vi.mock('@bze/bze-ui-kit', async (importActual) => {
    const actual = await importActual<typeof import('@bze/bze-ui-kit')>();
    return {...actual, openExternalLink: openMock, getExplorerTxURL: (hash: string) => `https://scan.example/tx/${hash}`};
});

import {showTxSuccess} from './tx-toast';

describe('showTxSuccess', () => {
    it('shows the action in its own words, with a link to the tx on the explorer', () => {
        const toast = {clickableSuccess: vi.fn()};
        showTxSuccess(toast, {txhash: 'ABC123', height: 5, code: 0}, 'Staked', 'Staked 10 BZE to Alice Node');

        expect(toast.clickableSuccess).toHaveBeenCalledWith('Staked', expect.any(Function), 'View on Explorer', 'Staked 10 BZE to Alice Node');
        toast.clickableSuccess.mock.calls[0][1]();
        expect(openMock).toHaveBeenCalledWith('https://scan.example/tx/ABC123');
    });
});
