import { useEffect, useRef, useState } from 'react';
import { useReactFlow, useStore } from '@xyflow/react';

import { NODE_HEIGHT, NODE_WIDTH, type NodePosition } from './layout';

/** Center the focused node once the map has a usable viewport. */
const FocusPanner: React.FC<{
    focusId: string | null;
    positions: NodePosition[];
    zoom: number;
}> = ({ focusId, positions, zoom }) => {
    const rf = useReactFlow();
    const domNode = useStore(state => state.domNode);
    const width = useStore(state => state.width);
    const height = useStore(state => state.height);
    const [measuredSize, setMeasuredSize] = useState({ width: 0, height: 0 });
    const lastCenterRef = useRef<{ focusId: string; x: number; y: number; zoom: number } | null>(
        null
    );

    useEffect(() => {
        // React Flow measures this renderer using offsetWidth/offsetHeight.
        // Its store may contain a 500px fallback while the element is hidden,
        // so observe the actual element as well as the store dimensions.
        const renderer = domNode?.querySelector<HTMLElement>('.react-flow__renderer');
        if (!renderer) return;

        const measure = () => {
            const nextWidth = renderer.offsetWidth;
            const nextHeight = renderer.offsetHeight;
            setMeasuredSize(previous =>
                previous.width === nextWidth && previous.height === nextHeight
                    ? previous
                    : { width: nextWidth, height: nextHeight }
            );
        };

        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(renderer);
        return () => observer.disconnect();
    }, [domNode]);

    useEffect(() => {
        const renderer = domNode?.querySelector<HTMLElement>('.react-flow__renderer');
        if (
            !rf.viewportInitialized ||
            !focusId ||
            !renderer ||
            measuredSize.width <= 0 ||
            measuredSize.height <= 0 ||
            renderer.offsetWidth !== measuredSize.width ||
            renderer.offsetHeight !== measuredSize.height ||
            measuredSize.width !== width ||
            measuredSize.height !== height
        )
            return;

        const pos = positions.find(p => p.id === focusId);
        if (!pos) return;

        const lastCenter = lastCenterRef.current;
        if (
            lastCenter?.focusId === focusId &&
            lastCenter.x === pos.x &&
            lastCenter.y === pos.y &&
            lastCenter.zoom === zoom
        )
            return;

        // Node positions refer to their top-left corners, not their centers.
        rf.setCenter(pos.x + NODE_WIDTH / 2, pos.y + NODE_HEIGHT / 2, {
            zoom,
            // Avoid an initial animated jump; animate later focus changes.
            duration: lastCenter ? 500 : 0,
        });
        lastCenterRef.current = { focusId, x: pos.x, y: pos.y, zoom };
    }, [focusId, positions, rf, zoom, width, height, measuredSize, domNode]);

    return null;
};

export default FocusPanner;
