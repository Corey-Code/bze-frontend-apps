// @vitest-environment jsdom
import {afterEach, describe, expect, it} from 'vitest';
import {cleanup, render, screen} from '@testing-library/react';
import {ChakraProvider} from '@chakra-ui/react';
import type {ReactNode} from 'react';
import {createHiveGlowSystem} from '../theme';
import {TokenLogo} from './token-logo';
import {TOKEN_LOGO_PLACEHOLDER} from '../constants/placeholders';

const ui = (node: ReactNode) => render(<ChakraProvider value={createHiveGlowSystem('factory')}>{node}</ChakraProvider>);
const letter = <span data-testid="letter-disc">A</span>;

describe('TokenLogo', () => {
    afterEach(cleanup);

    it('shows the custom fallback instead of the generic placeholder image', () => {
        ui(<TokenLogo src={TOKEN_LOGO_PLACEHOLDER} symbol="ABC" customFallback={letter} />);

        expect(screen.getByTestId('letter-disc')).toBeTruthy();
        expect(screen.queryByRole('img')).toBeNull();
    });

    it('still draws the placeholder image when no custom fallback is given', () => {
        ui(<TokenLogo src={TOKEN_LOGO_PLACEHOLDER} symbol="ABC" />);

        const img = screen.getByRole('img', {name: 'ABC token logo'});
        expect(img.getAttribute('src')).toBe(TOKEN_LOGO_PLACEHOLDER);
    });

    it('draws a real logo even when a custom fallback is given', () => {
        ui(<TokenLogo src="https://example.com/abc.png" symbol="ABC" customFallback={letter} />);

        const img = screen.getByRole('img', {name: 'ABC token logo'});
        expect(img.getAttribute('src')).toBe('https://example.com/abc.png');
        expect(screen.queryByTestId('letter-disc')).toBeNull();
    });

    it('shows the custom fallback when there is no src', () => {
        ui(<TokenLogo symbol="ABC" customFallback={letter} />);

        expect(screen.getByTestId('letter-disc')).toBeTruthy();
    });
});
