import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ReactFlow, ReactFlowProvider, useStore } from '@xyflow/react';
import '@xyflow/react/dist/style.css';

import FocusPanner from '../../../src/pages/pathways/map/FocusPanner';

const positions = [
    { id: 'first', x: 0, y: 0, level: 0 },
    { id: 'second', x: 0, y: -140, level: 1 },
];
const nodes = positions.map(({ id, x, y }) => ({
    id,
    position: { x, y },
    data: { label: id },
    style: { width: 200, height: 80 },
}));

const Diagnostics = () => {
    const width = useStore(state => state.width);
    const height = useStore(state => state.height);
    const initialized = useStore(state => !!state.panZoom);
    return (
        <output
            data-testid="flow-state"
            data-width={width}
            data-height={height}
            data-ready={initialized}
        />
    );
};

const App = () => {
    const params = new URLSearchParams(window.location.search);
    const [visible, setVisible] = useState(!params.has('hidden'));
    const [focusId, setFocusId] = useState('first');
    const width = Number(params.get('width') ?? 1000);

    return (
        <>
            <button id="toggle" onClick={() => setVisible(value => !value)}>
                Toggle map
            </button>
            <button id="focus" onClick={() => setFocusId('second')}>
                Focus second
            </button>
            <div id="canvas" style={{ display: visible ? 'block' : 'none', width, height: 600 }}>
                <ReactFlowProvider>
                    <ReactFlow
                        nodes={nodes}
                        edges={[]}
                        minZoom={0.3}
                        maxZoom={1.5}
                        nodesDraggable={false}
                    >
                        <FocusPanner focusId={focusId} positions={positions} zoom={1.1} />
                        <Diagnostics />
                    </ReactFlow>
                </ReactFlowProvider>
            </div>
        </>
    );
};

createRoot(document.getElementById('root')!).render(<App />);
