import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import FocusPanner from './FocusPanner';
import { NODE_HEIGHT, NODE_WIDTH } from './layout';

const flow = vi.hoisted(() => {
    const setCenter = vi.fn();
    return {
        initialized: false,
        width: 0,
        height: 0,
        domNode: null as HTMLElement | null,
        setCenter,
        ready: { viewportInitialized: true, setCenter },
        notReady: { viewportInitialized: false, setCenter },
    };
});

vi.mock('@xyflow/react', () => ({
    useReactFlow: () => (flow.initialized ? flow.ready : flow.notReady),
    useStore: (selector: (state: typeof flow) => unknown) => selector(flow),
}));

const positions = [
    { id: 'first', x: 20, y: -140, level: 0 },
    { id: 'second', x: 220, y: 0, level: 1 },
];

describe('FocusPanner', () => {
    let renderer: HTMLElement;
    let resize: () => void;
    let actualWidth: number;
    let actualHeight: number;

    beforeEach(() => {
        flow.initialized = false;
        flow.width = 0;
        flow.height = 0;
        flow.setCenter.mockReset();
        actualWidth = 0;
        actualHeight = 0;
        renderer = document.createElement('div');
        renderer.className = 'react-flow__renderer';
        Object.defineProperties(renderer, {
            offsetWidth: { get: () => actualWidth },
            offsetHeight: { get: () => actualHeight },
        });
        flow.domNode = document.createElement('div');
        flow.domNode.appendChild(renderer);
        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(callback: () => void) {
                    resize = callback;
                }
                observe() {}
                disconnect() {}
            }
        );
    });
    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it('waits for the actual canvas and matching React Flow dimensions instead of the 500px fallback', () => {
        flow.initialized = true;
        flow.width = 500;
        flow.height = 500;
        const view = render(<FocusPanner focusId="first" positions={positions} zoom={1.1} />);
        expect(flow.setCenter).not.toHaveBeenCalled();

        actualWidth = 800;
        actualHeight = 600;
        act(() => resize());
        expect(flow.setCenter).not.toHaveBeenCalled();

        flow.width = 800;
        flow.height = 600;
        view.rerender(<FocusPanner focusId="first" positions={positions} zoom={1.1} />);
        expect(flow.setCenter).toHaveBeenCalledTimes(1);
        expect(flow.setCenter).toHaveBeenLastCalledWith(
            20 + NODE_WIDTH / 2,
            -140 + NODE_HEIGHT / 2,
            { zoom: 1.1, duration: 0 }
        );
    });

    it('preserves manual pan across hide/show but centers a changed focus or position', () => {
        flow.initialized = true;
        flow.width = actualWidth = 800;
        flow.height = actualHeight = 600;
        const view = render(<FocusPanner focusId="first" positions={positions} zoom={1} />);
        expect(flow.setCenter).toHaveBeenCalledTimes(1);

        actualWidth = actualHeight = 0;
        flow.width = flow.height = 500;
        act(() => resize());
        view.rerender(<FocusPanner focusId="first" positions={positions} zoom={1} />);
        actualWidth = flow.width = 800;
        actualHeight = flow.height = 600;
        act(() => resize());
        view.rerender(<FocusPanner focusId="first" positions={positions} zoom={1} />);
        expect(flow.setCenter).toHaveBeenCalledTimes(1);

        view.rerender(<FocusPanner focusId="second" positions={positions} zoom={1} />);
        expect(flow.setCenter).toHaveBeenCalledTimes(2);
        expect(flow.setCenter).toHaveBeenLastCalledWith(220 + NODE_WIDTH / 2, NODE_HEIGHT / 2, {
            zoom: 1,
            duration: 500,
        });

        const shifted = positions.map(pos => (pos.id === 'second' ? { ...pos, x: 300 } : pos));
        view.rerender(<FocusPanner focusId="second" positions={shifted} zoom={1} />);
        expect(flow.setCenter).toHaveBeenCalledTimes(3);
        expect(flow.setCenter).toHaveBeenLastCalledWith(300 + NODE_WIDTH / 2, NODE_HEIGHT / 2, {
            zoom: 1,
            duration: 500,
        });
    });

    it('centers a focus change deferred while the canvas is hidden', () => {
        flow.initialized = true;
        flow.width = actualWidth = 800;
        flow.height = actualHeight = 600;
        const view = render(<FocusPanner focusId="first" positions={positions} zoom={1} />);

        // The focus can change before ResizeObserver reports that it is hidden.
        actualWidth = actualHeight = 0;
        view.rerender(<FocusPanner focusId="second" positions={positions} zoom={1} />);
        expect(flow.setCenter).toHaveBeenCalledTimes(1);

        flow.width = flow.height = 500;
        act(() => resize());
        view.rerender(<FocusPanner focusId="second" positions={positions} zoom={1} />);
        expect(flow.setCenter).toHaveBeenCalledTimes(1);

        actualWidth = flow.width = 800;
        actualHeight = flow.height = 600;
        act(() => resize());
        view.rerender(<FocusPanner focusId="second" positions={positions} zoom={1} />);
        expect(flow.setCenter).toHaveBeenCalledTimes(2);
        expect(flow.setCenter).toHaveBeenLastCalledWith(220 + NODE_WIDTH / 2, NODE_HEIGHT / 2, {
            zoom: 1,
            duration: 500,
        });
    });
});
