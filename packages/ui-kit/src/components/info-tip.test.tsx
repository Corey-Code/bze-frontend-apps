// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {ChakraProvider, defaultSystem} from '@chakra-ui/react';
import type {ReactNode} from 'react';
import {InfoTip} from './info-tip';

const ui = (node: ReactNode) => render(<ChakraProvider value={defaultSystem}>{node}</ChakraProvider>);

afterEach(() => cleanup());

describe('InfoTip', () => {
    it('is closed at first and opens and closes on click', () => {
        ui(<InfoTip label="About the quorum" testId="tip">Share of all members that must vote.</InfoTip>);
        const button = screen.getByRole('button', {name: 'About the quorum'});
        expect(button.getAttribute('aria-expanded')).toBe('false');
        expect(screen.queryByText('Share of all members that must vote.')).toBeNull();

        fireEvent.click(button);
        expect(button.getAttribute('aria-expanded')).toBe('true');
        expect(screen.getByTestId('tip-text').textContent).toBe('Share of all members that must vote.');

        fireEvent.click(button);
        expect(screen.queryByTestId('tip-text')).toBeNull();
    });

    it('closes on Escape and on a click elsewhere, not on a click inside it', () => {
        ui(<><InfoTip label="About it" testId="tip">Text.</InfoTip><button type="button">elsewhere</button></>);
        fireEvent.click(screen.getByRole('button', {name: 'About it'}));
        fireEvent.keyDown(document, {key: 'Escape'});
        expect(screen.queryByTestId('tip-text')).toBeNull();

        fireEvent.click(screen.getByRole('button', {name: 'About it'}));
        fireEvent.pointerDown(screen.getByTestId('tip-text'));
        expect(screen.getByTestId('tip-text')).toBeTruthy();
        fireEvent.pointerDown(screen.getByRole('button', {name: 'elsewhere'}));
        expect(screen.queryByTestId('tip-text')).toBeNull();
    });

    it('inside a label, opening it never toggles the checkbox', () => {
        const onChange = vi.fn();
        ui(
            <label>
                <input type="checkbox" onChange={onChange}/>
                Allow it <InfoTip label="About allowing it" testId="tip">Why.</InfoTip>
            </label>,
        );
        fireEvent.click(screen.getByRole('button', {name: 'About allowing it'}));
        fireEvent.click(screen.getByTestId('tip-text'));
        expect(onChange).not.toHaveBeenCalled();
        expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
    });

    it('lines up with the end of the button by default, or with its start', () => {
        ui(<><InfoTip label="End" testId="end">A.</InfoTip><InfoTip label="Start" align="start" testId="start">B.</InfoTip></>);
        fireEvent.click(screen.getByRole('button', {name: 'End'}));
        fireEvent.click(screen.getByRole('button', {name: 'Start'}));
        expect(screen.getByTestId('end-text').getAttribute('data-align')).toBe('end');
        expect(screen.getByTestId('start-text').getAttribute('data-align')).toBe('start');
    });
});
