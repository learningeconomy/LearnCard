import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppSelect } from './AppSelect';

let appRoot: HTMLElement;

beforeEach(() => {
    appRoot = Object.assign(document.createElement('div'), { className: 'app-root' });
    document.body.appendChild(appRoot);
});

afterEach(() => {
    cleanup();
    appRoot.remove();
    document.body.className = '';
});

const options = [
    { value: 'social', label: 'Social Badge' },
    { value: 'merit', label: 'Merit Badge' },
    { value: 'id', label: 'ID' },
];

const Harness: React.FC<{ onValueChange?: (value: string) => void; selectedText?: string }> = ({
    onValueChange,
    selectedText,
}) => {
    const [value, setValue] = useState('merit');
    return (
        <AppSelect
            value={value}
            options={options}
            selectedText={selectedText}
            aria-label="Category"
            mode="md"
            onValueChange={next => {
                setValue(next);
                onValueChange?.(next);
            }}
        />
    );
};

describe('AppSelect', () => {
    it('shows the selected label and opens a radio list with the value checked', async () => {
        render(<Harness />);
        const trigger = screen.getByRole('button', { name: 'Category' });
        expect(trigger).toHaveTextContent('Merit Badge');
        expect(trigger).toHaveAttribute('aria-expanded', 'false');

        fireEvent.click(trigger);
        const group = await screen.findByRole('radiogroup', { name: 'Category' });
        expect(trigger).toHaveAttribute('aria-expanded', 'true');
        expect(trigger).toHaveAttribute('aria-controls', group.id);
        expect(screen.getByRole('radio', { name: 'Merit Badge' })).toHaveAttribute(
            'aria-checked',
            'true'
        );
        expect(screen.getByRole('radio', { name: 'ID' })).toHaveAttribute('tabindex', '-1');
    });

    it('opens a named dialog popover, matching aria-haspopup="dialog" on the trigger', async () => {
        render(<Harness />);
        const trigger = screen.getByRole('button', { name: 'Category' });
        expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');

        fireEvent.click(trigger);
        const dialog = await screen.findByRole('dialog', { name: 'Category' });
        expect(dialog).toHaveClass('app-select-popover');
        expect(dialog).toHaveAttribute('aria-modal', 'true');
        expect(dialog.querySelector('[role="radiogroup"]')).not.toBeNull();
    });

    it('reports a different pick, closes, and ignores re-picking the current value', async () => {
        const onValueChange = vi.fn();
        render(<Harness onValueChange={onValueChange} />);
        const trigger = screen.getByRole('button', { name: 'Category' });

        fireEvent.click(trigger);
        fireEvent.click(await screen.findByRole('radio', { name: 'Merit Badge' }));
        await waitFor(() => expect(screen.queryByRole('radiogroup')).toBeNull());
        expect(onValueChange).not.toHaveBeenCalled();

        fireEvent.click(trigger);
        fireEvent.click(await screen.findByRole('radio', { name: 'ID' }));
        await waitFor(() => expect(screen.queryByRole('radiogroup')).toBeNull());
        expect(onValueChange).toHaveBeenCalledWith('id');
        expect(trigger).toHaveTextContent('ID');
    });

    it('moves focus between options with the arrow keys, wrapping at the ends', async () => {
        render(<Harness />);
        fireEvent.click(screen.getByRole('button', { name: 'Category' }));
        const merit = await screen.findByRole('radio', { name: 'Merit Badge' });
        merit.focus();
        fireEvent.keyDown(merit, { key: 'ArrowDown' });
        expect(screen.getByRole('radio', { name: 'ID' })).toHaveFocus();
        fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
        expect(screen.getByRole('radio', { name: 'Social Badge' })).toHaveFocus();
        fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
        expect(screen.getByRole('radio', { name: 'ID' })).toHaveFocus();
    });

    it('shows selectedText instead of the label, and the placeholder when nothing is selected', () => {
        const { rerender } = render(<Harness selectedText=" " />);
        expect(screen.getByRole('button', { name: 'Category' })).not.toHaveTextContent(
            'Merit Badge'
        );
        rerender(
            <AppSelect options={options} placeholder="Pick one" aria-label="Empty" mode="ios" />
        );
        const trigger = screen.getByRole('button', { name: 'Empty' });
        expect(trigger).toHaveTextContent('Pick one');
        expect(trigger).toHaveClass('app-select-ios');
    });

    it('does not open while disabled', () => {
        render(<AppSelect options={options} value="id" aria-label="Locked" disabled />);
        const trigger = screen.getByRole('button', { name: 'Locked' });
        expect(trigger).toBeDisabled();
        fireEvent.click(trigger);
        expect(screen.queryByRole('radiogroup')).toBeNull();
    });
    describe('menu placement', () => {
        const triggerBox = { top: 400, left: 200, width: 300, height: 40 };
        const content = () =>
            document.querySelector<HTMLElement>('.app-select-popover .app-popover-content');

        const openWith = async (init: MouseEventInit) => {
            render(<Harness />);
            const trigger = screen.getByRole('button', { name: 'Category' });
            vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
                ...triggerBox,
                right: triggerBox.left + triggerBox.width,
                bottom: triggerBox.top + triggerBox.height,
                x: triggerBox.left,
                y: triggerBox.top,
                toJSON: () => ({}),
            });
            fireEvent.click(trigger, init);
            await screen.findByRole('radiogroup', { name: 'Category' });
            await waitFor(() => expect(content()?.style.top).not.toBe(''));
            // `calc(<top>px + var(--offset-y, 0px))`
            return Number(/calc\((-?[\d.]+)px/.exec(content()!.style.top)?.[1]);
        };

        it('anchors a keyboard-opened menu (Enter / Space: detail 0, no pointer) to the button', async () => {
            const top = await openWith({ detail: 0, clientX: 0, clientY: 0 });
            expect(top).toBeGreaterThanOrEqual(triggerBox.top);
        });

        it('keeps a pointer-opened menu at the pointer', async () => {
            const top = await openWith({ detail: 1, clientX: 250, clientY: 60 });
            expect(top).toBeLessThan(triggerBox.top);
            expect(top).toBeGreaterThanOrEqual(60);
        });
    });
});
