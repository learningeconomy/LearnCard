import React from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppPopover } from './AppPopover';

/**
 * jsdom has no Web Animations API. This stand-in keeps the parts the overlays rely on: with
 * `fill: 'both'` the first keyframe holds until the animation runs and the last one holds after
 * `finish()`, while `cancel()` drops every animated style.
 */
function fakeAnimate(this: HTMLElement, keyframes: Keyframe[]): Animation {
    const style = this.style;
    const props = new Set<string>();
    const apply = (frame: Keyframe) => {
        for (const [prop, value] of Object.entries(frame)) {
            if (prop === 'offset' || prop === 'easing' || prop === 'composite') continue;
            props.add(prop);
            style.setProperty(prop, String(value));
        }
    };
    let settle: (value: unknown) => void = () => undefined;
    let fail: (reason: unknown) => void = () => undefined;
    const finished = new Promise((resolve, reject) => {
        settle = resolve;
        fail = reject;
    });
    if (keyframes[0]) apply(keyframes[0]);
    return {
        finished,
        finish: () => {
            const last = keyframes[keyframes.length - 1];
            if (last) apply(last);
            settle(undefined);
        },
        cancel: () => {
            for (const prop of props) style.removeProperty(prop);
            fail(new DOMException('cancelled', 'AbortError'));
        },
    } as unknown as Animation;
}

let appRoot: HTMLElement;

beforeEach(() => {
    appRoot = Object.assign(document.createElement('div'), { className: 'app-root' });
    document.body.appendChild(appRoot);
    Element.prototype.animate = fakeAnimate as typeof Element.prototype.animate;
});

afterEach(() => {
    cleanup();
    appRoot.remove();
    delete (Element.prototype as Partial<Element>).animate;
});

describe('animated={false}', () => {
    it('presents the overlay in its visible end state', async () => {
        const onDidPresent = vi.fn();
        render(
            <AppPopover isOpen animated={false} mode="md" onDidPresent={onDidPresent}>
                <button type="button">Item</button>
            </AppPopover>
        );

        await waitFor(() => expect(onDidPresent).toHaveBeenCalled());
        const wrapper = document.querySelector<HTMLElement>('.app-popover-wrapper');
        expect(wrapper?.style.opacity).toBe('1');
    });
});
