import React from 'react';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ value: false }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.value } }));

import Root from './root';
import { registerApp } from './routing/appRegistry';

const WEB_VIEWPORT = 'viewport-fit=cover, width=device-width, initial-scale=1.0';

const renderRoot = () => {
    const viewport = document.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = WEB_VIEWPORT;
    document.head.append(viewport);
    registerApp(() => <main>app</main>);
    render(<Root />);
    return [...document.querySelectorAll<HTMLMetaElement>('meta[name="viewport"]')];
};

describe('Root viewport', () => {
    afterEach(() => {
        document.head.querySelectorAll('meta[name="viewport"]').forEach(node => node.remove());
    });

    it('locks native zoom on the one viewport tag once the app has rendered', () => {
        native.value = true;
        const viewports = renderRoot();
        expect(viewports).toHaveLength(1);
        expect(viewports[0]!.content).toBe(
            `${WEB_VIEWPORT}, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no`
        );
    });

    it('keeps browser zoom on the web', () => {
        native.value = false;
        const viewports = renderRoot();
        expect(viewports).toHaveLength(1);
        expect(viewports[0]!.content).toBe(WEB_VIEWPORT);
    });
});
