import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import MarkdownRenderer from '../ai-assessment/AiAssessment/helpers/MarkdownRenderer';

const SAMPLE =
    'Thanks to fast multiplication via the {{NTT|Number Theoretic Transform, an integer version of the FFT.}} and {{ML-KEM|A post-quantum key encapsulation mechanism.}}.';

const hintButton = (name: string) =>
    screen.getByRole('button', {
        name: (accessibleName, element) =>
            element.hasAttribute('data-tutor-hint') && accessibleName.trim().startsWith(name),
    });

const popover = () => document.querySelector('[data-tutor-hint-popover]');

const pointer = (element: Element, type: string, pointerType: string) => {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    fireEvent(element, event);
};

const pressKey = (key: string) => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key });
};

describe('tutor hint rendering', () => {
    it('renders a valid annotation as an inline button with the term', () => {
        render(<MarkdownRenderer>{SAMPLE}</MarkdownRenderer>);
        const button = hintButton('NTT');
        expect(button.tagName).toBe('BUTTON');
        expect(button).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByText(/\{\{/)).toBeNull();
        expect(popover()).toBeNull();
    });

    it('renders malformed annotations as plain text', () => {
        render(<MarkdownRenderer>{'a {{NTT}} b {{|def}} c {{NTT|}} d'}</MarkdownRenderer>);
        expect(document.querySelector('[data-tutor-hint]')).toBeNull();
        expect(
            screen.getByText(/\{\{NTT\}\} b \{\{\|def\}\} c \{\{NTT\|\}\} d/)
        ).toBeInTheDocument();
    });

    it('renders an unclosed annotation that is not at the end as plain text', () => {
        const { container } = render(
            <MarkdownRenderer>{'a {{NTT|def\n\nmore text after'}</MarkdownRenderer>
        );
        expect(document.querySelector('[data-tutor-hint]')).toBeNull();
        expect(container.textContent).toContain('{{NTT|def');
        expect(container.textContent).toContain('more text after');
    });

    it('hides a trailing partial annotation while streaming', () => {
        const { rerender } = render(
            <MarkdownRenderer>{'via the {{NTT|Number Theo'}</MarkdownRenderer>
        );
        expect(screen.queryByText(/\{\{/)).toBeNull();
        expect(screen.getByText(/via the NTT$/)).toBeInTheDocument();
        rerender(
            <MarkdownRenderer>
                {'via the {{NTT|Number Theoretic Transform}} method'}
            </MarkdownRenderer>
        );
        expect(hintButton('NTT')).toBeInTheDocument();
    });

    it('does not render hints inside code', () => {
        render(<MarkdownRenderer>{'use `{{NTT|def}}` here'}</MarkdownRenderer>);
        expect(document.querySelector('[data-tutor-hint]')).toBeNull();
        expect(screen.getByText('{{NTT|def}}').tagName).toBe('CODE');
    });

    it('escapes HTML in definitions and terms', () => {
        render(
            <MarkdownRenderer>
                {'a {{NTT|<img src=x onerror="alert(1)">}} b {{<b>X</b>|def}} c'}
            </MarkdownRenderer>
        );
        expect(document.querySelector('img')).toBeNull();
        fireEvent.click(hintButton('NTT'));
        expect(popover()?.textContent).toContain('<img src=x onerror="alert(1)">');
        expect(popover()?.querySelector('img')).toBeNull();
    });

    it('ignores raw <tutor-hint> HTML written by the model', () => {
        render(
            <MarkdownRenderer>
                {'x <tutor-hint data-definition="fake">spoof</tutor-hint> y'}
            </MarkdownRenderer>
        );
        expect(document.querySelector('[data-tutor-hint]')).toBeNull();
        expect(screen.getByText(/x spoof y/)).toBeInTheDocument();
    });

    it('caps long definitions', () => {
        render(<MarkdownRenderer>{`a {{NTT|${'word '.repeat(100)}}}`}</MarkdownRenderer>);
        fireEvent.click(hintButton('NTT'));
        const text = popover()?.textContent ?? '';
        expect(text.endsWith('…')).toBe(true);
        expect(text.length).toBeLessThan(260);
    });
});

describe('tutor hint interaction', () => {
    it('opens on mouse hover and closes when the pointer leaves', async () => {
        render(<MarkdownRenderer>{SAMPLE}</MarkdownRenderer>);
        const button = hintButton('NTT');
        pointer(button, 'pointerover', 'mouse');
        pointer(button, 'pointerenter', 'mouse');
        expect(popover()?.textContent).toBe(
            'NTT — Number Theoretic Transform, an integer version of the FFT.'
        );
        expect(button).toHaveAttribute('aria-expanded', 'true');
        expect(button).toHaveAttribute('aria-describedby', popover()?.id);
        expect(popover()).toHaveAttribute('role', 'tooltip');
        pointer(button, 'pointerout', 'mouse');
        pointer(button, 'pointerleave', 'mouse');
        await waitFor(() => expect(popover()).toBeNull());
    });

    it('does not open on touch pointer enter (tap handles touch)', () => {
        render(<MarkdownRenderer>{SAMPLE}</MarkdownRenderer>);
        pointer(hintButton('NTT'), 'pointerover', 'touch');
        pointer(hintButton('NTT'), 'pointerenter', 'touch');
        expect(popover()).toBeNull();
    });

    it('toggles on tap/click and closes when tapping outside', () => {
        render(
            <div>
                <MarkdownRenderer>{SAMPLE}</MarkdownRenderer>
                <p data-testid="outside">outside</p>
            </div>
        );
        const button = hintButton('NTT');
        fireEvent.click(button);
        expect(popover()).not.toBeNull();
        fireEvent.click(button);
        expect(popover()).toBeNull();
        fireEvent.click(button);
        expect(popover()).not.toBeNull();
        fireEvent.pointerDown(screen.getByTestId('outside'));
        expect(popover()).toBeNull();
    });

    it('opens on keyboard focus via Tab and closes on Escape', async () => {
        render(
            <>
                <button type="button">before</button>
                <MarkdownRenderer>{SAMPLE}</MarkdownRenderer>
            </>
        );
        screen.getByRole('button', { name: 'before' }).focus();
        await userEvent.tab();
        const button = hintButton('NTT');
        expect(button).toHaveFocus();
        expect(popover()).not.toBeNull();
        pressKey('Escape');
        expect(popover()).toBeNull();
        expect(button).toHaveFocus();
        await userEvent.tab();
        expect(hintButton('ML-KEM')).toHaveFocus();
        expect(popover()?.textContent).toContain('key encapsulation');
    });

    it('keeps the popover inside a 360px-wide viewport', () => {
        const originalWidth = window.innerWidth;
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 });
        render(<MarkdownRenderer>{SAMPLE}</MarkdownRenderer>);
        fireEvent.click(hintButton('ML-KEM'));
        const pop = popover() as HTMLElement;
        const left = parseFloat(pop.style.left);
        const width = parseFloat(pop.style.width);
        expect(left).toBeGreaterThanOrEqual(8);
        expect(left + width).toBeLessThanOrEqual(360 - 8);
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
    });
});
