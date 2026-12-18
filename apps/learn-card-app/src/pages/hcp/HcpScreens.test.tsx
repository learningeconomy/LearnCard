import React from 'react';
import { act, cleanup as cleanupScreen, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HcpEntry, HcpGrant } from 'learn-card-base/hcp/useHcp';

import ActivitySection from './ActivitySection';
import AppsSection from './AppsSection';
import ConnectAppPage from './ConnectAppPage';
import HcpConnectPage from './HcpConnectPage';
import HcpPage from './HcpPage';
import MyInfoSection from './MyInfoSection';
import { DEFAULT_PURPOSE_CODE } from './consentLink';

const state = vi.hoisted(() => ({
    mutate: vi.fn(),
    grants: [] as unknown[],
    entries: [] as unknown[],
    events: [] as unknown[],
    truncated: false,
    changeFailed: false,
    loadFailed: false,
    refetch: vi.fn(),
    auth: { tag: 'ready', profile: { tag: 'present' } } as unknown,
    presentProfileSetup: vi.fn(),
    contract: undefined as unknown,
    contractPending: false,
    consented: [] as unknown[],
    consentedLoading: false,
    refetchConsented: vi.fn(async () => undefined),
    walletDid: '',
    newModal: vi.fn(),
    credentialMutate: vi.fn(),
    suggestions: [] as unknown[],
    addedFrom: new Map<string, unknown>(),
    suspended: new Set<string>(),
    approve: vi.fn(),
    deny: vi.fn(),
    prepare: vi.fn(),
    prepared: undefined as { contractUri: string; clientDid: string } | undefined,
    prepareFailed: false,
    toast: vi.fn(),
}));

vi.mock('learn-card-base', async () => {
    const real = await vi.importActual<typeof import('learn-card-base/auth-status/authStatus')>(
        'learn-card-base/auth-status/authStatus'
    );
    return {
        shouldPromptProfileOnboarding: real.shouldPromptProfileOnboarding,
        useAuthStatus: () => state.auth,
        useGetProfile: () => ({ refetch: vi.fn() }),
        useContract: () => ({ isPending: state.contractPending, data: state.contract }),
        useConsentedContracts: () => ({
            isLoading: state.consentedLoading,
            data: state.consented,
            refetch: state.refetchConsented,
        }),
        walletStore: { use: { wallet: () => ({ id: { did: () => state.walletDid } }) } },
        useModal: () => ({ newModal: state.newModal }),
        useToast: () => ({ presentToast: state.toast }),
        ModalTypes: { FullScreen: 'fullscreen' },
        ToastTypeEnum: { Error: 'error' },
    };
});

vi.mock('../../components/network-prompts/hooks/useJoinLCNetworkModal', () => ({
    default: () => ({ handlePresentJoinNetworkModal: state.presentProfileSetup }),
}));

vi.mock('../consentFlow/FullScreenConsentFlow', () => ({
    default: () => null,
}));

vi.mock('learn-card-base/hcp/useHcp', () => ({
    useHcpChange: () => ({ mutate: state.mutate, isPending: false, isError: state.changeFailed }),
    useHcpOAuthContract: () => ({
        mutate: state.prepare,
        data: state.prepared,
        isError: state.prepareFailed,
    }),
    useHcpOAuthApproveFromTerms: () => ({
        mutate: state.approve,
        isPending: false,
        isSuccess: false,
    }),
    useHcpOAuthDeny: () => ({
        mutate: state.deny,
        isPending: false,
        isSuccess: false,
        isError: false,
    }),
    useHcpGrants: () => ({
        isPending: false,
        isError: state.loadFailed,
        data: state.grants,
        refetch: state.refetch,
    }),
    useHcpActivity: () => ({
        isPending: false,
        isError: state.loadFailed,
        data: { pages: [{ events: state.events, nextCursor: null }] },
        hasNextPage: false,
        refetch: state.refetch,
    }),
    useHcpEntries: () => ({
        isPending: false,
        isError: state.loadFailed,
        data: {
            subject: { id: 'did:key:z6MkMe' },
            entries: state.entries,
            truncated: state.truncated,
        },
        refetch: state.refetch,
    }),
}));

vi.mock('learn-card-base/hcp/useHcpCredentials', () => ({
    useHcpCredentialSuggestions: () => ({
        data: { suggestions: state.suggestions, addedFrom: state.addedFrom },
    }),
    useHcpCredentialStatus: () => ({ data: { suspended: state.suspended } }),
    useHcpCredentialChange: () => ({
        mutate: state.credentialMutate,
        isPending: false,
        isError: false,
    }),
}));

const CLIENT = 'did:key:z6MkDemoTutor';
const consentUrl = `/hcp/connect?${new URLSearchParams({
    client: CLIENT,
    name: 'Demo Tutor',
    categories: 'goals_and_constraints,education_learner_profile',
    purpose: 'Help you study',
})}`;

const renderAt = (url: string) => {
    let current = '';
    const LocationProbe = () => {
        const location = useLocation();
        current = location.pathname + location.search;
        return null;
    };
    render(
        <MemoryRouter initialEntries={[url]}>
            <Routes>
                <Route path="/hcp/connect" element={<HcpConnectPage />} />
                <Route path="/connect-app" element={<ConnectAppPage />} />
                <Route path="*" element={null} />
            </Routes>
            <LocationProbe />
        </MemoryRouter>
    );
    return { location: () => current };
};

beforeEach(() => {
    state.mutate.mockReset();
    state.credentialMutate.mockReset();
    state.suggestions = [];
    state.addedFrom = new Map();
    state.suspended = new Set();
    state.grants = [];
    state.entries = [];
    state.events = [];
    state.truncated = false;
    state.changeFailed = false;
    state.loadFailed = false;
    state.refetch.mockReset();
    state.auth = { tag: 'ready', profile: { tag: 'present' } };
    state.presentProfileSetup.mockReset();
    state.contract = undefined;
    state.contractPending = false;
    state.consented = [];
    state.consentedLoading = false;
    state.refetchConsented.mockClear();
    state.walletDid = '';
    state.newModal.mockReset();
    state.approve.mockReset();
    state.deny.mockReset();
    state.prepare.mockReset();
    state.prepared = undefined;
    state.prepareFailed = false;
    state.toast.mockReset();
});

describe('HCP consent screen', () => {
    it('shows a plain summary of a valid request', () => {
        renderAt(consentUrl);
        expect(screen.getByText('Demo Tutor would like to see some of your info')).toBeTruthy();
        expect(screen.getByText('Goals')).toBeTruthy();
        expect(screen.getByText('Learning')).toBeTruthy();
        expect(screen.getByText('Help you study')).toBeTruthy();
        expect(screen.getByText('1 hour')).toBeTruthy();
        expect(screen.queryByText(/did:|grant|scope/i)).toBeNull();
    });

    it('Allow creates a read-only grant for exactly what was asked', () => {
        renderAt(consentUrl);
        expect(screen.getByText("It can only look. It can't change anything.")).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
        expect(state.mutate).toHaveBeenCalledTimes(1);
        const [change] = state.mutate.mock.calls[0];
        expect(change).toMatchObject({
            kind: 'allow',
            input: {
                client: { id: CLIENT, name: 'Demo Tutor' },
                access: [
                    {
                        actions: ['read'],
                        categories: ['goals_and_constraints', 'education_learner_profile'],
                        purposes: [{ code: DEFAULT_PURPOSE_CODE, description: 'Help you study' }],
                    },
                ],
                grantType: 'temporary',
            },
        });
        expect(change.input).not.toHaveProperty('canWrite');
    });

    it('suggest=1 Allow grants write with canWrite false (LC-2423)', () => {
        renderAt(`${consentUrl}&suggest=1`);
        expect(
            screen.getByText(
                'It can look, and suggest additions. Nothing is saved until you accept.'
            )
        ).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
        const [change] = state.mutate.mock.calls[0];
        expect(change).toMatchObject({
            kind: 'allow',
            input: {
                client: { id: CLIENT, name: 'Demo Tutor' },
                access: [
                    {
                        actions: ['read', 'write'],
                        categories: ['goals_and_constraints', 'education_learner_profile'],
                        purposes: [{ code: DEFAULT_PURPOSE_CODE, description: 'Help you study' }],
                    },
                ],
                canWrite: false,
                grantType: 'temporary',
            },
        });
    });

    it("Don't allow changes nothing", () => {
        const view = renderAt(consentUrl);
        fireEvent.click(screen.getByRole('button', { name: "Don't Allow" }));
        expect(state.mutate).not.toHaveBeenCalled();
        expect(view.location()).toBe('/hcp');
    });

    it('explains a bad link without offering Allow', () => {
        renderAt('/hcp/connect?client=nope&name=X&categories=goals_and_constraints&purpose=Y');
        expect(screen.getByRole('alert').textContent).toContain("This link doesn't work");
        expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
    });
});

describe('HCP contract consent (LC-2421)', () => {
    const CONTRACT = 'lc:network:localhost%3A4324/trpc:contract:tutor';
    const details = {
        uri: CONTRACT,
        name: 'Demo Tutor',
        owner: { did: 'did:example:owner' },
        contract: {
            hcp: {
                agents: [CLIENT],
                categories: ['goals_and_constraints', 'education_learner_profile'],
                actions: ['read'],
                purposes: [{ code: 'https://purpose.example/tutoring', description: 'Tutoring' }],
                duration: 'ongoing',
            },
        },
    };
    const contractUrl = `/hcp/connect?${new URLSearchParams({ contract: CONTRACT })}`;

    it("opens the contract's ConsentFlow confirmation, where the person picks what to share", () => {
        state.contract = details;
        renderAt(`${contractUrl}&client=${encodeURIComponent(CLIENT)}`);

        expect(state.newModal).toHaveBeenCalledOnce();
        const [flow] = state.newModal.mock.calls[0];
        expect(flow.props).toMatchObject({
            contractDetails: details,
            hcpClient: CLIENT,
            isPostConsent: false,
            disableRedirect: true,
        });
        // No grant is made from this page: it comes from the saved terms.
        expect(state.mutate).not.toHaveBeenCalled();
        expect(screen.queryByText(/can't confirm who made this link/)).toBeNull();
    });

    it('can reopen the confirmation from the page', () => {
        state.contract = details;
        renderAt(contractUrl);
        fireEvent.click(screen.getByRole('button', { name: 'Review and allow' }));
        expect(state.newModal).toHaveBeenCalledTimes(2);
    });

    it('opens the review page instead when the contract changed since the person agreed', () => {
        state.contract = details;
        state.consented = [{ contract: { uri: CONTRACT }, status: 'needs_reconsent' }];
        const { location } = renderAt(contractUrl);
        expect(state.newModal).not.toHaveBeenCalled();
        expect(location()).toBe(`/consent-flow/review?uri=${encodeURIComponent(CONTRACT)}`);
    });

    it('opens the confirmation as already consented when the person has terms', () => {
        state.contract = details;
        state.consented = [{ contract: { uri: CONTRACT }, status: 'live' }];
        renderAt(contractUrl);
        expect(state.newModal.mock.calls[0][0].props.isPostConsent).toBe(true);
    });

    it('waits for the contract, and refuses one with no HCP section or an agent it does not name', () => {
        state.contractPending = true;
        const { unmount } = render(
            <MemoryRouter initialEntries={[contractUrl]}>
                <Routes>
                    <Route path="/hcp/connect" element={<HcpConnectPage />} />
                    <Route path="/connect-app" element={<ConnectAppPage />} />
                </Routes>
            </MemoryRouter>
        );
        expect(screen.getByRole('status')).toBeTruthy();
        unmount();

        state.contractPending = false;
        renderAt(contractUrl);
        expect(screen.getByRole('alert').textContent).toContain("This link doesn't work");
        cleanupScreen();

        state.contract = { ...details, contract: {} };
        renderAt(contractUrl);
        expect(screen.getByRole('alert').textContent).toContain("This link doesn't work");
        cleanupScreen();

        state.contract = details;
        renderAt(`${contractUrl}&client=did:key:z6MkSomeoneElse`);
        expect(screen.getByRole('alert').textContent).toContain("This link doesn't work");
        expect(screen.queryByRole('button', { name: 'Review and allow' })).toBeNull();
        expect(state.newModal).not.toHaveBeenCalled();
    });
});

describe('HCP apps with access', () => {
    const grant = {
        grantId: 'grant-1',
        client: { id: CLIENT, name: 'Demo Tutor' },
        access: [
            {
                type: 'https://hcp.example/spec/authorization/context-access',
                actions: ['read'],
                categories: ['goals_and_constraints'],
                purposes: [{ code: DEFAULT_PURPOSE_CODE, description: 'Help you study' }],
            },
        ],
        expiresAt: null,
        status: 'active',
    } as unknown as HcpGrant;

    it('shows the empty state', () => {
        render(<AppsSection />);
        expect(screen.getByText('No apps can see your info')).toBeTruthy();
    });

    it('stops sharing only after a one-line confirm', () => {
        state.grants = [grant];
        render(<AppsSection />);
        expect(screen.getByText('Can see: Goals')).toBeTruthy();
        expect(screen.getByText('Why: Help you study')).toBeTruthy();
        expect(screen.getByText('Until you stop sharing')).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Stop sharing' }));
        expect(state.mutate).not.toHaveBeenCalled();
        expect(screen.getByText(/Stop sharing with Demo Tutor\?/)).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Stop sharing' }));
        expect(state.mutate).toHaveBeenCalledWith({ kind: 'revoke', grantId: 'grant-1' });
    });
});

describe('HCP activity (LC-2422)', () => {
    const appEvent = (eventType: string, extra: Record<string, unknown>) => ({
        eventId: `urn:uuid:${eventType}`,
        eventType,
        timestamp: '2026-11-18T19:00:00.000Z',
        participants: {
            initiator: { role: 'context-client', id: CLIENT },
            authorizingPrincipal: { id: 'did:key:z6MkMe' },
            provider: { id: 'did:web:brain' },
        },
        entryId: null,
        categories: [],
        purpose: DEFAULT_PURPOSE_CODE,
        purposeDescription: null,
        grantId: 'grant-1',
        data: {},
        ...extra,
    });

    it("shows an app's read and refusal by the app's name", () => {
        state.grants = [{ grantId: 'grant-1', client: { id: CLIENT, name: 'Demo Tutor' } }];
        state.events = [
            appEvent('https://learncard.com/hcp/v1/events/read-denied', {
                data: { operation: 'query', grantStatus: 'active' },
            }),
            appEvent('context.read', {
                categories: ['goals_and_constraints', 'education_learner_profile'],
                disclosed: [{ entryId: 'urn:uuid:e1', version: 1 }],
            }),
        ];
        render(<ActivitySection />);
        expect(screen.getByText('Demo Tutor saw your Goals and Learning')).toBeTruthy();
        expect(
            screen.getByText("Demo Tutor asked for info it isn't allowed to see and got nothing")
        ).toBeTruthy();
    });
});

describe('HCP my info', () => {
    const entry = (id: string, category: string, value: unknown) =>
        ({
            id,
            content: { profile: 'https://hcp.example/spec/profiles/general-context/2.0', value },
            classification: { categories: [category] },
            record: { version: 1, status: 'active' },
        }) as unknown as HcpEntry;

    it('groups entries under plain topic names', () => {
        state.entries = [
            entry('e1', 'goals_and_constraints', 'Finish algebra'),
            entry('e2', 'general_preferences', 'Short examples'),
        ];
        render(<MyInfoSection />);
        const groups = screen
            .getAllByRole('region')
            .map(region => region.getAttribute('aria-label'));
        expect(groups).toEqual(['Preferences', 'Goals']);
        expect(screen.getByText('Finish algebra')).toBeTruthy();
    });

    it('shows the empty state and the list cap', () => {
        state.truncated = true;
        render(<MyInfoSection />);
        expect(screen.getByText('Nothing here yet')).toBeTruthy();
        expect(screen.getByText('Showing your first 500 items.')).toBeTruthy();
    });

    it('offers a retry when loading fails', () => {
        state.loadFailed = true;
        render(<MyInfoSection />);
        fireEvent.click(screen.getByRole('button', { name: /try again/i }));
        expect(state.refetch).toHaveBeenCalled();
    });

    it('does not offer to edit structured info as text', () => {
        state.entries = [entry('e1', 'work_context', { role: 'Teacher' })];
        render(<MyInfoSection />);
        expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
    });

    it('removes only after a confirm, and keeps the confirm open on failure', () => {
        state.entries = [entry('e1', 'goals_and_constraints', 'Finish algebra')];
        state.changeFailed = true;
        render(<MyInfoSection />);
        fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
        expect(state.mutate).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
        expect(state.mutate).toHaveBeenCalledWith(
            { kind: 'remove', entryId: 'e1' },
            expect.objectContaining({ onSuccess: expect.any(Function) })
        );
        expect(screen.getByRole('alert').textContent).toContain("Couldn't remove that");
    });

    it('lets the person accept or dismiss an app suggestion (LC-2423)', () => {
        state.entries = [
            {
                ...entry('e1', 'goals_and_constraints', 'Practice fractions'),
                record: { version: 1, status: 'suggested' },
            },
        ];
        render(<MyInfoSection />);
        expect(screen.getByText(/Suggested by an app/)).toBeTruthy();
        expect(screen.queryByText('Not shared anymore')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
        fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
        expect(state.mutate).toHaveBeenNthCalledWith(1, {
            kind: 'accept',
            entryId: 'e1',
            version: 1,
        });
        expect(state.mutate).toHaveBeenNthCalledWith(2, { kind: 'dismiss', entryId: 'e1' });
    });

    it('resends the entry evidence when the person edits it (Draft 3 §5.2.4)', () => {
        const evidence = [{ type: 'VerifiableCredential', role: 'supports', id: 'urn:uuid:vc' }];
        state.entries = [{ ...entry('e1', 'goals_and_constraints', 'Finish algebra'), evidence }];
        render(<MyInfoSection />);
        fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Finish geometry' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        expect(state.mutate).toHaveBeenCalledWith(
            {
                kind: 'edit',
                input: expect.objectContaining({
                    entryId: 'e1',
                    content: expect.objectContaining({ value: 'Finish geometry' }),
                    evidence,
                }),
            },
            expect.anything()
        );
    });

    describe('from credentials (LC-2419)', () => {
        // What a suggestion holds: display metadata and the wallet URI, no credential.
        const suggestion = {
            uri: 'lc:network:x:credential:1',
            sourceKey: 'urn:uuid:vc',
            name: 'Intro to Python',
            issuer: 'Example School',
            category: 'education_learner_profile',
            statement: 'Earned "Intro to Python" (Course) from Example School, Mar 2025.',
            sensitive: false,
        };

        it('shows a backfill banner, then the staging list; nothing is added until Add', () => {
            state.suggestions = [suggestion];
            render(<MyInfoSection />);
            expect(screen.getByText('One of your credentials could go in My info.')).toBeTruthy();
            expect(screen.queryByText(suggestion.statement)).toBeNull();
            expect(state.credentialMutate).not.toHaveBeenCalled();

            fireEvent.click(screen.getByRole('button', { name: 'Review' }));
            expect(
                screen.getByRole('region', { name: 'Suggested from your credentials' })
            ).toBeTruthy();
            expect(screen.getByText(suggestion.statement)).toBeTruthy();

            fireEvent.click(screen.getByRole('button', { name: 'Add' }));
            fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
            expect(state.credentialMutate).toHaveBeenNthCalledWith(1, {
                kind: 'add',
                uri: suggestion.uri,
            });
            expect(state.credentialMutate).toHaveBeenNthCalledWith(2, {
                kind: 'dismiss',
                sourceKey: 'urn:uuid:vc',
                uri: suggestion.uri,
            });
        });

        it('says how many credentials, in plain words, with no raw label', () => {
            state.suggestions = [
                suggestion,
                { ...suggestion, uri: 'lc:network:x:credential:2', sourceKey: 'urn:uuid:vc2' },
                { ...suggestion, uri: 'lc:network:x:credential:3', sourceKey: 'urn:uuid:vc3' },
                { ...suggestion, uri: 'lc:network:x:credential:4', sourceKey: 'urn:uuid:vc4' },
            ];
            render(<MyInfoSection />);
            const banner = screen.getByRole('status');
            expect(banner.textContent).toContain('4 of your credentials could go in My info.');
            expect(banner.textContent).not.toMatch(/Count|\{\{/);
        });

        it('hides the banner for the visit on Not now', () => {
            state.suggestions = [suggestion];
            render(<MyInfoSection />);
            fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
            expect(screen.queryByText(/of your credentials could go in My info/)).toBeNull();
        });

        it('tags an entry from a credential and offers Remove when the credential is suspended', () => {
            state.entries = [
                {
                    ...entry('e1', 'education_learner_profile', suggestion.statement),
                    record: {
                        version: 1,
                        status: 'active',
                        provenance: { source: 'learncard-credential' },
                    },
                },
            ];
            state.addedFrom = new Map([
                [
                    'e1',
                    {
                        entryId: 'e1',
                        uri: suggestion.uri,
                        sourceKey: 'urn:uuid:vc',
                        name: 'Intro to Python',
                    },
                ],
            ]);
            state.suspended = new Set(['e1']);
            render(<MyInfoSection />);
            expect(screen.getByText('From your credential: Intro to Python')).toBeTruthy();
            expect(screen.getByRole('status').textContent).toContain('suspended');

            const removes = screen.getAllByRole('button', { name: 'Remove' });
            fireEvent.click(removes[0]!);
            fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
            expect(state.mutate).toHaveBeenCalledWith(
                { kind: 'remove', entryId: 'e1' },
                expect.anything()
            );
        });
    });
});

describe('HCP without a LearnCard profile', () => {
    const renderRoute = (url: string) =>
        render(
            <MemoryRouter initialEntries={[url]}>
                <Routes>
                    <Route path="/hcp" element={<HcpPage />} />
                    <Route path="/hcp/connect" element={<HcpConnectPage />} />
                    <Route path="/connect-app" element={<ConnectAppPage />} />
                </Routes>
            </MemoryRouter>
        );

    beforeEach(() => {
        state.auth = { tag: 'ready', profile: { tag: 'absent' } };
        state.loadFailed = true; // what the HCP calls would do without a profile
    });

    it('asks for profile setup on /hcp instead of the error', () => {
        renderRoute('/hcp');
        expect(screen.getByText('Set up your profile first')).toBeTruthy();
        expect(screen.queryByText('Something went wrong')).toBeNull();
        expect(screen.queryByRole('tablist')).toBeNull();
    });

    it('opens the existing profile setup from its one button', () => {
        renderRoute('/hcp');
        fireEvent.click(screen.getByRole('button', { name: 'Set up profile' }));
        expect(state.presentProfileSetup).toHaveBeenCalledWith(expect.any(Function));
    });

    it('asks for profile setup on a consent link, with no Allow', () => {
        renderRoute(consentUrl);
        expect(screen.getByText('Set up your profile first')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
        expect(screen.queryByText(/would like to see/)).toBeNull();
    });

    it('still shows the error state for a real failure', () => {
        state.auth = { tag: 'ready', profile: { tag: 'present' } };
        renderRoute('/hcp');
        expect(screen.getByText('Something went wrong')).toBeTruthy();
        expect(screen.queryByText('Set up your profile first')).toBeNull();
    });

    it.each(['/hcp', consentUrl])(
        'does not turn a profile fetch failure into onboarding on %s',
        url => {
            state.auth = { tag: 'ready', profile: { tag: 'error' } };
            renderRoute(url);
            expect(screen.getByText('Something went wrong')).toBeTruthy();
            expect(screen.queryByText('Set up your profile first')).toBeNull();
            expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
        }
    );

    it('waits while the profile is loading', () => {
        state.auth = { tag: 'ready', profile: { tag: 'loading' } };
        renderRoute(consentUrl);
        expect(screen.getByRole('status')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
    });
});

/** An unsigned stand-in for the AS's ticket: the page only decodes it for display. */
const ticketFor = (claims: Record<string, unknown>) =>
    ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');
const OAUTH_DID = 'did:web:127.0.0.1%3A18767:hcp:oauth-clients:hcp_oauth_abc123';
const oauthClaims = {
    typ: 'hcp-oauth-request',
    request_id: 'r1',
    client_id: 'hcp_oauth_abc123',
    client_name: 'Claude Code',
    client_did: OAUTH_DID,
    scope: 'hcp:general_preferences:read hcp:general_preferences:write',
    exp: Math.floor(Date.now() / 1000) + 600,
};

const OAUTH_CONTRACT = 'lc:network:localhost%3A4324/trpc:contract:hcp-oauth-abc';
const oauthContract = {
    uri: OAUTH_CONTRACT,
    name: 'Claude Code',
    owner: { did: 'did:example:hcp-oauth-owner' },
    contract: {
        hcp: {
            agents: [OAUTH_DID],
            categories: ['general_preferences'],
            actions: ['read'],
            purposes: [
                {
                    code: 'https://learncard.com/hcp/purposes/app-access',
                    description: 'Use your info in Claude Code',
                },
            ],
            duration: '4h',
        },
    },
};

/** Runs `body` with window.location.assign spied on. */
const withAssign = async (body: (assign: ReturnType<typeof vi.fn>) => Promise<void>) => {
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...original, assign },
    });
    try {
        await body(assign);
    } finally {
        Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
};

/** renderAt, then lets the page's check of the person's consented contracts settle. */
const openAt = async (url: string) => {
    const page = renderAt(url);
    await act(async () => {});
    return page;
};

describe('HCP OAuth sign-in through ConsentFlow (LC-2461)', () => {
    const prepared = () => {
        state.prepared = { contractUri: OAUTH_CONTRACT, clientDid: OAUTH_DID };
        state.contract = oauthContract;
    };

    it.each(['/hcp/connect', '/connect-app'])(
        "asks the brain for the client's contract, then opens its ConsentFlow confirmation (%s)",
        async path => {
            prepared();
            const ticket = ticketFor(oauthClaims);
            await openAt(`${path}?oauth_request=${ticket}`);
            expect(state.prepare).toHaveBeenCalledWith({ ticket });
            expect(state.newModal).toHaveBeenCalledOnce();
            const [flow] = state.newModal.mock.calls[0];
            expect(flow.props).toMatchObject({
                contractDetails: oauthContract,
                hcpClient: OAUTH_DID,
                isPostConsent: false,
                continueAfterConsent: true,
                disableRedirect: true,
            });
            // No bespoke picker, and no grant from this page: it comes from the terms.
            expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
            expect(screen.queryByLabelText('4 hours')).toBeNull();
            expect(state.mutate).not.toHaveBeenCalled();
            expect(state.approve).not.toHaveBeenCalled();
        }
    );

    it('hands the confirmation what the AS checked about the client, so it shows before Accept', async () => {
        prepared();
        // A registered (DCR) client: no client_id host, so its name is self-asserted.
        await openAt(
            `/connect-app?oauth_request=${ticketFor({
                ...oauthClaims,
                redirect_host: '127.0.0.1',
                localhost_only: true,
            })}`
        );
        expect(state.newModal.mock.calls[0][0].props.oauthClient).toEqual({
            name: 'Claude Code',
            clientIdHost: undefined,
            redirectHost: '127.0.0.1',
            localhostOnly: true,
        });
    });

    it('names the verified client_id host for a CIMD client', async () => {
        prepared();
        await openAt(
            `/connect-app?oauth_request=${ticketFor({
                ...oauthClaims,
                client_id_host: 'claude.ai',
                redirect_host: 'app.example.com',
            })}`
        );
        expect(state.newModal.mock.calls[0][0].props.oauthClient).toMatchObject({
            clientIdHost: 'claude.ai',
            redirectHost: 'app.example.com',
        });
    });

    it('waits for the contract before opening anything', async () => {
        await openAt(`/connect-app?oauth_request=${ticketFor(oauthClaims)}`);
        expect(screen.getByRole('status')).toBeTruthy();
        expect(state.newModal).not.toHaveBeenCalled();
    });

    it('opens as already consented, with Continue, when the person has live terms', async () => {
        prepared();
        state.consented = [{ contract: { uri: OAUTH_CONTRACT }, status: 'live' }];
        await openAt(`/connect-app?oauth_request=${ticketFor(oauthClaims)}`);
        expect(state.newModal.mock.calls[0][0].props).toMatchObject({
            isPostConsent: true,
            continueAfterConsent: true,
        });
    });

    it('asks the brain before opening, so terms saved moments ago give Continue (LC-2462)', async () => {
        prepared();
        // The cached list predates the Accept; the brain's answer has the live terms.
        state.refetchConsented.mockImplementationOnce(async () => {
            state.consented = [{ contract: { uri: OAUTH_CONTRACT }, status: 'live' }];
        });
        await openAt(`/connect-app?oauth_request=${ticketFor(oauthClaims)}`);
        expect(state.refetchConsented).toHaveBeenCalledOnce();
        expect(state.newModal).toHaveBeenCalledOnce();
        expect(state.newModal.mock.calls[0][0].props).toMatchObject({ isPostConsent: true });
    });

    it('checks again when the wallet changes from did:key to did:web, so saved terms give Continue', async () => {
        prepared();
        // Reload: the store first holds the bare did:key wallet, then the did:web one. The
        // did:web wallet's consented list is a stale persisted copy until it is refetched.
        state.walletDid = 'did:key:z6MkEarly';
        let finishFirst: () => void = () => undefined;
        state.refetchConsented.mockImplementationOnce(
            () =>
                new Promise<undefined>(resolve => {
                    finishFirst = () => resolve(undefined);
                })
        );
        state.refetchConsented.mockImplementation(async () => {
            state.consented = [{ contract: { uri: OAUTH_CONTRACT }, status: 'live' }];
        });
        const ui = (url: string) => (
            <MemoryRouter initialEntries={[url]}>
                <Routes>
                    <Route path="/connect-app" element={<ConnectAppPage />} />
                </Routes>
            </MemoryRouter>
        );
        const url = `/connect-app?oauth_request=${ticketFor(oauthClaims)}`;
        const page = render(ui(url));
        await act(async () => {});

        state.walletDid = 'did:web:localhost%3A4324:users:person';
        page.rerender(ui(url));
        await act(async () => {
            finishFirst();
        });
        await act(async () => {});

        expect(state.newModal).toHaveBeenCalled();
        for (const [flow] of state.newModal.mock.calls) {
            expect(flow.props).toMatchObject({ isPostConsent: true });
        }
    });

    it('after consent, approves from the terms and hands the browser back to the AS', async () => {
        prepared();
        await withAssign(async assign => {
            const ticket = ticketFor(oauthClaims);
            await openAt(`/connect-app?oauth_request=${ticket}`);
            act(() => state.newModal.mock.calls[0][0].props.successCallback());
            expect(state.approve).toHaveBeenCalledTimes(1);
            const [input, callbacks] = state.approve.mock.calls[0];
            expect(input).toEqual({ ticket });
            expect(assign).not.toHaveBeenCalled();
            callbacks.onSuccess({
                completeUrl: 'http://as.test/oauth/consent/complete?assertion=a',
            });
            expect(assign).toHaveBeenCalledWith(
                'http://as.test/oauth/consent/complete?assertion=a'
            );
        });
    });

    it('says so and stays on the page when approving fails', async () => {
        prepared();
        await openAt(`/connect-app?oauth_request=${ticketFor(oauthClaims)}`);
        act(() => state.newModal.mock.calls[0][0].props.successCallback());
        act(() => state.approve.mock.calls[0][1].onError(new Error('no grant')));
        expect(state.toast).toHaveBeenCalledWith("Couldn't allow access. Please try again.", {
            type: 'error',
            hasDismissButton: true,
        });
        fireEvent.click(screen.getByRole('button', { name: 'Review and allow' }));
        expect(state.newModal).toHaveBeenCalledTimes(2);
    });

    it("Don't Allow asks the brain to deny, then hands the browser back to the AS", async () => {
        prepared();
        await withAssign(async assign => {
            const ticket = ticketFor(oauthClaims);
            await openAt(`/hcp/connect?oauth_request=${ticket}`);
            fireEvent.click(screen.getByRole('button', { name: "Don't Allow" }));
            expect(state.approve).not.toHaveBeenCalled();
            const [input, callbacks] = state.deny.mock.calls[0];
            expect(input).toEqual({ ticket });
            callbacks.onSuccess({
                completeUrl: 'http://as.test/oauth/consent/complete?assertion=d',
            });
            expect(assign).toHaveBeenCalledWith(
                'http://as.test/oauth/consent/complete?assertion=d'
            );
        });
    });

    it.each([
        ['/hcp/connect', '/hcp'],
        ['/connect-app', '/'],
    ])("Don't Allow on %s falls back to %s when the brain cannot deny", async (path, fallback) => {
        prepared();
        const { location } = await openAt(`${path}?oauth_request=${ticketFor(oauthClaims)}`);
        fireEvent.click(screen.getByRole('button', { name: "Don't Allow" }));
        const [, callbacks] = state.deny.mock.calls[0];
        act(() => callbacks.onError(new Error('bad ticket')));
        expect(location()).toBe(fallback);
    });

    it('shows the bad-link state when the brain refuses the ticket', async () => {
        state.prepareFailed = true;
        await openAt(`/connect-app?oauth_request=${ticketFor(oauthClaims)}`);
        expect(screen.getByText("This link doesn't work")).toBeTruthy();
        expect(state.newModal).not.toHaveBeenCalled();
    });

    it.each([
        ['an expired ticket', { ...oauthClaims, exp: Math.floor(Date.now() / 1000) - 1 }],
        ['a ticket of another kind', { ...oauthClaims, typ: 'hcp-consent' }],
        ['an unknown scope', { ...oauthClaims, scope: 'hcp:not_a_category:read' }],
    ])('shows the bad-link state for %s without asking the brain', async (_label, claims) => {
        await openAt(`/hcp/connect?oauth_request=${ticketFor(claims)}`);
        expect(screen.getByText("This link doesn't work")).toBeTruthy();
        expect(state.prepare).not.toHaveBeenCalled();
    });

    it('/connect-app takes only an OAuth ticket', async () => {
        await openAt(consentUrl.replace('/hcp/connect', '/connect-app'));
        expect(screen.getByText("This link doesn't work")).toBeTruthy();
        expect(state.prepare).not.toHaveBeenCalled();
    });
});
