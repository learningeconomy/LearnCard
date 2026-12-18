import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestHistory, TestRouter } from 'learn-card-base/test-utils/testRouter';

const modal = vi.hoisted(() => ({
    newModal: vi.fn(),
    closeModal: vi.fn(),
    closeAllModals: vi.fn(),
}));
const chunk = vi.hoisted(() => ({ fail: false }));

vi.mock('learn-card-base', () => ({
    useModal: () => modal,
    useDeviceTypeByWidth: () => ({ isDesktop: false }),
    ModalTypes: { FullScreen: 'FullScreen', Right: 'Right' },
    getLogger: () => ({ warn: () => undefined, error: () => undefined }),
}));
vi.mock('../../new-ai-session/newAiSession.helpers', () => ({
    getAiTopicTitle: () => 'Fractions',
}));
const renderTopic = async () => {
    // Fresh module graph and chunk mock per test, so the lazy chunk can load or fail.
    vi.resetModules();
    vi.doMock('../../ai-sessions/AiSessionsContainer', () => {
        if (chunk.fail) throw new TypeError('Failed to fetch dynamically imported module');
        return { default: () => <p>Sessions</p> };
    });
    const { TopicsItem } = await import('./TopicsItem');
    const history = createTestHistory({ initialEntries: ['/ai/passport'] });
    render(
        <TestRouter history={history}>
            <TopicsItem topicBoost={{ uri: 'boost:topic/1' } as never} sessions={[]} />
        </TestRouter>
    );
    fireEvent.click(screen.getByRole('button'));
    return history;
};

beforeEach(() => {
    modal.newModal.mockReset();
    modal.closeAllModals.mockReset();
    chunk.fail = false;
});

afterEach(cleanup);

describe('TopicsItem on mobile', () => {
    it('opens the topic sessions modal once the chunk loads', async () => {
        const history = await renderTopic();

        await waitFor(() => expect(modal.newModal).toHaveBeenCalledOnce());
        expect(history.location.pathname).toBe('/ai/passport');
    });

    it('falls back to the sessions page when the chunk fails to load', async () => {
        chunk.fail = true;
        const history = await renderTopic();

        await waitFor(() => expect(history.location.pathname).toBe('/ai/sessions'));
        expect(history.location.search).toBe(
            `?topicBoostUri=${encodeURIComponent('boost:topic/1')}`
        );
        expect(modal.closeAllModals).toHaveBeenCalledOnce();
        expect(modal.newModal).not.toHaveBeenCalled();
    });
});
