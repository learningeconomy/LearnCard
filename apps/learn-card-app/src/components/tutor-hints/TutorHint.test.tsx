import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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

// user-event v12's type() clicks the element before typing, which would toggle a hint, so
// send the key events and the click a browser fires when Enter or Space activates a button.
const pressActivationKey = (element: HTMLElement, key: 'Enter' | ' ') => {
    fireEvent.keyDown(element, { key });
    fireEvent.keyUp(element, { key });
    fireEvent.click(element, { detail: 0 });
};

const pressKey = (key: string) => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key });
};

describe('tutor hint rendering', () => {
    it('renders a valid annotation as an inline button with the term', () => {
        render(<MarkdownRenderer tutorHints>{SAMPLE}</MarkdownRenderer>);
        const button = hintButton('NTT');
        expect(button.tagName).toBe('BUTTON');
        expect(button).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByText(/\{\{/)).toBeNull();
        expect(popover()).toBeNull();
    });

    it('renders malformed annotations as plain text', () => {
        render(
            <MarkdownRenderer tutorHints>{'a {{NTT}} b {{|def}} c {{NTT|}} d'}</MarkdownRenderer>
        );
        expect(document.querySelector('[data-tutor-hint]')).toBeNull();
        expect(
            screen.getByText(/\{\{NTT\}\} b \{\{\|def\}\} c \{\{NTT\|\}\} d/)
        ).toBeInTheDocument();
    });

    it('renders an unclosed annotation that is not at the end as plain text', () => {
        const { container } = render(
            <MarkdownRenderer tutorHints>{'a {{NTT|def\n\nmore text after'}</MarkdownRenderer>
        );
        expect(document.querySelector('[data-tutor-hint]')).toBeNull();
        expect(container.textContent).toContain('{{NTT|def');
        expect(container.textContent).toContain('more text after');
    });

    it('hides a trailing partial annotation while streaming', () => {
        const { rerender } = render(
            <MarkdownRenderer tutorHints streaming>
                {'via the {{NTT|Number Theo'}
            </MarkdownRenderer>
        );
        expect(screen.queryByText(/\{\{/)).toBeNull();
        expect(screen.getByText(/via the NTT$/)).toBeInTheDocument();
        rerender(
            <MarkdownRenderer tutorHints streaming>
                {'via the {{NTT|Number Theoretic Transform}} method'}
            </MarkdownRenderer>
        );
        expect(hintButton('NTT')).toBeInTheDocument();
    });

    it('leaves a trailing unclosed annotation literal in a finished tutor reply', () => {
        const { container } = render(
            <MarkdownRenderer tutorHints>{'What does {{term|description'}</MarkdownRenderer>
        );
        expect(document.querySelector('[data-tutor-hint]')).toBeNull();
        expect(container.textContent).toContain('What does {{term|description');
    });

    it('keeps learner messages literal, including annotations and trailing partials', () => {
        // Learner bubbles render MarkdownRenderer without tutorHints.
        const { container, rerender } = render(<MarkdownRenderer>{SAMPLE}</MarkdownRenderer>);
        expect(document.querySelector('[data-tutor-hint]')).toBeNull();
        expect(container.textContent).toContain(
            '{{NTT|Number Theoretic Transform, an integer version of the FFT.}}'
        );
        rerender(<MarkdownRenderer streaming>{'What does {{term|description'}</MarkdownRenderer>);
        expect(container.textContent).toContain('What does {{term|description');
    });

    it('does not render hints inside code', () => {
        render(<MarkdownRenderer tutorHints>{'use `{{NTT|def}}` here'}</MarkdownRenderer>);
        expect(document.querySelector('[data-tutor-hint]')).toBeNull();
        expect(screen.getByText('{{NTT|def}}').tagName).toBe('CODE');
    });

    it('escapes HTML in definitions and terms', () => {
        render(
            <MarkdownRenderer tutorHints>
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
            <MarkdownRenderer tutorHints>
                {'x <tutor-hint data-definition="fake">spoof</tutor-hint> y'}
            </MarkdownRenderer>
        );
        expect(document.querySelector('[data-tutor-hint]')).toBeNull();
        expect(screen.getByText(/x spoof y/)).toBeInTheDocument();
    });

    it('caps long definitions', () => {
        render(
            <MarkdownRenderer tutorHints>{`a {{NTT|${'word '.repeat(100)}}}`}</MarkdownRenderer>
        );
        fireEvent.click(hintButton('NTT'));
        const text = popover()?.textContent ?? '';
        expect(text.endsWith('…')).toBe(true);
        expect(text.length).toBeLessThan(260);
    });
});

describe('tutor hint interaction', () => {
    it('opens on mouse hover and closes when the pointer leaves', async () => {
        render(<MarkdownRenderer tutorHints>{SAMPLE}</MarkdownRenderer>);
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
        render(<MarkdownRenderer tutorHints>{SAMPLE}</MarkdownRenderer>);
        pointer(hintButton('NTT'), 'pointerover', 'touch');
        pointer(hintButton('NTT'), 'pointerenter', 'touch');
        expect(popover()).toBeNull();
    });

    it('toggles on tap/click and closes when tapping outside', () => {
        render(
            <div>
                <MarkdownRenderer tutorHints>{SAMPLE}</MarkdownRenderer>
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
                <MarkdownRenderer tutorHints>{SAMPLE}</MarkdownRenderer>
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
        render(<MarkdownRenderer tutorHints>{SAMPLE}</MarkdownRenderer>);
        fireEvent.click(hintButton('ML-KEM'));
        const pop = popover() as HTMLElement;
        const left = parseFloat(pop.style.left);
        const width = parseFloat(pop.style.width);
        expect(left).toBeGreaterThanOrEqual(8);
        expect(left + width).toBeLessThanOrEqual(360 - 8);
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth });
    });
});

const GFM_SAMPLE = [
    '| Term | Meaning |',
    '| --- | --- |',
    '| NTT | Number Theoretic Transform |',
    '',
    'This is ~~wrong~~ right.',
    '',
    '- [x] done',
    '- [ ] todo',
].join('\n');

const expectGfmRendered = (container: HTMLElement) => {
    const table = container.querySelector('table');
    expect(table).not.toBeNull();
    expect(table?.querySelectorAll('th')).toHaveLength(2);
    expect(table?.querySelectorAll('td')).toHaveLength(2);
    expect(container.querySelector('del')?.textContent).toBe('wrong');
    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(2);
    expect((checkboxes[0] as HTMLInputElement).checked).toBe(true);
    expect((checkboxes[1] as HTMLInputElement).checked).toBe(false);
    expect(container.textContent).not.toContain('~~');
    expect(container.textContent).not.toContain('[x]');
};

describe('Streamdown default Markdown plugins', () => {
    it('still renders tables, strikethrough and task lists with tutor hints enabled', () => {
        const { container } = render(
            <MarkdownRenderer
                tutorHints
            >{`${GFM_SAMPLE}\n\nvia the {{NTT|Number Theoretic Transform}}`}</MarkdownRenderer>
        );
        expectGfmRendered(container);
        expect(hintButton('NTT')).toBeInTheDocument();
    });

    it('still renders tables, strikethrough and task lists without tutor hints', () => {
        const { container } = render(<MarkdownRenderer>{GFM_SAMPLE}</MarkdownRenderer>);
        expectGfmRendered(container);
    });
});

describe('tutor hint popover layering', () => {
    it('renders the popover inside the modal overlay that contains the hint', () => {
        render(
            <aside id="right-modal" data-lc-surface="right" className="open">
                <section>
                    <MarkdownRenderer tutorHints>{SAMPLE}</MarkdownRenderer>
                </section>
            </aside>
        );
        fireEvent.click(hintButton('NTT'));
        const pop = popover() as HTMLElement;
        expect(pop).not.toBeNull();
        const overlay = document.getElementById('right-modal');
        expect(overlay?.contains(pop)).toBe(true);
        expect(pop.parentElement).toBe(overlay);
    });

    it('falls back to document.body when the hint is not inside a modal', () => {
        render(<MarkdownRenderer tutorHints>{SAMPLE}</MarkdownRenderer>);
        fireEvent.click(hintButton('NTT'));
        expect(popover()?.parentElement).toBe(document.body);
    });
});

describe('tutor hint code forms render literally', () => {
    const annotation = '{{NTT|<b>meaning</b>}}';
    const literal = '<b>meaning</b>';

    it.each([
        ['a blockquoted fence', `> \`\`\`\n> ${annotation}\n> \`\`\``],
        ['an indented code block', `Example:\n\n    ${annotation}`],
        ['an inline span across a newline', `see \`first\n${annotation}\` after`],
    ])('keeps %s copyable, with no HTML-escaping', (_name, source) => {
        const { container } = render(<MarkdownRenderer tutorHints>{source}</MarkdownRenderer>);
        expect(document.querySelector('[data-tutor-hint]')).toBeNull();
        const code = container.querySelector('code');
        expect(code?.textContent).toContain(`{{NTT|${literal}}}`);
        expect(code?.textContent).not.toContain('&lt;');
    });
});

describe('tutor hint Escape with several open hints', () => {
    const TWO = 'See {{AAA|First definition.}} and {{BBB|Second definition.}} here.';

    it('closes every open hint with one Escape and leaves focus where it was', async () => {
        render(
            <>
                <button type="button">before</button>
                <MarkdownRenderer tutorHints>{TWO}</MarkdownRenderer>
            </>
        );
        screen.getByRole('button', { name: 'before' }).focus();
        await userEvent.tab();
        const a = hintButton('AAA');
        const b = hintButton('BBB');
        expect(a).toHaveFocus();
        pointer(b, 'pointerover', 'mouse');
        pointer(b, 'pointerenter', 'mouse');
        expect(document.querySelectorAll('[data-tutor-hint-popover]')).toHaveLength(2);
        pressKey('Escape');
        expect(document.querySelectorAll('[data-tutor-hint-popover]')).toHaveLength(0);
        expect(a).toHaveFocus();
        expect(a).toHaveAttribute('aria-expanded', 'false');
        expect(b).toHaveAttribute('aria-expanded', 'false');
        // A second Escape must not move focus anywhere.
        pressKey('Escape');
        expect(a).toHaveFocus();
    });

    it('still keeps Escape from reaching a bubbling modal listener while a hint is open, and not otherwise', () => {
        const modalClose = vi.fn();
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') modalClose();
        };
        document.body.addEventListener('keydown', onKey);
        try {
            render(<MarkdownRenderer tutorHints>{TWO}</MarkdownRenderer>);
            fireEvent.click(hintButton('AAA'));
            pressKey('Escape');
            expect(modalClose).not.toHaveBeenCalled();
            pressKey('Escape');
            expect(modalClose).toHaveBeenCalledTimes(1);
        } finally {
            document.body.removeEventListener('keydown', onKey);
        }
    });
});

describe('tutor hint Escape after hover', () => {
    it('closes a hover-opened popover on Escape without moving focus or reopening it', () => {
        render(<MarkdownRenderer tutorHints>{SAMPLE}</MarkdownRenderer>);
        const button = hintButton('NTT');
        pointer(button, 'pointerover', 'mouse');
        pointer(button, 'pointerenter', 'mouse');
        expect(popover()).not.toBeNull();
        expect(button).not.toHaveFocus();
        pressKey('Escape');
        expect(popover()).toBeNull();
        expect(button).not.toHaveFocus();
        expect(button).toHaveAttribute('aria-expanded', 'false');
    });
});

describe('tutor hint keyboard activation and blur', () => {
    const setup = () =>
        render(
            <>
                <button type="button">before</button>
                <MarkdownRenderer tutorHints>{SAMPLE}</MarkdownRenderer>
                <button type="button">after</button>
            </>
        );

    it('closes a definition opened with Tab and Enter once Tab moves focus to the next control', async () => {
        setup();
        screen.getByRole('button', { name: 'before' }).focus();
        await userEvent.tab();
        const button = hintButton('NTT');
        expect(button).toHaveFocus();
        pressActivationKey(button, 'Enter');
        expect(popover()).not.toBeNull();
        await userEvent.tab();
        expect(hintButton('ML-KEM')).toHaveFocus();
        expect(button).toHaveAttribute('aria-expanded', 'false');
    });

    it('closes a definition opened with Tab and Space once Tab moves focus away', async () => {
        setup();
        screen.getByRole('button', { name: 'before' }).focus();
        await userEvent.tab();
        const button = hintButton('NTT');
        pressActivationKey(button, ' ');
        expect(popover()).not.toBeNull();
        await userEvent.tab();
        expect(hintButton('ML-KEM')).toHaveFocus();
        expect(button).toHaveAttribute('aria-expanded', 'false');
    });

    it('keeps the existing single Escape close after keyboard activation and leaves focus on the term', async () => {
        setup();
        screen.getByRole('button', { name: 'before' }).focus();
        await userEvent.tab();
        const button = hintButton('NTT');
        pressActivationKey(button, 'Enter');
        expect(popover()).not.toBeNull();
        pressKey('Escape');
        expect(popover()).toBeNull();
        expect(button).toHaveFocus();
    });

    it('keeps a tapped definition pinned when the tap blurs the trigger', () => {
        setup();
        const button = hintButton('NTT');
        pointer(button, 'pointerdown', 'touch');
        fireEvent.click(button);
        expect(popover()).not.toBeNull();
        fireEvent.blur(button);
        expect(popover()).not.toBeNull();
        expect(button).toHaveAttribute('aria-expanded', 'true');
    });

    it('keeps a mouse hover definition while the pointer stays on the term', async () => {
        setup();
        const button = hintButton('NTT');
        pointer(button, 'pointerover', 'mouse');
        pointer(button, 'pointerenter', 'mouse');
        expect(popover()).not.toBeNull();
        await new Promise(resolve => setTimeout(resolve, 200));
        expect(popover()).not.toBeNull();
    });
});

describe('tutor hint mixed pointer and keyboard pins', () => {
    const setup = () =>
        render(
            <>
                <MarkdownRenderer tutorHints>{SAMPLE}</MarkdownRenderer>
                <button type="button">after</button>
            </>
        );

    it('closes a keyboard pin made after a pointer pin was dismissed with Escape', async () => {
        setup();
        const button = hintButton('NTT');
        // Click pins it; in browsers that focus a clicked button, focus lands on the term.
        await userEvent.click(button);
        button.focus();
        expect(popover()).not.toBeNull();
        pressKey('Escape');
        expect(popover()).toBeNull();
        expect(button).toHaveFocus();
        // Enter reopens it as a keyboard pin.
        pressActivationKey(button, 'Enter');
        expect(popover()).not.toBeNull();
        await userEvent.tab();
        expect(button).not.toHaveFocus();
        expect(button).toHaveAttribute('aria-expanded', 'false');
    });

    it('keeps a pointer pin made after a keyboard pin was dismissed with Escape', () => {
        setup();
        const button = hintButton('NTT');
        button.focus();
        pressActivationKey(button, 'Enter');
        expect(popover()).not.toBeNull();
        pressKey('Escape');
        expect(popover()).toBeNull();
        pointer(button, 'pointerdown', 'touch');
        fireEvent.click(button);
        expect(popover()).not.toBeNull();
        fireEvent.blur(button);
        expect(button).toHaveAttribute('aria-expanded', 'true');
    });
});
