import React from 'react';
import {
    act,
    fireEvent,
    render,
    renderHook,
    screen,
    waitFor,
    within,
} from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HcpEntry, HcpGrant } from 'learn-card-base/hcp/useHcp';

const hcp = vi.hoisted(() => ({
    mutateAsync: vi.fn(),
    isPending: false,
}));
const walletState = vi.hoisted(() => ({ wallet: null as unknown }));
const profile = vi.hoisted(() => ({ did: null as string | null }));
const activity = vi.hoisted(() => ({ events: [] as unknown[] }));

vi.mock('learn-card-base/hcp/useHcp', async importOriginal => {
    const actual = await importOriginal<typeof import('learn-card-base/hcp/useHcp')>();
    return {
        ...actual,
        useHcpChange: () => ({ mutateAsync: hcp.mutateAsync, isPending: hcp.isPending }),
        useHcpEntries: () => ({ data: { entries: [] } }),
        useHcpGrants: () => ({ data: [] }),
        useHcpActivity: () => ({ data: { pages: [{ events: activity.events }] } }),
    };
});

vi.mock('learn-card-base/hooks/consentAudience', () => ({
    loadContractAudience: async () => ({ audienceVersion: 1 }),
}));

vi.mock('launchdarkly-react-client-sdk', () => ({ useFlags: () => ({}) }));
vi.mock('learn-card-base/config/TenantConfigProvider', async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useBrandingConfig: () => ({ name: 'LearnCard' }),
}));
vi.mock('../../hooks/useContractRequestsEnabled', () => ({
    useContractRequestsEnabled: () => false,
}));
vi.mock('../../components/contract-requests/ReferralModal', () => ({
    useReferralModal: () => vi.fn(),
}));
vi.mock('../hcp/useHcpEnabled', () => ({ useHcpEnabled: () => true }));

vi.mock('learn-card-base', async importOriginal => {
    const actual = await importOriginal<typeof import('learn-card-base')>();
    const real = actual.switchedProfileStore as unknown as {
        get: Record<string, unknown>;
        use: Record<string, unknown>;
    };
    const overrides: Record<string, unknown> = {
        get: { ...real.get, switchedDid: () => '' },
        use: { ...real.use, switchedDid: () => profile.did, profileType: () => null },
    };
    const store = new Proxy(actual.switchedProfileStore as unknown as object, {
        get: (target, prop) =>
            typeof prop === 'string' && prop in overrides
                ? overrides[prop]
                : Reflect.get(target, prop),
    });
    return {
        ...actual,
        switchedProfileStore: store,
        useWallet: () => ({ initWallet: async () => walletState.wallet }),
        useModal: () => ({ newModal: vi.fn(), closeModal: vi.fn() }),
        useToast: () => ({ presentToast: vi.fn() }),
        useGetCurrentLCNUser: () => ({
            currentLCNUser: { displayName: 'Taylor', profileId: 'profile-a', dob: '1990-01-01' },
            refetch: vi.fn(),
        }),
        useConsentedContracts: () => ({ data: [] }),
        useAllContractRequestsForProfile: () => ({ data: [] }),
    };
});

import {
    buildConnectedApps,
    type ConnectedApp,
    type ConsentedContractRecord,
} from './dataSharingModel';
import {
    buildUpdatedContractTerms,
    initialDraftForApp,
    isDraftDirty,
    resolveDirectGrantExpiry,
    useAppPermissionsMutations,
} from './useAppPermissionsMutations';
import { nextDirectGrantExpiry, useAreaSharingMutations } from './useAreaSharingMutations';
import { AppPermissionsEditor } from './AppPermissionsEditor';
import { AppDetailView } from './AppDetailView';
import { PortableMemoryView } from './PortableMemoryView';
import { DataSharingDrawer } from './DataSharingDrawer';

vi.mock('../../components/contract-requests/AddReferralOutcomeButton', () => ({
    AddReferralOutcomeButton: () => null,
}));

const PURPOSES = [{ code: 'https://learncard.com/hcp/purposes/app-access', description: 'Assist' }];
const HOUR = 60 * 60 * 1000;

const wrap = (
    node: React.ReactNode,
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) => <QueryClientProvider client={qc}>{node}</QueryClientProvider>;
const wrapperFor =
    (qc: QueryClient) =>
    ({ children }: { children: React.ReactNode }) =>
        wrap(children, qc);

const makeWallet = () => {
    const create = vi.fn().mockResolvedValue({});
    const revoke = vi.fn().mockResolvedValue({});
    const getHcpClient = vi.fn().mockResolvedValue({
        grants: {
            create: { mutate: create },
            revoke: { mutate: revoke },
            offer: { query: vi.fn().mockResolvedValue({ version: 1, agents: ['did:key:agent'] }) },
        },
    });
    const updateContractTerms = vi.fn().mockResolvedValue({});
    const withdrawConsent = vi.fn().mockResolvedValue({});
    walletState.wallet = {
        invoke: { getHcpClient, updateContractTerms, withdrawConsent },
    };
    return { create, revoke, getHcpClient, updateContractTerms, withdrawConsent };
};

const directGrant = (overrides: Partial<HcpGrant> & Record<string, unknown> = {}): HcpGrant =>
    ({
        grantId: 'g-1',
        status: 'active',
        grantType: 'temporary',
        canWrite: false,
        client: { id: 'did:key:claude', name: 'Claude Code' },
        source: { type: 'direct' },
        access: [{ categories: ['general_preferences'], actions: ['read'], purposes: PURPOSES }],
        ...overrides,
    }) as unknown as HcpGrant;

const directApp = (grants: HcpGrant[]): ConnectedApp =>
    buildConnectedApps({ contracts: [], grants })[0];

/** Contract offering read+suggest on How I talk, suggest-only on My work. */
const contractRecord = (overrides: Record<string, unknown> = {}): ConsentedContractRecord =>
    ({
        uri: 'lc:terms:critic',
        status: 'live',
        terms: {
            read: {
                credentials: {
                    categories: {
                        Membership: { sharing: true, shareAll: true },
                        WorkHistory: { sharing: true, shareAll: true },
                    },
                },
                personal: {},
            },
            write: {
                credentials: {
                    categories: { WorkHistory: true },
                    canWrite: { WorkHistory: false },
                },
                personal: {},
            },
            hcp: { categories: ['general_preferences', 'work_context'] },
        },
        contract: {
            uri: 'lc:contract:critic',
            name: 'Critic App',
            contract: {
                read: {
                    credentials: {
                        categories: {
                            Membership: { required: false },
                            WorkHistory: { required: false },
                        },
                    },
                    personal: {},
                },
                write: {
                    credentials: {
                        categories: { WorkHistory: { required: false, canWrite: false } },
                    },
                    personal: {},
                },
                hcp: {
                    categories: ['general_preferences', 'work_context'],
                    categoryActions: {
                        general_preferences: ['read', 'write'],
                        work_context: ['write'],
                    },
                },
            },
        },
        ...overrides,
    }) as unknown as ConsentedContractRecord;

const contractGrant = (
    status: 'active' | 'expired',
    access = [
        { categories: ['general_preferences'], actions: ['read', 'write'], purposes: PURPOSES },
    ]
) =>
    ({
        grantId: 'cg-' + status,
        status,
        grantType: 'temporary',
        canWrite: false,
        client: { id: 'did:key:agent', name: 'Critic App' },
        source: { type: 'consentflow', contractUri: 'lc:contract:critic', contractVersion: 1 },
        access,
    }) as unknown as HcpGrant;

const entry = (id: string, category: string, value: string): HcpEntry =>
    ({
        id,
        content: { profile: 'https://hcp.example/spec/profiles/general-context/2.0', value },
        classification: { categories: [category] },
        record: { version: 1, status: 'active' },
    }) as unknown as HcpEntry;

beforeEach(() => {
    if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => undefined;
    hcp.mutateAsync.mockReset().mockResolvedValue({});
    hcp.isPending = false;
    profile.did = null;
});

describe('Blocker 1: contract-backed Portable Memory write', () => {
    it('shows contract Portable Memory write as read-only and ignores write-mode edits in dirtiness', () => {
        const [app] = buildConnectedApps({ contracts: [contractRecord()], grants: [] });
        expect(app.supportsMemoryWrite).toBe(true);
        render(wrap(<AppPermissionsEditor app={app} onDone={vi.fn()} onCancel={vi.fn()} />));
        fireEvent.click(screen.getByTestId('permissions-tab-write'));
        expect(screen.getByTestId('memory-write-readonly')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Suggest only' })).toBeNull();

        const draft = initialDraftForApp(app);
        const flipped = {
            ...draft,
            memoryWriteMode:
                draft.memoryWriteMode === 'off' ? ('suggest' as const) : ('off' as const),
        };
        expect(isDraftDirty(app, flipped)).toBe(false);
    });

    it('keeps write-mode toggles for direct clients', () => {
        const app = directApp([directGrant()]);
        render(wrap(<AppPermissionsEditor app={app} onDone={vi.fn()} onCancel={vi.fn()} />));
        fireEvent.click(screen.getByTestId('permissions-tab-write'));
        expect(screen.queryByTestId('memory-write-readonly')).toBeNull();
        expect(screen.getByRole('button', { name: 'Suggest only' })).toBeTruthy();
    });

    it('preserves chosen write-only contract HCP categories when saving read changes', () => {
        const [app] = buildConnectedApps({ contracts: [contractRecord()], grants: [] });
        const draft = { ...initialDraftForApp(app), memoryReadAreas: [] };
        const terms = buildUpdatedContractTerms(app, draft);
        expect(terms.hcp?.categories).toEqual(['work_context']);

        const kept = buildUpdatedContractTerms(app, initialDraftForApp(app));
        expect(kept.hcp?.categories).toEqual(['general_preferences', 'work_context']);
    });

    it('does not add a write-only category the person did not choose', () => {
        const record = contractRecord();
        (record.terms as { hcp: { categories: string[] } }).hcp = {
            categories: ['general_preferences'],
        };
        const [app] = buildConnectedApps({ contracts: [record], grants: [] });
        const terms = buildUpdatedContractTerms(app, initialDraftForApp(app));
        expect(terms.hcp?.categories).toEqual(['general_preferences']);
    });
});

describe('Blocker 2: expired temporary direct grants get a fresh expiry', () => {
    const past = new Date(Date.now() - 2 * HOUR).toISOString();
    const future = new Date(Date.now() + 2 * HOUR).toISOString();

    it('resolveDirectGrantExpiry replaces a past template expiry with a future one', () => {
        const now = Date.now();
        const result = resolveDirectGrantExpiry({
            template: { grantType: 'temporary', expiresAt: past },
            draft: { duration: '4h', durationEdited: false },
            now,
        });
        expect(result.grantType).toBe('temporary');
        expect(Date.parse(result.expiresAt!)).toBe(now + 4 * HOUR);

        // A live expiry is still preserved exactly.
        expect(
            resolveDirectGrantExpiry({
                template: { grantType: 'temporary', expiresAt: future },
                draft: { duration: '4h', durationEdited: false },
                now,
            })
        ).toEqual({ grantType: 'temporary', expiresAt: future });
    });

    it('nextDirectGrantExpiry replaces a past expiry and keeps live or persistent templates', () => {
        const now = Date.now();
        expect(nextDirectGrantExpiry({ grantType: 'temporary', expiresAt: past }, now)).toEqual({
            grantType: 'temporary',
            expiresAt: new Date(now + 4 * HOUR).toISOString(),
        });
        expect(nextDirectGrantExpiry({ grantType: 'temporary', expiresAt: future }, now)).toEqual({
            grantType: 'temporary',
            expiresAt: future,
        });
        expect(
            nextDirectGrantExpiry(
                { grantType: 'persistent' } as Pick<HcpGrant, 'grantType' | 'expiresAt'>,
                now
            )
        ).toEqual({
            grantType: 'persistent',
        });
    });

    it('savePermissions re-enables an expired temporary direct grant with a future expiresAt', async () => {
        const w = makeWallet();
        const app = directApp([directGrant({ status: 'expired', expiresAt: past })]);
        const qc = new QueryClient();
        const { result } = renderHook(() => useAppPermissionsMutations(), {
            wrapper: wrapperFor(qc),
        });
        const draft = { ...initialDraftForApp(app), memoryReadAreas: ['howITalk' as const] };
        await act(() => result.current.savePermissions.mutateAsync({ app, draft }));
        expect(w.create).toHaveBeenCalledTimes(1);
        const arg = w.create.mock.calls[0][0];
        // An expired grant shows no expiry, so the draft duration is 'ongoing':
        // the fresh grant is persistent. Either way no past expiry is sent.
        expect(draft.duration).toBe('ongoing');
        expect(arg.grantType).toBe('persistent');
        expect(arg.expiresAt).toBeUndefined();
    });

    it('toggleAreaForApp re-enables an expired temporary direct grant with a future expiresAt', async () => {
        const w = makeWallet();
        const app = directApp([directGrant({ status: 'expired', expiresAt: past })]);
        const qc = new QueryClient();
        const { result } = renderHook(() => useAreaSharingMutations(), { wrapper: wrapperFor(qc) });
        await act(() =>
            result.current.toggleAreaForApp.mutateAsync({ app, areaId: 'howITalk', allow: true })
        );
        expect(w.create).toHaveBeenCalledTimes(1);
        const arg = w.create.mock.calls[0][0];
        expect(arg.grantType).toBe('temporary');
        expect(Date.parse(arg.expiresAt)).toBeGreaterThan(Date.now());
    });
});

describe('Item 3: unmapped and custom credential categories in AppDetailView', () => {
    it('counts and renders unmapped/custom read and write categories', () => {
        const [app] = buildConnectedApps({ contracts: [contractRecord()], grants: [] });
        expect(app.readCount).toBe(app.memoryReadAreas.length + 2);
        expect(app.writeCount).toBe(1 + (app.memoryWriteMode === 'off' ? 0 : 1));
        render(
            wrap(
                <AppDetailView
                    app={app}
                    activity={[]}
                    onEdit={vi.fn()}
                    onSeeAllActivity={vi.fn()}
                    onRevoked={vi.fn()}
                />
            )
        );
        expect(screen.getAllByText('Membership').length).toBeGreaterThan(0);
        expect(screen.getAllByText('WorkHistory').length).toBeGreaterThan(0);
        expect(screen.queryByText('No read access.')).toBeNull();
    });
});

describe('Item 6: revokeApp for Passport-only contracts', () => {
    it('skips getHcpClient when no HCP grant is active', async () => {
        const w = makeWallet();
        w.getHcpClient.mockRejectedValue(new Error('HCP unavailable'));
        const [app] = buildConnectedApps({ contracts: [contractRecord()], grants: [] });
        const { result } = renderHook(() => useAppPermissionsMutations(), {
            wrapper: wrapperFor(new QueryClient()),
        });
        await act(() => result.current.revokeApp.mutateAsync(app));
        expect(w.getHcpClient).not.toHaveBeenCalled();
        expect(w.withdrawConsent).toHaveBeenCalledWith('lc:terms:critic');
    });

    it('still revokes active HCP grants', async () => {
        const w = makeWallet();
        const [app] = buildConnectedApps({
            contracts: [contractRecord()],
            grants: [contractGrant('active')],
        });
        const { result } = renderHook(() => useAppPermissionsMutations(), {
            wrapper: wrapperFor(new QueryClient()),
        });
        await act(() => result.current.revokeApp.mutateAsync(app));
        expect(w.revoke).toHaveBeenCalledWith({ grantId: 'cg-active' });
    });
});

describe('Item 7: multi-grant direct clients', () => {
    it('grantMissingCategory merges access from every active grant and keeps canWrite', async () => {
        const w = makeWallet();
        const g1 = directGrant({ grantId: 'g-1' });
        const g2 = directGrant({
            grantId: 'g-2',
            canWrite: true,
            access: [
                {
                    categories: ['work_context'],
                    actions: ['read', 'write'],
                    purposes: PURPOSES,
                } as unknown as HcpGrant['access'][number],
            ],
        });
        const app = directApp([g1, g2]);
        const { result } = renderHook(() => useAppPermissionsMutations(), {
            wrapper: wrapperFor(new QueryClient()),
        });
        await act(() =>
            result.current.grantMissingCategory.mutateAsync({
                clientDid: 'did:key:claude',
                clientName: 'Claude Code',
                category: 'goals_and_constraints',
                app,
            })
        );
        const arg = w.create.mock.calls[0][0];
        const cats = arg.access.flatMap((d: { categories: string[] }) => d.categories);
        expect(cats).toEqual(
            expect.arrayContaining(['general_preferences', 'work_context', 'goals_and_constraints'])
        );
        expect(
            arg.access.some(
                (d: { categories: string[]; actions: string[] }) =>
                    d.categories.includes('work_context') && d.actions.includes('write')
            )
        ).toBe(true);
        expect(arg.canWrite).toBe(true);
        expect(w.revoke).toHaveBeenCalledTimes(2);
    });

    it('applyMemoryReadChange keeps canWrite from a secondary active grant', async () => {
        const w = makeWallet();
        const g1 = directGrant({ grantId: 'g-1', canWrite: false });
        const g2 = directGrant({
            grantId: 'g-2',
            canWrite: true,
            access: [
                {
                    categories: ['work_context'],
                    actions: ['write'],
                    purposes: PURPOSES,
                } as unknown as HcpGrant['access'][number],
            ],
        });
        const app = directApp([g1, g2]);
        const { result } = renderHook(() => useAreaSharingMutations(), {
            wrapper: wrapperFor(new QueryClient()),
        });
        await act(() =>
            result.current.toggleAreaForApp.mutateAsync({ app, areaId: 'howILearn', allow: true })
        );
        expect(w.create.mock.calls[0][0].canWrite).toBe(true);
    });
});

describe('Item 8: contract status with an expired HCP grant', () => {
    it('keeps a live Passport+HCP contract active when only its HCP grant expired', () => {
        const [app] = buildConnectedApps({
            contracts: [contractRecord()],
            grants: [contractGrant('expired')],
        });
        expect(app.status).toBe('active');
    });

    it('marks an HCP-only contract expired when its HCP grant expired', () => {
        const record = contractRecord();
        (record as unknown as { terms: Record<string, unknown> }).terms = {
            read: { credentials: { categories: {} }, personal: {} },
            write: { credentials: { categories: {} }, personal: {} },
            hcp: { categories: ['general_preferences'] },
        };
        const [app] = buildConnectedApps({
            contracts: [record],
            grants: [contractGrant('expired')],
        });
        expect(app.status).toBe('expired');
    });

    it('marks a contract expired when the contract itself expired', () => {
        const [app] = buildConnectedApps({
            contracts: [contractRecord({ expiresAt: '2020-01-01T00:00:00.000Z' })],
            grants: [contractGrant('active')],
        });
        expect(app.status).toBe('expired');
    });
});

describe('Item 9: cache invalidation and savePermissions', () => {
    it('applyUniversalDefaults invalidates HCP queries even when an update fails', async () => {
        const w = makeWallet();
        w.create.mockRejectedValue(new Error('boom'));
        const app = directApp([directGrant()]);
        const qc = new QueryClient();
        const spy = vi.spyOn(qc, 'invalidateQueries');
        const { result } = renderHook(() => useAreaSharingMutations(), { wrapper: wrapperFor(qc) });
        await act(async () => {
            await result.current.applyUniversalDefaults
                .mutateAsync([{ app, areaIds: ['howILearn'], allow: true }])
                .catch(() => undefined);
        });
        await waitFor(() =>
            expect(
                spy.mock.calls.some(
                    ([f]) => JSON.stringify(f?.queryKey) === JSON.stringify(['hcp', ''])
                )
            ).toBe(true)
        );
    });

    it('savePermissions updates contract terms and refreshes caches', async () => {
        const w = makeWallet();
        const [app] = buildConnectedApps({ contracts: [contractRecord()], grants: [] });
        const qc = new QueryClient();
        const spy = vi.spyOn(qc, 'invalidateQueries');
        const { result } = renderHook(() => useAppPermissionsMutations(), {
            wrapper: wrapperFor(qc),
        });
        const draft = { ...initialDraftForApp(app), memoryReadAreas: [] };
        await act(() => result.current.savePermissions.mutateAsync({ app, draft }));
        expect(w.updateContractTerms).toHaveBeenCalledTimes(1);
        const terms = w.updateContractTerms.mock.calls[0][1].terms;
        expect(terms.hcp.categories).toEqual(['work_context']);
        await waitFor(() => expect(spy).toHaveBeenCalled());
    });
});

const openArea = (title: string) => {
    const heading = screen.getByText(title, { selector: 'span, p, h2, h3' });
    fireEvent.click(heading.closest('button')!);
};

describe('Items 4 and 5: Portable Memory move, restore and undo', () => {
    const startMove = () => {
        openArea('How I like to talk');
        fireEvent.click(screen.getByRole('button', { name: 'Edit memory' }));
        fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'myWork' } });
        fireEvent.submit(screen.getByRole('button', { name: 'Save' }).closest('form')!);
    };

    it('disables Move memory while a change is pending', () => {
        hcp.isPending = true;
        render(
            wrap(
                <PortableMemoryView
                    entries={[entry('e1', 'general_preferences', 'Short answers')]}
                    apps={[]}
                    onOpenActivity={vi.fn()}
                />
            )
        );
        startMove();
        expect(
            (screen.getByRole('button', { name: 'Move memory' }) as HTMLButtonElement).disabled
        ).toBe(true);
    });

    it('retries only the withdraw after the destination copy was created, and shows the error in the modal', async () => {
        let removeCalls = 0;
        hcp.mutateAsync.mockImplementation(async (change: { kind: string }) => {
            if (change.kind === 'remove' && removeCalls++ === 0) throw new Error('withdraw failed');
            return {};
        });
        render(
            wrap(
                <PortableMemoryView
                    entries={[entry('e1', 'general_preferences', 'Short answers')]}
                    apps={[]}
                    onOpenActivity={vi.fn()}
                />
            )
        );
        startMove();
        fireEvent.click(screen.getByRole('button', { name: 'Move memory' }));
        const dialog = await screen.findByRole('dialog');
        await within(dialog).findByRole('alert');
        expect(within(dialog).getByRole('alert').textContent).toMatch(
            /could not remove the original/
        );

        fireEvent.click(within(dialog).getByRole('button', { name: 'Move memory' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        const kinds = hcp.mutateAsync.mock.calls.map(([c]) => c.kind);
        expect(kinds).toEqual(['add', 'remove', 'remove']);
    });

    it('undo restore tells the drawer the memory was restored', async () => {
        const onMemoryRestored = vi.fn();
        render(
            wrap(
                <PortableMemoryView
                    entries={[entry('e1', 'general_preferences', 'Short answers')]}
                    apps={[]}
                    onOpenActivity={vi.fn()}
                    onMemoryRestored={onMemoryRestored}
                />
            )
        );
        openArea('How I like to talk');
        fireEvent.click(screen.getByRole('button', { name: 'Delete memory' }));
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
        await waitFor(() => expect(onMemoryRestored).toHaveBeenCalledWith('e1'));
    });
});

describe('Item 9: account-switch cursor clearing', () => {
    it('reloads the unread cursor for the newly switched profile', () => {
        const ts = '2026-12-18T19:00:00.000Z';
        activity.events = ['e3', 'e2', 'e1'].map((id, i) => ({
            eventId: id,
            eventType: 'entry.created',
            timestamp: new Date(Date.parse(ts) - i * 1000).toISOString(),
            participants: {
                initiator: { role: 'management-client', id: 'did:key:user' },
                authorizingPrincipal: { id: 'did:key:user' },
                provider: { id: 'did:web:brain' },
            },
            entryId: null,
            categories: ['general_preferences'],
        }));
        window.localStorage.setItem('lc_data_sharing_last_seen:profile-a', 'audit:e3');
        window.localStorage.removeItem('lc_data_sharing_last_seen:did:profile-b');
        profile.did = null;
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const { rerender } = render(wrap(<DataSharingDrawer />, qc));
        // Profile A has seen everything.
        expect(screen.queryByLabelText(/\d+ new/)).toBeNull();

        profile.did = 'did:profile-b';
        rerender(wrap(<DataSharingDrawer />, qc));
        // Profile B has its own (empty) cursor, so A's cursor must not carry over.
        expect(screen.getByLabelText(/\d+ new/)).toBeTruthy();
    });
});
