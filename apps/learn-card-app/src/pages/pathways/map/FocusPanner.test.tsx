import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import FocusPanner from './FocusPanner';
import { NODE_HEIGHT, NODE_WIDTH } from './layout';

const flow = vi.hoisted(() => {
    const setCenter = vi.fn();
    return {
        initialized: false,
        width: 0,
        height: 0,
        setCenter,
        ready: { viewportInitialized: true, setCenter },
        notReady: { viewportInitialized: false, setCenter },
    };
});

vi.mock('@xyflow/react', () => ({
    useReactFlow: () => (flow.initialized ? flow.ready : flow.notReady),
    useStore: (selector: (state: { width: number; height: number }) => boolean) => selector(flow),
}));

const positions = [
    { id: 'first', x: 20, y: -140, level: 0 },
    { id: 'second', x: 220, y: 0, level: 1 },
];

describe('FocusPanner', () => {
    beforeEach(() => {
        flow.initialized = false;
        flow.width = 0;
        flow.height = 0;
        flow.setCenter.mockReset();
    });
    afterEach(cleanup);

    it('waits for the controller and measured canvas, then centers immediately', () => {
        const view = render(<FocusPanner focusId="first" positions={positions} zoom={1.1} />);
        expect(flow.setCenter).not.toHaveBeenCalled();

        flow.initialized = true;
        view.rerender(<FocusPanner focusId="first" positions={positions} zoom={1.1} />);
        expect(flow.setCenter).not.toHaveBeenCalled();

        flow.width = 800;
        view.rerender(<FocusPanner focusId="first" positions={positions} zoom={1.1} />);
        expect(flow.setCenter).not.toHaveBeenCalled();

        flow.height = 600;
        view.rerender(<FocusPanner focusId="first" positions={positions} zoom={1.1} />);
        expect(flow.setCenter).toHaveBeenCalledTimes(1);
        expect(flow.setCenter).toHaveBeenLastCalledWith(
            20 + NODE_WIDTH / 2,
            -140 + NODE_HEIGHT / 2,
            { zoom: 1.1, duration: 0 }
        );
    });

    it('keeps the learner’s viewport on resize and animates a later focus change', () => {
        flow.initialized = true;
        flow.width = 800;
        flow.height = 600;
        const view = render(<FocusPanner focusId="first" positions={positions} zoom={1} />);

        flow.width = 1000;
        view.rerender(<FocusPanner focusId="first" positions={positions} zoom={1} />);
        expect(flow.setCenter).toHaveBeenCalledTimes(1);

        view.rerender(<FocusPanner focusId="second" positions={positions} zoom={1} />);
        expect(flow.setCenter).toHaveBeenCalledTimes(2);
        expect(flow.setCenter).toHaveBeenLastCalledWith(220 + NODE_WIDTH / 2, NODE_HEIGHT / 2, {
            zoom: 1,
            duration: 500,
        });
    });
});
