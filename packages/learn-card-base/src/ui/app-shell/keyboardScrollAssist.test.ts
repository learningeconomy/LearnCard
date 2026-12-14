import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { scrollFocusedFieldAboveKeyboard, startKeyboardScrollAssist } from './keyboardScrollAssist';

const placeAt = (element: HTMLElement, top: number, height = 40): void => {
    element.getBoundingClientRect = () =>
        ({ top, bottom: top + height, left: 0, right: 100, width: 100, height }) as DOMRect;
};

let field: HTMLInputElement;
let scrollIntoView: ReturnType<typeof vi.fn<(options?: ScrollIntoViewOptions) => void>>;

beforeEach(() => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 500 });
    field = document.createElement('input');
    scrollIntoView = vi.fn<(options?: ScrollIntoViewOptions) => void>();
    field.scrollIntoView = scrollIntoView;
    document.body.appendChild(field);
    field.focus();
});

afterEach(() => field.remove());

describe('keyboard scroll assist', () => {
    it('scrolls a focused field that the keyboard covers into view when the keyboard opens', () => {
        placeAt(field, 480);
        startKeyboardScrollAssist();

        window.dispatchEvent(new Event('keyboardDidShow'));

        expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', inline: 'nearest' });
    });

    it('leaves a field that is already visible above the keyboard alone', () => {
        placeAt(field, 200);

        scrollFocusedFieldAboveKeyboard();

        expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it('ignores focused controls that do not open the keyboard', () => {
        field.type = 'checkbox';
        placeAt(field, 480);

        scrollFocusedFieldAboveKeyboard();

        expect(scrollIntoView).not.toHaveBeenCalled();
    });
});
