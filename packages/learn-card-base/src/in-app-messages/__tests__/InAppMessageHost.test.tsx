// @vitest-environment jsdom
import React from 'react';
import { MemoryRouter } from 'react-router';
import { AppTabs, AppTabBar, AppTabButton } from '../../ui/app-shell/AppTabs';
import { createTestHistory, TestRouter } from '../../test-utils/testRouter';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { inAppMessageValidator, type InAppMessage } from '@learncard/types';
import { InAppMessageHost, type InAppMessageHostProps } from '../InAppMessageHost';
import * as presentationGate from '../usePresentationGate';
import {
    getMessageLastSeen,
    resetInAppMessageDismissals,
    shouldSuppressMessage,
} from '../dismissalStore';
import { iamDebug } from '../debug';
import { getInAppMessageFatigueState } from '../fatigueStore';
import { getRecentInAppMessageEvents, resetInAppMessageEventSession } from '../inAppMessageEvents';
import { setInAppMessageOverride } from '../debugOverrideStore';
import {
    requestInAppMessage,
    clearInAppMessageRequest,
    getInAppMessageRequest,
} from '../deepLinkRequestStore';
import type { MessagePresentationProps, InAppMessagePresentationEvent } from '../presentationTypes';
import type { CampaignMessageSource } from '../useMyCampaigns';
import { I18nProvider } from '../../i18n';
import { ModalsProvider, useModalsContext } from '../../components/modals/ModalsContext';
import { useModal } from '../../components/modals/useModal';

const launchDarkly = vi.hoisted(() => {
    const state = {
        native: false,
        gate: false,
        messages: [] as InAppMessage[],
        accountDid: 'alice' as string | null,
        flagDeliveryReady: true,
        flagDeliveryResolvers: [] as Array<() => void>,
    };

    return {
        state,
        client: {
            waitForInitialization: (): Promise<void> =>
                state.flagDeliveryReady
                    ? Promise.resolve()
                    : new Promise(resolve => state.flagDeliveryResolvers.push(resolve)),
        },
    };
});
const { state } = launchDarkly;

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => state.native } }));

vi.mock('launchdarkly-react-client-sdk', () => ({
    useFlags: () => ({ inAppMessagesV2: { messages: state.messages } }),
    useLDClient: () => launchDarkly.client,
}));
vi.mock('../useRuntimeContext', () => ({
    useInAppMessageRuntimeContext: () => ({
        ready: true,
        context: { platform: 'web', role: 'learner', versions: {}, now: Date.now() },
    }),
}));
vi.mock('../useCredentialFacts', () => ({
    useCredentialFacts: () => ({
        accountDid: state.accountDid,
        summaries: [],
        complete: true,
        total: 0,
        readsUsed: 0,
        backfillNow: vi.fn(),
        clearFacts: vi.fn(),
    }),
}));
vi.mock('../debug', () => ({ isInAppMessagesDebug: () => false, iamDebug: vi.fn() }));
vi.mock('../../stores/currentUserStore', () => ({ useIsLoggedIn: () => true }));
vi.mock('../../stores/redirectStore', () => ({ useIsOnboardingOpen: () => false }));
vi.mock('../../auth-status/useAuthStatus', () => ({
    useAuthStatus: () => ({ tag: 'ready', profile: { tag: 'present' } }),
}));
vi.mock('../debugGlobals', () => ({ installInAppMessagesDebugGlobals: () => undefined }));
vi.mock('../InAppMessageModal', () => ({
    InAppMessageModal: ({ message, onClose, onAction }: MessagePresentationProps) => (
        <>
            <button onClick={() => onClose('dismissed')}>{message.title}</button>
            <button
                onClick={() => {
                    onAction?.({ actionIndex: 0, actionType: 'internalLink' });
                    onClose('action');
                }}
            >
                Navigate
            </button>
        </>
    ),
}));
vi.mock('../InAppMessageBanner', () => ({ InAppMessageBanner: () => null }));
vi.mock('../../config/TenantConfigProvider', () => ({ useLinksConfig: () => ({}) }));
vi.mock('framer-motion', async importOriginal => {
    const original = await importOriginal<typeof import('framer-motion')>();
    return {
        ...original,
        AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
        useReducedMotion: () => true,
    };
});

beforeEach(() => {
    vi.spyOn(presentationGate, 'useInAppMessagePresentationGate').mockImplementation(() => ({
        canPresent: state.gate,
        pathname: '/passport',
        reason: state.gate ? 'ok' : 'suppressed-route',
    }));
});
afterEach(() => vi.restoreAllMocks());

describe('message host impressions', () => {
    beforeEach(() => {
        clearInAppMessageRequest();
        localStorage.clear();
        resetInAppMessageDismissals();
        resetInAppMessageEventSession();
        state.gate = false;
        state.native = false;
        state.accountDid = 'alice';
        state.flagDeliveryReady = true;
        state.flagDeliveryResolvers = [];
        state.messages = [inAppMessageValidator.parse({ id: 'test', title: 'Claim complete' })];
    });
    afterEach(() => {
        cleanup();
        setInAppMessageOverride(null);
        vi.useRealTimers();
    });

    describe('spotlight tours', () => {
        const history = () => createTestHistory({ initialEntries: ['/passport'] });
        beforeEach(() => {
            vi.mocked(presentationGate.useInAppMessagePresentationGate).mockRestore();
            vi.useFakeTimers();
            state.gate = true;
            vi.stubGlobal(
                'ResizeObserver',
                class {
                    observe() {}
                    disconnect() {}
                }
            );
            vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
                () => new DOMRect(80, 80, 80, 40)
            );
            Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
                configurable: true,
                value: vi.fn(),
            });
        });
        afterEach(() => {
            vi.unstubAllGlobals();
            Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
        });
        const start = async (
            steps: Array<{ anchor: string; title: string; route?: string }>,
            siblings: InAppMessage[] = [],
            hostProps: InAppMessageHostProps = {},
            additionalControls?: React.ReactNode
        ) => {
            state.messages = [
                inAppMessageValidator.parse({
                    id: 'tour',
                    title: 'Guide',
                    presentation: 'tour',
                    tour: { steps },
                    priority: 1,
                }),
                ...siblings,
            ];
            const onEvent = vi.fn();
            const activate = vi.fn();
            const router = history();
            const view = render(
                <TestRouter history={router}>
                    <I18nProvider
                        locale="es"
                        resolve={key => (key === 'inAppMessages.loading' ? 'Cargando…' : undefined)}
                    >
                        <button data-iam-anchor="one" onClick={activate}>
                            Real control
                        </button>
                        {additionalControls}
                        <InAppMessageHost settleDelayMs={100} {...hostProps} onEvent={onEvent} />
                    </I18nProvider>
                </TestRouter>
            );
            await act(async () => {
                await vi.advanceTimersByTimeAsync(100);
            });
            return { onEvent, activate, router, view };
        };
        it.each([
            ['/claim/example?tab=one#two', undefined],
            ['/custom/quiet?tab=one', ['/custom']],
        ] as const)(
            'skips suppressed destination %s without adding a history entry',
            async (route, prefixes) => {
                const { router, onEvent } = await start(
                    [
                        { anchor: 'one', title: 'Suppressed', route },
                        { anchor: 'one', title: 'Allowed' },
                    ],
                    [],
                    { suppressedRoutePrefixes: prefixes && [...prefixes] }
                );
                expect(router.location.pathname).toBe('/passport');
                expect(router.entries).toEqual([]);
                expect(screen.getByRole('heading', { name: 'Allowed' })).toBeTruthy();
                expect(onEvent).toHaveBeenCalledOnce();
            }
        );
        it('waits for the first resolved destination to settle before consuming an impression', async () => {
            const { onEvent, router } = await start([
                { anchor: 'one', title: 'First', route: '/launchpad' },
            ]);
            expect(router.location.pathname).toBe('/launchpad');
            await act(async () => {
                await vi.advanceTimersByTimeAsync(50);
            });
            const waitingLayer = document.querySelector('[data-iam-tour]');
            expect(waitingLayer).toBeTruthy();
            expect(screen.getByRole('status').textContent).toBe('Cargando…');
            expect(screen.queryByRole('heading', { name: 'First' })).toBeNull();
            expect(onEvent).not.toHaveBeenCalled();
            expect(getMessageLastSeen('tour', 'alice')).toBeFalsy();
            expect(getInAppMessageFatigueState('alice').blockingShownThisSession).toBe(0);
            await act(async () => {
                await vi.advanceTimersByTimeAsync(50);
            });
            expect(screen.getByRole('heading', { name: 'First' })).toBeTruthy();
            expect(screen.queryByRole('status')).toBeNull();
            expect(document.querySelector('[data-iam-tour]')).toBe(waitingLayer);
            expect(onEvent).toHaveBeenCalledOnce();
        });
        it('moves the final hit region and tooltip when layout shifts a same-sized anchor', async () => {
            let top = 80;
            vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (
                this: HTMLElement
            ) {
                if (this.dataset.iamAnchor) return new DOMRect(80, top, 80, 40);
                if (this.getAttribute('role') === 'dialog') return new DOMRect(0, 0, 100, 60);
                return new DOMRect(0, 0, 800, 600);
            });
            await start([{ anchor: 'one', title: 'First' }]);
            const hole = document.querySelector('[data-iam-tour] svg path');
            const dialog = screen.getByRole('dialog');
            expect(hole?.getAttribute('d')).toContain('M80 80h80v40');
            expect(dialog.style.top).toBe('136px');
            top = 160;
            await act(async () => {
                await vi.advanceTimersByTimeAsync(150);
            });
            expect(hole?.getAttribute('d')).toContain('M80 160h80v40');
            expect(dialog.style.top).toBe('216px');
        });
        it('silently aborts an unresolved tour without consuming frequency or fatigue', async () => {
            const { onEvent } = await start([{ anchor: 'missing', title: 'Missing' }]);
            expect(screen.queryByRole('dialog')).toBeNull();
            await act(async () => {
                await vi.advanceTimersByTimeAsync(20_000);
            });
            expect(screen.queryByText('Skip')).toBeNull();
            expect(getMessageLastSeen('tour', 'alice')).toBeFalsy();
            expect(getInAppMessageFatigueState('alice').blockingShownThisSession).toBe(0);
            expect(onEvent).not.toHaveBeenCalled();
        });
        it('releases the next eligible message after an all-missing tour aborts', async () => {
            await start(
                [{ anchor: 'missing', title: 'Missing' }],
                [inAppMessageValidator.parse({ id: 'next', title: 'Another message' })]
            );
            await act(async () => {
                await vi.advanceTimersByTimeAsync(20_000);
            });
            expect(screen.getByText('Another message')).toBeTruthy();
            expect(getMessageLastSeen('tour', 'alice')).toBeFalsy();
        });
        it.each(['Skip', 'Escape'])(
            'allows %s while waiting for the first target',
            async action => {
                const { onEvent } = await start([{ anchor: 'absent', title: 'Wait' }]);
                if (action === 'Skip') fireEvent.click(screen.getByText('Skip'));
                else fireEvent.keyDown(window, { key: 'Escape' });
                await act(async () => {
                    await vi.advanceTimersByTimeAsync(20_000);
                });
                expect(screen.queryByText('Skip')).toBeNull();
                expect(onEvent).not.toHaveBeenCalled();
            }
        );
        it.each([
            ['Done', 'action'],
            ['Skip', 'dismissed'],
            ['Escape', 'dismissed'],
        ])('reports the visible final control %s as %s', async (control, outcome) => {
            const { onEvent } = await start([{ anchor: 'one', title: 'Last' }]);
            if (control === 'Escape') fireEvent.keyDown(window, { key: 'Escape' });
            else fireEvent.click(screen.getByRole('button', { name: control }));
            expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual(['shown', outcome]);
            expect(onEvent).toHaveBeenLastCalledWith(expect.objectContaining({ stepIndex: 0 }));
            expect(screen.queryByRole('dialog')).toBeNull();
        });
        it('does not select a dismissed retained tour again when eligibility refreshes', async () => {
            const { onEvent, router } = await start([{ anchor: 'one', title: 'Last' }]);
            expect(shouldSuppressMessage('tour', 'once', Date.now(), 'alice')).toBe(true);
            fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
            expect(screen.queryByRole('dialog')).toBeNull();

            // A refreshed definition no longer has a frequency cap, but the tour is still closed.
            state.messages = [
                inAppMessageValidator.parse({ ...state.messages[0], frequency: 'always' }),
            ];
            await act(async () => {
                await router.push('/launchpad');
                await vi.advanceTimersByTimeAsync(250);
            });
            expect(screen.queryByRole('heading', { name: 'Last' })).toBeNull();
            expect(document.querySelector('[data-iam-tour]')).toBeNull();
            expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual(['shown', 'dismissed']);
        });
        it('expires silently after the last target is missing in a previously visible tour', async () => {
            const { onEvent } = await start([
                { anchor: 'one', title: 'First' },
                { anchor: 'missing', title: 'Missing' },
            ]);
            fireEvent.click(screen.getByRole('button', { name: 'Next' }));
            await act(async () => {
                await vi.advanceTimersByTimeAsync(3000);
            });
            expect(screen.queryByText('Skip')).toBeNull();
            expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual(['shown']);
        });
        it('cycles through the mobile Apps tab and completes on its keyboard selection', async () => {
            const { onEvent, router } = await start(
                [{ anchor: 'nav.apps', title: 'Find apps' }],
                [],
                {},
                <AppTabs>
                    <AppTabBar>
                        <AppTabButton data-iam-anchor="nav.apps" tab="apps" href="/launchpad">
                            Apps
                        </AppTabButton>
                    </AppTabBar>
                </AppTabs>
            );
            const control = screen.getByRole('tab', { name: 'Apps', hidden: true });
            const done = screen.getByRole('button', { name: 'Done' });
            const skip = screen.getByRole('button', { name: 'Skip' });
            expect(document.activeElement).toBe(done);
            fireEvent.keyDown(done, { key: 'Tab' });
            expect(document.activeElement).toBe(skip);
            fireEvent.keyDown(skip, { key: 'Tab' });
            expect(document.activeElement).toBe(control);
            fireEvent.keyDown(control, { key: 'Tab', composed: true });
            expect(document.activeElement).toBe(done);
            fireEvent.keyDown(done, { key: 'Tab', shiftKey: true });
            expect(document.activeElement).toBe(control);
            await act(async () => {
                fireEvent.keyUp(control, { key: ' ' });
            });
            expect(router.entries).toEqual(['PUSH /launchpad']);
            expect(router.location.pathname).toBe('/launchpad');
            expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual(['shown', 'action']);
            expect(screen.queryByRole('dialog')).toBeNull();
        });
        it('keeps the current tour when the learner advances again before a route settles', async () => {
            const { onEvent, router } = await start([
                { anchor: 'one', title: 'First' },
                { anchor: 'one', title: 'Apps', route: '/launchpad' },
                { anchor: 'one', title: 'Last', route: '/passport' },
            ]);
            fireEvent.click(screen.getByRole('button', { name: 'Next' }));
            await act(async () => vi.advanceTimersByTimeAsync(32));
            expect(screen.getByRole('heading', { name: 'Apps' })).toBeTruthy();
            expect(router.location.pathname).toBe('/launchpad');

            let finishNavigation = () => {};
            const arrival = new Promise<void>(resolve => {
                finishNavigation = resolve;
            });
            vi.spyOn(router.router, 'navigate').mockImplementationOnce(async () => {
                await arrival;
                await router.push('/passport');
            });

            const layer = document.querySelector('[data-iam-tour]');
            fireEvent.click(screen.getByRole('button', { name: 'Next' }));
            expect(document.querySelector('[data-iam-tour]')).toBe(layer);
            await act(async () => vi.advanceTimersByTimeAsync(150));
            expect(router.location.pathname).toBe('/launchpad');
            expect(screen.queryByRole('heading', { name: 'Last' })).toBeNull();
            expect(screen.getByRole('status').textContent).toBe('Cargando…');
            await act(async () => finishNavigation());
            expect(router.location.pathname).toBe('/passport');
            await act(async () => vi.advanceTimersByTimeAsync(120));
            expect(screen.getByRole('heading', { name: 'Last' })).toBeTruthy();
            expect(onEvent).toHaveBeenCalledOnce();
        });
        it('retains the active step on its own navigation, skips a missing anchor and permits the last click', async () => {
            const { activate, router, onEvent } = await start([
                { anchor: 'one', title: 'First' },
                { anchor: 'missing', title: 'Missing', route: '/launchpad' },
                { anchor: 'one', title: 'Last' },
            ]);
            expect(screen.getByRole('heading', { name: 'First' })).toBeTruthy();
            fireEvent.click(screen.getByText('Real control'));
            expect(activate).not.toHaveBeenCalled();
            fireEvent.click(screen.getByText('Next'));
            expect(router.location.pathname).toBe('/launchpad');
            await act(async () => {
                await vi.advanceTimersByTimeAsync(3200);
            });
            expect(screen.getByRole('status').textContent).toBe('Cargando…');
            expect(screen.queryByText('Last')).toBeNull();
            expect(activate).not.toHaveBeenCalled();
            await act(async () => {
                await vi.advanceTimersByTimeAsync(17_000);
            });
            expect(screen.getByText('3 of 3')).toBeTruthy();
            expect(screen.getByText('Last')).toBeTruthy();
            fireEvent.click(screen.getByText('Real control'));
            expect(activate).toHaveBeenCalledOnce();
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual(['shown', 'action']);
            expect(onEvent).toHaveBeenLastCalledWith(
                expect.objectContaining({ actionSource: 'step', stepIndex: 2 })
            );
            expect(getInAppMessageFatigueState('alice').blockingShownThisSession).toBe(1);
        });
    });

    it('gates private tests by account and route without engagement or fatigue state', async () => {
        state.messages = [];
        const testDelivery = {
            accountDid: 'alice',
            message: inAppMessageValidator.parse({
                id: 'private-test',
                title: 'Private test',
                targeting: { role: ['never'] },
            }),
            onShown: vi.fn(),
            onClose: vi.fn(),
        };
        const onEvent = vi.fn();
        const view = render(<InAppMessageHost testDelivery={testDelivery} onEvent={onEvent} />);
        expect(screen.queryByText('Private test')).toBeNull();
        expect(testDelivery.onShown).not.toHaveBeenCalled();
        state.gate = true;
        state.accountDid = 'bob';
        view.rerender(<InAppMessageHost testDelivery={testDelivery} onEvent={onEvent} />);
        expect(screen.queryByText('Private test')).toBeNull();
        state.accountDid = 'alice';
        view.rerender(<InAppMessageHost testDelivery={testDelivery} onEvent={onEvent} />);
        const button = await screen.findByText('Private test');
        expect(testDelivery.onShown).toHaveBeenCalledOnce();
        expect(getMessageLastSeen('private-test', 'alice')).toBeFalsy();
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({ source: 'test', type: 'shown' })
        );
        fireEvent.click(button);
        expect(testDelivery.onClose).toHaveBeenCalledOnce();
        expect(screen.queryByText('Private test')).toBeNull();
    });
    it('lets supported tests and regular messages display while an unsupported native test stays pending', async () => {
        state.native = true;
        state.gate = true;
        const unsupported = {
            accountDid: 'alice',
            message: inAppMessageValidator.parse({
                id: 'web-test',
                title: 'Web only',
                presentation: 'iframe',
                iframe: { url: 'https://campaign.example/test' },
            }),
            onShown: vi.fn(),
            onClose: vi.fn(),
        };
        const supported = {
            ...unsupported,
            message: inAppMessageValidator.parse({ id: 'native-test', title: 'Native test' }),
            onShown: vi.fn(),
            onClose: vi.fn(),
        };
        const view = render(<InAppMessageHost testDelivery={supported} />);
        fireEvent.click(await screen.findByText('Native test'));
        expect(supported.onShown).toHaveBeenCalledOnce();
        expect(supported.onClose).toHaveBeenCalledOnce();
        view.rerender(<InAppMessageHost testDelivery={unsupported} />);
        expect(await screen.findByText('Claim complete')).toBeTruthy();
        expect(unsupported.onShown).not.toHaveBeenCalled();
        expect(unsupported.onClose).not.toHaveBeenCalled();
    });
    it('waits for the gate, bypasses targeting/trigger/seen/cap and localizes a requested message', async () => {
        const onEvent = vi.fn();
        const requested = inAppMessageValidator.parse({
            id: 'direct',
            title: 'Direct',
            targeting: { role: ['never'] },
            trigger: { event: 'credential.claimed' },
            locales: { es: { title: 'Directo' } },
        });
        state.messages.push(requested);
        requestInAppMessage('direct');
        const view = render(
            <I18nProvider locale="es" resolve={() => undefined}>
                <InAppMessageHost onEvent={onEvent} />
            </I18nProvider>
        );
        expect(screen.queryByText('Directo')).toBeNull();
        expect(onEvent).not.toHaveBeenCalled();
        state.gate = true;
        view.rerender(
            <I18nProvider locale="es" resolve={() => undefined}>
                <InAppMessageHost onEvent={onEvent} />
            </I18nProvider>
        );
        fireEvent.click(await screen.findByText('Directo'));
        expect(onEvent.mock.calls.map(([event]) => [event.type, event.source])).toEqual([
            ['shown', 'deepLink'],
            ['dismissed', 'deepLink'],
        ]);
        expect(getMessageLastSeen('direct', 'alice')).toBeTruthy();
        expect(getInAppMessageRequest()).toBeNull();
        act(() => requestInAppMessage('direct'));
        await screen.findByText('Directo');
        await waitFor(() =>
            expect(onEvent.mock.calls.filter(([event]) => event.type === 'shown')).toHaveLength(2)
        );
    });

    it('expires an unknown request without clearing a newer known request', async () => {
        vi.useFakeTimers();
        requestInAppMessage('missing');
        const view = render(<InAppMessageHost />);
        await act(async () => vi.advanceTimersByTimeAsync(4999));
        expect(getInAppMessageRequest()?.messageId).toBe('missing');
        act(() => requestInAppMessage('test'));
        await act(async () => vi.advanceTimersByTimeAsync(10000));
        expect(getInAppMessageRequest()?.messageId).toBe('test');
        act(() => requestInAppMessage('missing-again'));
        await act(async () => vi.advanceTimersByTimeAsync(5000));
        expect(getInAppMessageRequest()).toBeNull();
        view.unmount();
    });

    it('keeps a known request pending while delayed flags finish loading', async () => {
        vi.useFakeTimers();
        state.flagDeliveryReady = false;
        state.messages = [];
        requestInAppMessage('delayed');
        const view = render(<InAppMessageHost />);

        await act(async () => vi.advanceTimersByTimeAsync(10_000));
        expect(getInAppMessageRequest()?.messageId).toBe('delayed');

        state.messages = [inAppMessageValidator.parse({ id: 'delayed', title: 'Delayed' })];
        state.flagDeliveryReady = true;
        await act(async () => {
            state.flagDeliveryResolvers.splice(0).forEach(resolve => resolve());
            state.gate = true;
            view.rerender(<InAppMessageHost />);
            await Promise.resolve();
        });

        expect(screen.getByText('Delayed')).toBeTruthy();
    });

    it('drops pending direct requests on account change without dismissal events', async () => {
        requestInAppMessage('test');
        const onEvent = vi.fn();
        const view = render(<InAppMessageHost onEvent={onEvent} />);
        state.accountDid = 'bob';
        view.rerender(<InAppMessageHost onEvent={onEvent} />);
        expect(getInAppMessageRequest()).toBeNull();
        expect(onEvent).not.toHaveBeenCalled();
    });

    it('keeps the visible story screen through a non-closing link and withdraws it on a suppressed route', async () => {
        vi.mocked(presentationGate.useInAppMessagePresentationGate).mockRestore();
        const router = createTestHistory({ initialEntries: ['/passport'] });
        state.messages = [
            inAppMessageValidator.parse({
                id: 'story',
                title: 'Guide',
                presentation: 'story',
                steps: [{ title: 'Introduction' }, { title: 'Apps' }],
                actions: [
                    {
                        label: 'Visit apps',
                        action: { type: 'internalLink', path: '/launchpad' },
                        closeOnComplete: false,
                    },
                ],
            }),
        ];
        const Stack = () => {
            const { modals } = useModalsContext();
            return (
                <>
                    {modals
                        .filter(modal => modal.open)
                        .map(modal => (
                            <section key={modal.id}>{modal.component}</section>
                        ))}
                </>
            );
        };
        const onEvent = vi.fn();
        render(
            <TestRouter history={router}>
                <ModalsProvider>
                    <InAppMessageHost settleDelayMs={50} onEvent={onEvent} />
                    <Stack />
                </ModalsProvider>
            </TestRouter>
        );
        fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
        const final = await screen.findByRole('heading', { name: 'Apps' });
        fireEvent.click(screen.getByRole('button', { name: 'Visit apps' }));
        await waitFor(() => expect(router.location.pathname).toBe('/launchpad'));
        expect(screen.getByRole('heading', { name: 'Apps' })).toBe(final);
        expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual(['shown', 'action']);
        await act(() => router.push('/login'));
        expect(screen.queryByRole('heading', { name: 'Apps' })).toBeNull();
    });

    it('continues to the next campaign after another feature closes the modal stack', async () => {
        state.gate = true;
        state.messages = ['First campaign', 'Second campaign'].map((title, index) =>
            inAppMessageValidator.parse({
                id: `stack-${index}`,
                title,
                priority: 2 - index,
                presentation: 'story',
                bypassFatigue: true,
                steps: [{ title }],
                actions: [{ label: 'Done', action: { type: 'dismiss' } }],
            })
        );
        const Stack = () => {
            const { modals } = useModalsContext();
            const { closeAllModals } = useModal();
            return (
                <>
                    <button onClick={closeAllModals}>Close stack</button>
                    {modals
                        .filter(modal => modal.open)
                        .map(modal => (
                            <section key={modal.id}>{modal.component}</section>
                        ))}
                </>
            );
        };
        const onEvent = vi.fn();
        render(
            <MemoryRouter>
                <ModalsProvider>
                    <InAppMessageHost onEvent={onEvent} />
                    <Stack />
                </ModalsProvider>
            </MemoryRouter>
        );
        await screen.findByRole('heading', { name: 'First campaign' });
        fireEvent.click(screen.getByText('Close stack'));
        await screen.findByRole('heading', { name: 'Second campaign' });
        expect(onEvent.mock.calls.map(([event]) => [event.type, event.messageId])).toEqual([
            ['shown', 'stack-0'],
            ['shown', 'stack-1'],
        ]);
    });

    it('removes a required iframe and its owned surface when the user closes a load error', async () => {
        state.gate = true;
        state.messages = [
            inAppMessageValidator.parse({
                id: 'failed-required',
                title: 'Required guide',
                presentation: 'iframe',
                dismissible: false,
                iframe: { url: 'https://campaign.example/guide' },
            }),
        ];
        const OpenModals = () => {
            const { modals } = useModalsContext();
            return (
                <>
                    {modals
                        .filter(modal => modal.open)
                        .map(modal => (
                            <section key={modal.id} data-testid="owned-surface">
                                {modal.component}
                            </section>
                        ))}
                </>
            );
        };
        const onEvent = vi.fn();
        render(
            <MemoryRouter>
                <ModalsProvider>
                    <InAppMessageHost onEvent={onEvent} />
                    <OpenModals />
                </ModalsProvider>
            </MemoryRouter>
        );
        const frame = await screen.findByTitle('Required guide');
        expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
        fireEvent.error(frame);
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        await waitFor(() => expect(screen.queryByTestId('owned-surface')).toBeNull());
        expect(screen.queryByTitle('Required guide')).toBeNull();
        expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual(['shown', 'dismissed']);
    });

    it.each([false, true])(
        'only emits toast dismissal for a user tap (tapped: %s)',
        async tapped => {
            vi.useFakeTimers();
            state.gate = true;
            state.messages = [
                inAppMessageValidator.parse({
                    id: 'toast-event',
                    title: 'Saved',
                    presentation: 'toast',
                }),
            ];
            const onEvent = vi.fn();
            await act(async () => {
                render(
                    <MemoryRouter>
                        <InAppMessageHost onEvent={onEvent} />
                    </MemoryRouter>
                );
            });
            const toast = screen.getByRole('button', { name: 'Saved' });
            if (tapped) fireEvent.click(toast);
            await act(async () => vi.advanceTimersByTimeAsync(5000));
            expect(screen.queryByRole('button', { name: 'Saved' })).toBeNull();
            expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual(
                tapped ? ['shown', 'dismissed'] : ['shown']
            );
        }
    );

    it('records seen and fatigue before shown, localizes live, and emits no dismissal for navigation', async () => {
        state.gate = true;
        state.messages = [
            inAppMessageValidator.parse({
                id: 'localized',
                title: 'Hello',
                locales: { es: { title: 'Hola' } },
            }),
        ];
        const impressions: Array<{ seen: boolean; count: number }> = [];
        const onEvent = vi.fn((event: InAppMessagePresentationEvent) => {
            if (event.type === 'shown') {
                impressions.push({
                    seen: shouldSuppressMessage('localized', 'once', Date.now(), 'alice'),
                    count: getInAppMessageFatigueState('alice').blockingShownThisSession,
                });
            }
        });
        const view = render(
            <I18nProvider locale="en" resolve={() => undefined}>
                <InAppMessageHost onEvent={onEvent} />
            </I18nProvider>
        );
        await screen.findByText('Hello');
        await waitFor(() => expect(impressions).toEqual([{ seen: true, count: 1 }]));
        view.rerender(
            <I18nProvider locale="es" resolve={() => undefined}>
                <InAppMessageHost onEvent={onEvent} />
            </I18nProvider>
        );
        expect(screen.getByText('Hola')).toBeTruthy();
        expect(onEvent.mock.calls.filter(([event]) => event.type === 'shown')).toHaveLength(1);
        fireEvent.click(screen.getByText('Navigate'));
        expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual(['shown', 'action']);
        expect(onEvent).toHaveBeenLastCalledWith({
            type: 'action',
            messageId: 'localized',
            presentation: 'modal',
            source: 'flag',
            actionIndex: 0,
            actionType: 'internalLink',
        });
    });

    it('reports override dismissal without writing impression state', async () => {
        const onEvent = vi.fn();
        act(() =>
            setInAppMessageOverride(
                inAppMessageValidator.parse({ id: 'preview-event', title: 'Preview event' })
            )
        );
        render(<InAppMessageHost onEvent={onEvent} />);
        fireEvent.click(await screen.findByText('Preview event'));
        expect(onEvent.mock.calls.map(([event]) => [event.type, event.source])).toEqual([
            ['shown', 'override'],
            ['dismissed', 'override'],
        ]);
        expect(getInAppMessageFatigueState('alice').blockingShownThisSession).toBe(0);
    });

    it('waits for the gate, records one impression, and retains the visible message despite its own cap', async () => {
        const { rerender } = render(<InAppMessageHost />);
        expect(screen.queryByText('Claim complete')).toBeNull();
        expect(getInAppMessageFatigueState('alice').blockingShownThisSession).toBe(0);
        state.gate = true;
        rerender(<InAppMessageHost />);
        await waitFor(() =>
            expect(getInAppMessageFatigueState('alice').blockingShownThisSession).toBe(1)
        );
        rerender(<InAppMessageHost />);
        expect(screen.getByText('Claim complete')).toBeTruthy();
        expect(getInAppMessageFatigueState('alice').blockingShownThisSession).toBe(1);
        expect(
            getRecentInAppMessageEvents('alice').filter(event => event.event === 'app.opened')
        ).toHaveLength(1);
        fireEvent.click(screen.getByText('Claim complete'));
        expect(screen.queryByText('Claim complete')).toBeNull();
    });

    it('evaluates the opening event before selecting or recording the first impression per account', async () => {
        state.messages = [
            inAppMessageValidator.parse({ id: 'fallback', title: 'Fallback', priority: 0 }),
            inAppMessageValidator.parse({
                id: 'opening',
                title: 'Welcome',
                priority: 100,
                trigger: { event: 'app.opened' },
            }),
        ];
        const { rerender } = render(<InAppMessageHost />);
        expect(getRecentInAppMessageEvents('alice')).toHaveLength(0);
        state.gate = true;
        rerender(<InAppMessageHost />);
        await waitFor(() => expect(screen.getByText('Welcome')).toBeTruthy());
        expect(screen.queryByText('Fallback')).toBeNull();
        expect(shouldSuppressMessage('fallback', 'once', Date.now(), 'alice')).toBe(false);
        expect(shouldSuppressMessage('opening', 'once', Date.now(), 'alice')).toBe(true);
        expect(getInAppMessageFatigueState('alice').blockingShownThisSession).toBe(1);

        state.accountDid = 'bob';
        rerender(<InAppMessageHost />);
        await waitFor(() => expect(screen.getByText('Welcome')).toBeTruthy());
        expect(shouldSuppressMessage('fallback', 'once', Date.now(), 'bob')).toBe(false);
        expect(shouldSuppressMessage('opening', 'once', Date.now(), 'bob')).toBe(true);
        expect(getInAppMessageFatigueState('bob').blockingShownThisSession).toBe(1);
    });

    it.each(['bob', null])(
        'waits for account events after a gated transition through %s',
        async otherAccount => {
            state.gate = true;
            state.messages = [
                inAppMessageValidator.parse({ id: 'fallback', title: 'Fallback' }),
                inAppMessageValidator.parse({
                    id: 'opening',
                    title: 'Welcome',
                    priority: 100,
                    frequency: 'always',
                    bypassFatigue: true,
                    trigger: { event: 'app.opened' },
                }),
            ];
            const { rerender } = render(<InAppMessageHost />);
            await waitFor(() => expect(screen.getByText('Welcome')).toBeTruthy());
            state.gate = false;
            state.accountDid = otherAccount;
            rerender(<InAppMessageHost />);
            if (otherAccount === null) act(() => resetInAppMessageEventSession());
            state.gate = true;
            state.accountDid = 'alice';
            rerender(<InAppMessageHost />);
            await waitFor(() => expect(screen.getByText('Welcome')).toBeTruthy());
            expect(shouldSuppressMessage('fallback', 'once', Date.now(), 'alice')).toBe(false);
            expect(getInAppMessageFatigueState('alice').blockingShownThisSession).toBe(0);
        }
    );

    it.each(['disabled', 'removed'])(
        'withdraws a retained required modal when its live campaign is %s',
        async change => {
            state.gate = true;
            const required = inAppMessageValidator.parse({
                id: 'required',
                title: 'Required action',
                dismissible: false,
                actions: [{ label: 'Continue', action: { type: 'dismiss' } }],
            });
            state.messages = [required];
            const { rerender } = render(<InAppMessageHost />);
            await waitFor(() => expect(screen.getByText('Required action')).toBeTruthy());
            expect(shouldSuppressMessage('required', 'once', Date.now(), 'alice')).toBe(true);
            rerender(<InAppMessageHost />);
            await waitFor(() => expect(screen.getByText('Required action')).toBeTruthy());

            state.messages = change === 'disabled' ? [{ ...required, enabled: false }] : [];
            rerender(<InAppMessageHost />);
            expect(screen.queryByText('Required action')).toBeNull();
            state.messages = [required];
            rerender(<InAppMessageHost />);
            expect(screen.queryByText('Required action')).toBeNull();
        }
    );

    it.each(['test', 'preview'])(
        'preserves a retained campaign impression across repeated previews with id %s',
        async previewId => {
            const firstShown = Date.parse('2026-10-20T12:00:00Z');
            const now = vi.spyOn(Date, 'now').mockReturnValue(firstShown);
            vi.mocked(iamDebug).mockClear();
            state.gate = true;
            const onEvent = vi.fn();
            render(<InAppMessageHost onEvent={onEvent} />);
            await waitFor(() => expect(screen.getByText('Claim complete')).toBeTruthy());
            const fatigue = getInAppMessageFatigueState('alice');
            expect(fatigue).toEqual({
                blockingShownThisSession: 1,
                lastBlockingShown: new Date(firstShown).toISOString(),
            });
            const preview = inAppMessageValidator.parse({ id: previewId, title: 'Preview' });

            for (const offset of [1000, 2000]) {
                now.mockReturnValue(firstShown + offset);
                act(() => setInAppMessageOverride(preview));
                expect(screen.getByText('Preview')).toBeTruthy();
                expect(screen.queryByText('Claim complete')).toBeNull();
                expect(getInAppMessageFatigueState('alice')).toEqual(fatigue);
                fireEvent.click(screen.getByText('Preview'));
                expect(screen.getByText('Claim complete')).toBeTruthy();
                expect(getInAppMessageFatigueState('alice')).toEqual(fatigue);
                expect(getMessageLastSeen('test', 'alice')).toBe(
                    new Date(firstShown).toISOString()
                );
            }

            const impressions = vi
                .mocked(iamDebug)
                .mock.calls.filter(([event]) => event === 'shown');
            expect(impressions).toEqual([
                ['shown', expect.objectContaining({ override: false })],
                ['shown', expect.objectContaining({ override: true })],
                ['shown', expect.objectContaining({ override: true })],
            ]);
            expect(
                onEvent.mock.calls
                    .filter(([event]) => event.type === 'shown')
                    .map(([event]) => event.source)
            ).toEqual(['flag', 'override', 'override']);
            fireEvent.click(screen.getByText('Claim complete'));
            expect(screen.queryByText('Claim complete')).toBeNull();
        }
    );

    it('does not consume seen state or fatigue for a preview', () => {
        setInAppMessageOverride(state.messages[0]!);
        render(<InAppMessageHost />);
        expect(screen.getByText('Claim complete')).toBeTruthy();
        expect(getInAppMessageFatigueState('alice').blockingShownThisSession).toBe(0);
        expect(shouldSuppressMessage('test', 'once', Date.now(), 'alice')).toBe(false);
    });

    it.each(['flag', 'override'] as const)(
        'blocks native iframe %s messages before opening a modal or recording impressions',
        async source => {
            state.native = true;
            state.gate = true;
            const message = inAppMessageValidator.parse({
                id: 'native-iframe',
                title: 'Native bridge probe',
                presentation: 'iframe',
                dismissible: false,
                iframe: { url: 'https://campaign.example/native-bridge-probe.html' },
            });
            state.messages = source === 'flag' ? [message] : [];
            if (source === 'override') setInAppMessageOverride(message);
            const onEvent = vi.fn();
            let view: ReturnType<typeof render>;
            await act(async () => {
                // No ModalsProvider: attempting to mount a rich surface would throw.
                view = render(<InAppMessageHost onEvent={onEvent} />);
            });
            expect(view!.container.childElementCount).toBe(0);
            expect(onEvent).not.toHaveBeenCalled();
            expect(shouldSuppressMessage(message.id, 'once', Date.now(), 'alice')).toBe(false);
            expect(getInAppMessageFatigueState('alice').blockingShownThisSession).toBe(0);
        }
    );
});

describe('campaign presentation in the shared host', () => {
    const source = (): CampaignMessageSource => ({
        accountDid: 'alice',
        ready: true,
        enroll: vi.fn().mockResolvedValue(true),
        record: vi.fn(),
        campaigns: [
            {
                campaign: {
                    id: 'server-campaign',
                    selfEnroll: true,
                    message: inAppMessageValidator.parse({
                        id: 'server-campaign',
                        title: 'Server campaign',
                        frequency: 'once',
                    }),
                },
                state: { shownCount: 0 },
            },
        ],
    });
    beforeEach(() => {
        localStorage.clear();
        resetInAppMessageDismissals();
        clearInAppMessageRequest();
        setInAppMessageOverride(null);
        state.accountDid = 'alice';
        state.gate = false;
        state.native = false;
        state.messages = [];
        state.flagDeliveryReady = true;
    });
    afterEach(cleanup);
    it('keeps a private snapshot out of real engagement even when its ID matches a live campaign', async () => {
        state.gate = true;
        const campaigns = source();
        const testDelivery = {
            accountDid: 'alice',
            message: inAppMessageValidator.parse({
                id: 'server-campaign',
                title: 'Private snapshot',
            }),
            onShown: vi.fn(),
            onClose: vi.fn(),
        };
        const onEvent = vi.fn();
        render(
            <InAppMessageHost
                campaignSource={campaigns}
                testDelivery={testDelivery}
                onEvent={onEvent}
            />
        );
        fireEvent.click(await screen.findByText('Private snapshot'));
        expect(testDelivery.onShown).toHaveBeenCalledOnce();
        expect(testDelivery.onClose).toHaveBeenCalledOnce();
        expect(campaigns.record).not.toHaveBeenCalled();
        expect(
            onEvent.mock.calls.every(([event]) => event.source === 'test' && !event.campaignId)
        ).toBe(true);
        expect(getMessageLastSeen('server-campaign', 'alice')).toBeFalsy();
    });
    it('reports one server impression across diagnostics and campaign source refreshes', async () => {
        let campaigns = source();
        const record = vi.fn();
        campaigns.record = record;
        state.gate = true;
        const view = render(<InAppMessageHost campaignSource={campaigns} />);
        await waitFor(() => expect(screen.getByText('Server campaign')).toBeTruthy());

        for (let refresh = 0; refresh < 3; refresh++) {
            campaigns = {
                ...campaigns,
                campaigns: structuredClone(campaigns.campaigns),
                record: (...args) => record(...args),
            };
            view.rerender(<InAppMessageHost campaignSource={campaigns} />);
        }

        expect(record.mock.calls.filter(([event]) => event.type === 'shown')).toHaveLength(1);
        fireEvent.click(screen.getByText('Server campaign'));
        expect(record.mock.calls.map(([event]) => event.type)).toEqual(['shown', 'dismissed']);
    });

    it('keeps deep-link targeting/frequency bypass behind the gate and reports campaign identity once', async () => {
        const campaigns = source();
        campaigns.campaigns[0].campaign.message.targeting = { platform: ['ios'] };
        campaigns.campaigns[0].state.firstShownAt = new Date().toISOString();
        const onEvent = vi.fn();
        requestInAppMessage('server-campaign');
        const view = render(<InAppMessageHost campaignSource={campaigns} onEvent={onEvent} />);
        expect(screen.queryByText('Server campaign')).toBeNull();
        expect(campaigns.record).not.toHaveBeenCalled();
        state.gate = true;
        view.rerender(<InAppMessageHost campaignSource={campaigns} onEvent={onEvent} />);
        await waitFor(() => expect(screen.getByText('Server campaign')).toBeTruthy());
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                type: 'shown',
                source: 'deepLink',
                campaignId: 'server-campaign',
            })
        );
        expect(campaigns.record).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'shown', campaignId: 'server-campaign' }),
            false
        );
        fireEvent.click(screen.getByText('Server campaign'));
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'dismissed', campaignId: 'server-campaign' })
        );
        expect(onEvent.mock.calls.filter(([event]) => event.type === 'shown')).toHaveLength(1);
        expect(campaigns.enroll).not.toHaveBeenCalled();
    });
    it('uses campaign source for ordinary presentation, retains it after shown, and removes paused campaigns', async () => {
        const campaigns = source();
        state.gate = true;
        const onEvent = vi.fn();
        const view = render(<InAppMessageHost campaignSource={campaigns} onEvent={onEvent} />);
        await waitFor(() => expect(screen.getByText('Server campaign')).toBeTruthy());
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                type: 'shown',
                source: 'campaign',
                campaignId: 'server-campaign',
            })
        );
        expect(campaigns.enroll).toHaveBeenCalledWith('server-campaign');
        campaigns.campaigns = [
            {
                ...campaigns.campaigns[0],
                state: { shownCount: 1, firstShownAt: new Date().toISOString() },
            },
        ];
        view.rerender(<InAppMessageHost campaignSource={campaigns} onEvent={onEvent} />);
        expect(screen.getByText('Server campaign')).toBeTruthy();
        campaigns.campaigns = [];
        view.rerender(<InAppMessageHost campaignSource={campaigns} onEvent={onEvent} />);
        await waitFor(() => expect(screen.queryByText('Server campaign')).toBeNull());
    });
    it('waits for campaign fetch before expiring an unknown deep link', async () => {
        const campaigns = source();
        campaigns.ready = false;
        campaigns.campaigns = [];
        state.gate = true;
        requestInAppMessage('server-campaign');
        const view = render(<InAppMessageHost campaignSource={campaigns} />);
        await act(async () => {});
        expect(getInAppMessageRequest()?.messageId).toBe('server-campaign');
        campaigns.campaigns = source().campaigns;
        campaigns.ready = true;
        view.rerender(<InAppMessageHost campaignSource={campaigns} />);
        await waitFor(() => expect(screen.getByText('Server campaign')).toBeTruthy());
    });
});
