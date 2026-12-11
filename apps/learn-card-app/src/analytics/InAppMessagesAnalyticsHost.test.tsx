import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { InAppMessageHostProps, InAppMessagePresentationEvent } from 'learn-card-base';
import { InAppMessagesAnalyticsHost } from './InAppMessagesAnalyticsHost';
import {
    clearInAppMessageRequest,
    getInAppMessageRequest,
    requestInAppMessage,
} from 'learn-card-base/in-app-messages/deepLinkRequestStore';

const state = vi.hoisted(() => ({
    track: vi.fn(),
    classLinkSignInHandoff: false,
    accountDid: null as string | null,
    managedDid: undefined as string | undefined,
    campaigns: vi.fn(),
    onEvent: undefined as InAppMessageHostProps['onEvent'],
}));
vi.mock('learn-card-base', () => ({
    useMyCampaigns: () => state.campaigns(),
    InAppMessageHost: (props: InAppMessageHostProps) => {
        state.onEvent = props.onEvent;
        return <div data-testid="message-presentation" />;
    },
}));
vi.mock('learn-card-base/stores/currentUserStore', () => ({
    useIsLoggedIn: () => Boolean(state.accountDid),
}));
vi.mock('learn-card-base/stores/walletStore', () => ({
    switchedProfileStore: { use: { switchedDid: () => state.managedDid } },
    walletStore: {
        use: { wallet: () => (state.accountDid ? { id: { did: () => state.accountDid } } : null) },
    },
}));
vi.mock('../pages/campaigns/useCampaignTestDelivery', () => ({
    useCampaignTestDelivery: () => undefined,
}));
vi.mock('../providers/AuthCoordinatorProvider', () => ({
    useAppAuth: () => ({ classLinkSignInHandoff: state.classLinkSignInHandoff }),
}));
vi.mock('./context', () => ({ useAnalytics: () => ({ track: state.track }) }));
afterEach(() => {
    cleanup();
    state.track.mockClear();
    state.campaigns.mockClear();
    state.classLinkSignInHandoff = false;
    state.accountDid = null;
    state.managedDid = undefined;
    clearInAppMessageRequest();
});

it('forwards only allowlisted metadata and excludes previews', () => {
    render(
        <MemoryRouter>
            <InAppMessagesAnalyticsHost />
        </MemoryRouter>
    );
    const event: InAppMessagePresentationEvent & { credential: string; url: string } = {
        type: 'action',
        messageId: 'intro',
        presentation: 'story',
        source: 'flag',
        actionIndex: 0,
        actionSource: 'step',
        actionType: 'dismiss',
        stepIndex: 1,
        credential: 'private',
        url: 'private',
    };
    state.onEvent?.(event);
    expect(state.track).toHaveBeenCalledWith('in_app_message_action', {
        messageId: 'intro',
        presentation: 'story',
        source: 'flag',
        actionIndex: 0,
        actionSource: 'step',
        actionType: 'dismiss',
        stepIndex: 1,
    });
    state.onEvent?.({ ...event, source: 'override' });
    state.onEvent?.({ ...event, source: 'test' });
    expect(state.track).toHaveBeenCalledOnce();
});

it('keeps the message host and campaign queries suspended until the account handoff ends', () => {
    const host = () => (
        <MemoryRouter>
            <InAppMessagesAnalyticsHost />
        </MemoryRouter>
    );
    const { rerender } = render(host());
    expect(screen.getByTestId('message-presentation')).toBeTruthy();
    state.campaigns.mockClear();
    state.classLinkSignInHandoff = true;
    rerender(host());
    expect(screen.queryByTestId('message-presentation')).toBeNull();
    expect(state.campaigns).not.toHaveBeenCalled();
    expect(state.track).not.toHaveBeenCalled();
    // The shared flag remains set during destination boot as well as the callback.
    rerender(host());
    expect(screen.queryByTestId('message-presentation')).toBeNull();
    expect(state.campaigns).not.toHaveBeenCalled();
    state.classLinkSignInHandoff = false;
    rerender(host());
    expect(screen.getByTestId('message-presentation')).toBeTruthy();
    expect(state.campaigns).toHaveBeenCalledOnce();
});

it('clears an account-scoped pending request when the handoff changes profiles before the host resumes', () => {
    const host = () => (
        <MemoryRouter>
            <InAppMessagesAnalyticsHost />
        </MemoryRouter>
    );
    state.accountDid = 'did:example:first';
    state.managedDid = 'did:example:managed';
    const { rerender } = render(host());
    requestInAppMessage('fixture-message');
    state.classLinkSignInHandoff = true;
    rerender(host());
    expect(screen.queryByTestId('message-presentation')).toBeNull();
    state.accountDid = null;
    state.managedDid = undefined;
    rerender(host());
    expect(getInAppMessageRequest()).toBeNull();
    state.accountDid = 'did:example:destination';
    state.classLinkSignInHandoff = false;
    rerender(host());
    expect(screen.getByTestId('message-presentation')).toBeTruthy();
    expect(getInAppMessageRequest()).toBeNull();
    expect(state.track).not.toHaveBeenCalled();
});

it('does not discard a signed-out pending request when sign-in first establishes an account', () => {
    const host = () => (
        <MemoryRouter>
            <InAppMessagesAnalyticsHost />
        </MemoryRouter>
    );
    state.classLinkSignInHandoff = true;
    requestInAppMessage('fixture-message');
    const { rerender } = render(host());
    state.accountDid = 'did:example:destination';
    state.classLinkSignInHandoff = false;
    rerender(host());
    expect(getInAppMessageRequest()?.messageId).toBe('fixture-message');
});

it('keeps the pending request if the handoff ends on the same profile', () => {
    const host = () => (
        <MemoryRouter>
            <InAppMessagesAnalyticsHost />
        </MemoryRouter>
    );
    state.accountDid = 'did:example:first';
    const { rerender } = render(host());
    requestInAppMessage('fixture-message');
    state.classLinkSignInHandoff = true;
    rerender(host());
    state.classLinkSignInHandoff = false;
    rerender(host());
    expect(getInAppMessageRequest()?.messageId).toBe('fixture-message');
});

it('handles a destination transition without an intervening idle render', () => {
    const host = () => (
        <MemoryRouter>
            <InAppMessagesAnalyticsHost />
        </MemoryRouter>
    );
    state.accountDid = 'did:example:first';
    const { rerender } = render(host());
    requestInAppMessage('fixture-message');
    state.classLinkSignInHandoff = true;
    rerender(host());
    state.accountDid = 'did:example:destination';
    state.classLinkSignInHandoff = false;
    rerender(host());
    expect(getInAppMessageRequest()).toBeNull();
});
