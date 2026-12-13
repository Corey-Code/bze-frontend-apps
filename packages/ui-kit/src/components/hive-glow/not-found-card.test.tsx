// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { ChakraProvider } from '@chakra-ui/react';

import { createHiveGlowSystem } from '../../theme';
import { NotFoundCard } from './index';

afterEach(() => {
    cleanup();
});

const system = createHiveGlowSystem('dex');
const wrapper = ({ children }: { children: ReactNode }) => <ChakraProvider value={system}>{children}</ChakraProvider>;
const ui = (node: ReactNode) => render(node, { wrapper });

const card = (linkAs?: NotFoundCardLink) => ui(
    <NotFoundCard
        title="Pool not found"
        description="We couldn't find one for this link. It may be on mainnet or testnet only."
        actionLabel="Browse all pools"
        href="/pools"
        linkAs={linkAs}
    />,
);

type NotFoundCardLink = (props: AnchorHTMLAttributes<HTMLAnchorElement>) => ReactNode;

describe('NotFoundCard', () => {
    it('shows the icon, title, sentence and one back button', () => {
        card();
        const root = screen.getByTestId('not-found-card');
        expect(within(root).getByTestId('not-found-card-icon')).toBeTruthy();
        expect(within(root).getByText('Pool not found')).toBeTruthy();
        expect(within(root).getByText("We couldn't find one for this link. It may be on mainnet or testnet only.")).toBeTruthy();
        const links = within(root).getAllByRole('link');
        expect(links).toHaveLength(1);
        expect(links[0].textContent).toBe('Browse all pools');
    });

    it('links the button to its target with a plain anchor by default', () => {
        card();
        const link = screen.getByRole('link', { name: 'Browse all pools' });
        expect(link.tagName).toBe('A');
        expect(link.getAttribute('href')).toBe('/pools');
    });

    it("renders the button through the router's link component", () => {
        const RouterLink: NotFoundCardLink = (props) => <a data-router-link="" {...props} />;
        card(RouterLink);
        const link = screen.getByRole('link', { name: 'Browse all pools' });
        expect(link.hasAttribute('data-router-link')).toBe(true);
        expect(link.getAttribute('href')).toBe('/pools');
    });
});
