import { useEffect, useRef } from 'react';
import { useReactFlow, useStore } from '@xyflow/react';

import { NODE_HEIGHT, NODE_WIDTH, type NodePosition } from './layout';

/** Center the focused node once the map has a usable viewport. */
const FocusPanner: React.FC<{
    focusId: string | null;
    positions: NodePosition[];
    zoom: number;
}> = ({ focusId, positions, zoom }) => {
    const rf = useReactFlow();
    // A route can mount while it is hidden. React Flow may initialize
    // its pan/zoom controller before it has measured the visible canvas.
    // Subscribe to readiness, not the dimensions themselves, so ordinary
    // resizes do not pull the map away from a learner's chosen position.
    const hasViewportSize = useStore(state => state.width > 0 && state.height > 0);
    const hasPannedRef = useRef(false);

    useEffect(() => {
        if (!rf.viewportInitialized || !hasViewportSize || !focusId) return;

        const pos = positions.find(p => p.id === focusId);
        if (!pos) return;

        // Node positions refer to their top-left corners, not their centers.
        rf.setCenter(pos.x + NODE_WIDTH / 2, pos.y + NODE_HEIGHT / 2, {
            zoom,
            // Avoid an initial animated jump; animate later focus changes.
            duration: hasPannedRef.current ? 500 : 0,
        });
        hasPannedRef.current = true;
    }, [focusId, positions, rf, zoom, hasViewportSize]);

    return null;
};

export default FocusPanner;
