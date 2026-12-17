vi.mock('../../pages/wallet/activity-feed/activityFeed.helpers', () => ({
    getActivityFilters: () => [],
    isHiddenActivity: (category?: string) => category === 'Resume',
}));
import React from 'react';
import { QueryClient, QueryClientProvider, useInfiniteQuery } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ShareLink } from '@learncard/types';
import { clrMilitaryComprehensiveRecord } from '@learncard/credential-library';
import type * as ShareLinkFlow from './shareLinkFlow';
const mocks = vi.hoisted(() => ({
    wallet: {
        id: { did: vi.fn(() => 'owner') },
        index: { LearnCloud: { get: vi.fn(), getPage: vi.fn() } },
        read: { get: vi.fn() },
        invoke: {
            createShareLink: vi.fn(),
            updateShareLink: vi.fn(),
            retryShareLinkOperation: vi.fn(),
            resolveShareLink: vi.fn(),
            getShareLinkContent: vi.fn(),
            acknowledgeShareLinkView: vi.fn(),
            verifyPresentation: vi.fn(),
            verifyCredential: vi.fn(),
            getProfile: vi.fn(),
            getShareLinkOwnerContent: vi.fn(),
            issuePresentation: vi.fn(),
            createDagJwe: vi.fn(),
            getReceivedPresentations: vi.fn(),
            getIncomingPresentations: vi.fn(),
            sendPresentation: vi.fn(),
            acceptPresentation: vi.fn(),
        },
    },
    auth: { loggedIn: false },
    account: {
        did: 'did:key:recipient-1',
        switchedDid: undefined as string | undefined,
        walletReady: true,
    },
    history: { push: vi.fn(), replace: vi.fn() },
    redirect: { authRedirect: vi.fn() },
    anonymousWallet: vi.fn(),
    prepare: vi.fn(),
    prepareUpdate: vi.fn(),
    prepareMetadata: vi.fn(),
    recovery: vi.fn(),
    decrypt: vi.fn(),
    validate: vi.fn(),
    clrRenderer: vi.fn(),
    verifyTree: vi.fn(),
    appBaseUrl: 'https://tenant.example',
    inferredCategory: 'Achievement',
    route: { id: 'AAAAAAAAAAAAAAAAAAAAAA' },
    intersect: undefined as undefined | ((entries: { isIntersecting: boolean }[]) => void),
}));
vi.mock('learn-card-base', () => ({
    // Keep real React Query behavior in the screen tests while stubbing the SDK boundary.
    useGetCredentialList: (_category: undefined, enabled: boolean) =>
        useInfiniteQuery({
            queryKey: ['test-wallet-index', mocks.account.did],
            queryFn: ({ pageParam }: { pageParam: string | undefined }) =>
                mocks.wallet.index.LearnCloud.getPage(undefined, {
                    cursor: pageParam,
                    limit: pageParam ? 100 : 12,
                    sort: 'newestFirst',
                }),
            initialPageParam: undefined as string | undefined,
            getNextPageParam: page => (page.hasMore ? page.cursor : undefined),
            staleTime: 5 * 60 * 1000,
            enabled,
        }),
    redirectStore: { set: { authRedirect: mocks.redirect.authRedirect } },
    useIsLoggedIn: () => mocks.auth.loggedIn,
    useWallet: () => ({ initWallet: async () => mocks.wallet }),
    ModalTypes: { FullScreen: 'fullscreen' },
    useModal: () => ({ newModal: vi.fn(), closeModal: vi.fn() }),
    useGetSelfAssignedSkillsBoost: () => ({ data: undefined }),
}));
vi.mock('@capacitor/clipboard', () => ({ Clipboard: { write: vi.fn() } }));
vi.mock('learn-card-base/stores/walletStore', () => ({
    walletStore: {
        use: {
            wallet: () =>
                mocks.account.walletReady ? { id: { did: () => mocks.account.did } } : null,
        },
    },
    switchedProfileStore: { use: { switchedDid: () => mocks.account.switchedDid } },
}));
vi.mock('learn-card-base/helpers/walletHelpers', () => ({
    getBespokeLearnCard: () => mocks.anonymousWallet(),
}));
vi.mock('../../config/bootstrapTenantConfig', () => ({
    getAppBaseUrl: () => mocks.appBaseUrl,
}));
vi.mock('react-router', async () => {
    const { navigateFromHistory } = await import('learn-card-base/test-utils/navigateFromHistory');
    // React Router's data-router navigate is stable across renders; ShareLinkViewer's load effect
    // depends on it, so a new function per render would restart the load forever.
    const navigate = navigateFromHistory(mocks.history);
    return {
        useNavigate: () => navigate,
        useParams: () => ({ id: mocks.route.id }),
        useLocation: () => ({
            pathname: window.location.pathname,
            search: window.location.search,
            hash: window.location.hash,
        }),
    };
});
vi.mock('../../theme/hooks/useTheme', () => ({
    default: () => ({ getThemedCategory: () => ({ icons: {}, colors: {} }) }),
    useTheme: () => ({ getThemedCategory: () => ({ icons: {}, colors: {} }) }),
}));
vi.mock('learn-card-base/helpers/credentialHelpers', () => ({
    getDefaultCategoryForCredential: () => mocks.inferredCategory,
    unwrapBoostCredential: (credential: { type?: string[]; boostCredential?: unknown }) =>
        credential?.type?.includes('CertifiedBoostCredential') && credential.boostCredential
            ? credential.boostCredential
            : credential,
    isClrCredential: (credential: { type?: string[] }) =>
        credential?.type?.includes('ClrCredential') ?? false,
    getImageUrlFromCredential: () => undefined,
    getCredentialName: (credential: { name?: string }) => credential?.name ?? 'Credential',
    isBoostCredential: () => false,
    SELF_ASSIGNED_SKILLS_BOOST_NAME: 'Self-Assigned Skills',
}));
vi.mock('./sharePrivacy', () => ({
    enterSharePrivacy: vi.fn(),
}));
vi.mock('./CredentialPreviewButton', () => ({
    CredentialPreviewButton: () => null,
    default: () => null,
}));
// Generic share screens isolate the CLR tree, whose real proofs have separate coverage.
vi.mock('../clr-renderer/ClrRenderer', () => ({
    ClrRenderer: (props: unknown) => mocks.clrRenderer(props),
}));
vi.mock('learn-card-base/helpers/share-links', async importOriginal => ({
    ...(await importOriginal<object>()),
    isShareLinkError: () => false,
    decryptSharePayload: (...args: unknown[]) => mocks.decrypt(...args),
    validateShareManifest: (...args: unknown[]) => mocks.validate(...args),
    buildShareLinkUrl: (host: string, id: string, key: string) => `https://${host}/s/${id}#${key}`,
}));
vi.mock('./shareLinkFlow', async importOriginal => {
    const original = await importOriginal<typeof ShareLinkFlow>();
    return {
        ...original,
        verifyCredentialTree: (...args: Parameters<typeof original.verifyCredentialTree>) => {
            mocks.verifyTree(...args);
            return original.verifyCredentialTree(...args);
        },
        prepareShare: (...args: unknown[]) => mocks.prepare(...args),
        prepareShareUpdate: (...args: unknown[]) => mocks.prepareUpdate(...args),
        prepareShareMetadataUpdate: (...args: unknown[]) => mocks.prepareMetadata(...args),
        readShareRecovery: (...args: unknown[]) => mocks.recovery(...args),
    };
});
import { enterSharePrivacy } from './sharePrivacy';
import { Clipboard } from '@capacitor/clipboard';
import ShareLinkCreator from './ShareLinkCreate';

let queryClient: QueryClient;
const ShareLinkCreate = (props: React.ComponentProps<typeof ShareLinkCreator>) => (
    <QueryClientProvider client={queryClient}>
        <ShareLinkCreator {...props} />
    </QueryClientProvider>
);
import ShareLinkViewer from './ShareLinkViewer';
import ShareLinkOwnerPreview from './ShareLinkOwnerPreview';
import { proofLabel } from './ShareLinkPreview';
const credential = { name: 'Community leadership', issuer: { name: 'Learning Collective' } };
beforeEach(() => {
    vi.clearAllMocks();
    queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    mocks.clrRenderer.mockImplementation(() => {
        throw new Error('A generic share fixture must not enter the CLR renderer');
    });
    mocks.history.replace.mockReset();
    mocks.appBaseUrl = 'https://tenant.example';
    mocks.inferredCategory = 'Achievement';
    mocks.route.id = 'AAAAAAAAAAAAAAAAAAAAAA';
    mocks.intersect = undefined;
    mocks.auth.loggedIn = false;
    mocks.account.did = 'did:key:recipient-1';
    mocks.account.switchedDid = undefined;
    mocks.account.walletReady = true;
    sessionStorage.clear();
    mocks.wallet.id.did.mockImplementation(() => mocks.account.did);
    mocks.anonymousWallet.mockResolvedValue(mocks.wallet);
    window.history.replaceState(
        null,
        '',
        '/s/AAAAAAAAAAAAAAAAAAAAAA#AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
    );
    mocks.wallet.index.LearnCloud.getPage.mockResolvedValue({
        records: [{ uri: 'private:one' }],
        hasMore: false,
    });
    mocks.wallet.read.get.mockResolvedValue(credential);
    mocks.prepare.mockImplementation(async (...args: unknown[]) => ({
        input: {
            id: 'AAAAAAAAAAAAAAAAAAAAAA',
            title: 'Learning highlights',
            expiresAt: null,
            ...((args[5] ?? {}) as object),
        },
        key: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        ownerDid: mocks.wallet.id.did(),
        payload: {
            sharer: { displayName: 'Alex', profileId: 'owner' },
            presentation: { verifiableCredential: [credential] },
            selection: [{ credentialIndex: 0 }],
            endorsements: [],
        },
    }));
    mocks.recovery.mockResolvedValue({
        protocol: 'lc-share-recovery/v1',
        shareId: 'AAAAAAAAAAAAAAAAAAAAAA',
        ownerProfileId: 'owner',
        createdAt: '2026-09-20T00:00:00.000Z',
        latest: {
            contentVersion: 1,
            key: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        },
        selection: [{ ref: 'private:one', order: 0 }],
        endorsements: [],
    });
    mocks.prepareUpdate.mockImplementation(async (...args: unknown[]) => ({
        input: {
            id: 'AAAAAAAAAAAAAAAAAAAAAA',
            expectedVersion: 1,
            title: 'Learning highlights',
            ...((args[6] ?? {}) as object),
        },
        key: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        ownerDid: mocks.wallet.id.did(),
        payload: {
            sharer: { displayName: 'Alex', profileId: 'owner' },
            presentation: { verifiableCredential: [credential] },
            selection: [{ credentialIndex: 0 }],
            endorsements: [],
        },
    }));
    mocks.wallet.invoke.createShareLink.mockResolvedValue({
        status: 'completed',
        share: { status: 'active', expiresAt: null },
    });
    mocks.wallet.invoke.updateShareLink.mockResolvedValue({
        status: 'completed',
        share: { status: 'active', expiresAt: null },
    });
    mocks.wallet.invoke.resolveShareLink.mockResolvedValue({
        state: 'active',
        contentVersion: 1,
        selectedCount: 1,
        title: 'Learning highlights',
        sharer: { displayName: 'Alex' },
        expiresAt: null,
    });
    mocks.wallet.invoke.getShareLinkContent.mockResolvedValue({
        id: 'AAAAAAAAAAAAAAAAAAAAAA',
        contentVersion: 1,
        receipt: 'same-receipt',
        envelope: {},
    });
    mocks.wallet.invoke.acknowledgeShareLinkView.mockResolvedValue({ ok: true });
    mocks.wallet.invoke.verifyPresentation.mockResolvedValue({
        checks: ['proof'],
        warnings: [],
        errors: [],
    });
    mocks.wallet.invoke.verifyCredential.mockResolvedValue({
        checks: ['proof'],
        warnings: [],
        errors: [],
    });
    mocks.wallet.invoke.getProfile.mockResolvedValue({ profileId: 'recipient-1' });
    mocks.wallet.invoke.getReceivedPresentations.mockResolvedValue([]);
    mocks.wallet.invoke.getIncomingPresentations.mockResolvedValue([]);
    mocks.wallet.invoke.sendPresentation.mockResolvedValue('lc:network:presentation:one');
    mocks.wallet.invoke.acceptPresentation.mockResolvedValue(true);
    vi.mocked(Clipboard.write).mockResolvedValue(undefined);
    mocks.decrypt.mockResolvedValue({});
    mocks.validate.mockReturnValue({
        ok: true,
        manifest: {
            protocol: 'lc-share/v1',
            shareId: 'AAAAAAAAAAAAAAAAAAAAAA',
            contentVersion: 1,
            createdAt: '2026-09-24T12:00:00.000Z',
            sharer: { displayName: 'Alex', profileId: 'owner' },
            presentation: { verifiableCredential: [credential] },
            selection: [{ credentialIndex: 0 }],
            endorsements: [],
        },
    });
    vi.stubGlobal(
        'IntersectionObserver',
        class {
            constructor(callback: typeof mocks.intersect) {
                mocks.intersect = callback;
            }
            observe() {}
            disconnect() {}
        }
    );
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
        callback();
        return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
});
afterEach(() => {
    cleanup();
    queryClient.clear();
    vi.unstubAllGlobals();
});
const actionableCheckbox = () =>
    waitFor(() => {
        const checkbox = screen.getByRole('checkbox');
        expect(checkbox).toBeEnabled();
        return checkbox;
    });
const chooseAndPreview = async () => {
    render(<ShareLinkCreate onDismiss={() => {}} />);
    fireEvent.click(await actionableCheckbox());
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Learning highlights' } });
    fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
    await screen.findByTestId('share-link-preview');
};
const chooseAndCreate = async () => {
    await chooseAndPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Create private link' }));
};
describe('create screen', () => {
    it('warns before publication and retries endorsements without rebuilding the link', async () => {
        const retry = vi
            .fn()
            .mockRejectedValueOnce(new Error('unavailable'))
            .mockResolvedValue(undefined);
        const prepare = mocks.prepare.getMockImplementation()!;
        mocks.prepare.mockImplementationOnce(async (...args) => ({
            ...(await prepare(...args)),
            retryEndorsements: retry,
        }));
        await chooseAndPreview();
        const warning = /Some item endorsements/;
        expect(screen.getByRole('alert')).toHaveTextContent(warning);
        const retryButton = () => screen.getByRole('button', { name: 'Try again' });
        fireEvent.click(retryButton());
        await screen.findByRole('button', { name: 'Try again' });
        expect(screen.getByRole('alert')).toHaveTextContent(warning);
        fireEvent.click(retryButton());
        await waitFor(() => expect(screen.queryByText(warning)).toBeNull());
        expect(retry).toHaveBeenCalledTimes(2);
        expect(mocks.prepare).toHaveBeenCalledOnce();
        expect(mocks.wallet.invoke.createShareLink).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Create private link' }));
        await screen.findByLabelText('Private link');
        expect(mocks.wallet.invoke.createShareLink).toHaveBeenCalledOnce();
    });
    it('preselects the credential from the detail share action', async () => {
        render(<ShareLinkCreate initialSelectedUri="private:one" onDismiss={() => {}} />);
        expect(await actionableCheckbox()).toBeChecked();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
    });
    it('keeps a hidden-category initial selection visible so it can be unselected', async () => {
        mocks.wallet.index.LearnCloud.getPage.mockResolvedValue({
            records: [
                { uri: 'private:resume', title: 'Published resume', category: 'Resume' },
                { uri: 'private:other-resume', title: 'Other resume', category: 'Resume' },
                { uri: 'private:badge', title: 'Badge', category: 'Social Badge' },
            ],
            hasMore: false,
        });
        render(<ShareLinkCreate initialSelectedUri="private:resume" onDismiss={() => {}} />);
        await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2));
        const [pinned] = screen.getAllByRole('checkbox');
        expect(pinned).toBeChecked();
        await waitFor(() => expect(pinned).toBeEnabled());
        fireEvent.click(pinned);
        expect(pinned).not.toBeChecked();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    });

    it.each(['Achievement', undefined])(
        'keeps the picker category in the signed preview with index category %s',
        async category => {
            const { prepareShare } = await vi.importActual<typeof ShareLinkFlow>('./shareLinkFlow');
            mocks.prepare.mockImplementation(prepareShare);
            mocks.inferredCategory = 'Social Badge';
            const badge = {
                ...credential,
                '@context': ['https://www.w3.org/2018/credentials/v1'],
                type: ['VerifiableCredential'],
                issuer: 'did:example:issuer',
                credentialSubject: {
                    id: 'did:example:owner',
                    achievement: { achievementType: 'Badge' },
                },
                proof: {
                    type: 'Ed25519Signature2020',
                    created: '2026-10-22T00:00:00Z',
                    proofPurpose: 'assertionMethod',
                    verificationMethod: 'did:example:issuer#key',
                    proofValue: 'fixture',
                },
            };
            mocks.wallet.read.get.mockResolvedValue(badge);
            mocks.wallet.index.LearnCloud.get.mockResolvedValue([]);
            mocks.wallet.invoke.issuePresentation.mockImplementation(async presentation => ({
                ...presentation,
                proof: { ...badge.proof, proofPurpose: 'authentication' },
            }));
            mocks.wallet.invoke.createDagJwe.mockResolvedValue({
                protected: 'e30',
                iv: 'a',
                ciphertext: 'b',
                tag: 'c',
            });
            mocks.wallet.index.LearnCloud.getPage.mockResolvedValue({
                records: [{ uri: 'private:one', category }],
                hasMore: false,
            });
            render(<ShareLinkCreate onDismiss={() => {}} />);
            const checkbox = await actionableCheckbox();
            const expectedCategory = category ?? 'Social Badge';
            expect(await screen.findByText(expectedCategory, { exact: true })).toBeVisible();
            fireEvent.click(checkbox);
            fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
            fireEvent.change(screen.getByLabelText('Title'), {
                target: { value: 'Learning highlights' },
            });
            fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
            const preview = await screen.findByTestId('share-link-preview');
            expect(
                await within(preview).findByText(expectedCategory, { exact: true })
            ).toBeVisible();
        }
    );

    it('keeps Continue disabled without a selection', async () => {
        render(<ShareLinkCreate onDismiss={() => {}} />);
        await screen.findByRole('checkbox');
        expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    });
    it('masks the creator without changing session privacy on open or close', async () => {
        const view = render(<ShareLinkCreate onDismiss={() => {}} />);
        await screen.findByRole('checkbox');
        expect(view.container.querySelector('.sentry-block.ph-no-capture')).toBeTruthy();
        view.unmount();
        expect(enterSharePrivacy).not.toHaveBeenCalled();
    });
    it.each([
        ['7 days', 7],
        ['30 days', 30],
        ['1 year', 365],
        ['Never', null],
    ])('prepares the selected %s expiry before publishing', async (label, days) => {
        render(<ShareLinkCreate onDismiss={() => {}} />);
        fireEvent.click(await actionableCheckbox());
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Highlights' } });
        fireEvent.click(screen.getByRole('radio', { name: String(label) }));
        const before = Date.now();
        fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
        await screen.findByTestId('share-link-preview');
        const expiry = mocks.prepare.mock.calls[0][4];
        if (days === null) expect(expiry).toBeNull();
        else {
            expect(Date.parse(expiry)).toBeGreaterThanOrEqual(before + Number(days) * 86400000);
            expect(Date.parse(expiry)).toBeLessThanOrEqual(Date.now() + Number(days) * 86400000);
        }
        expect(mocks.wallet.invoke.createShareLink).not.toHaveBeenCalled();
    });
    it('renders a QR encoding the entire completed link, including its key', async () => {
        await chooseAndCreate();
        const qr = await screen.findByRole('img', { name: 'Private link QR code' });
        const link = screen.getByLabelText('Private link') as HTMLInputElement;
        expect(link.value).toBe(
            'https://tenant.example/s/AAAAAAAAAAAAAAAAAAAAAA#AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
        );
        const expected = render(
            <QRCodeSVG value={link.value} size={224} level="M" includeMargin />
        );
        expect(qr.querySelectorAll('path')[1].getAttribute('d')).toBe(
            expected.container.querySelectorAll('path')[1].getAttribute('d')
        );
    });
    it('keeps passcode and view notifications off until the owner opts in on review', async () => {
        render(<ShareLinkCreate onDismiss={() => {}} />);
        fireEvent.click(await actionableCheckbox());
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        fireEvent.change(screen.getByLabelText('Title'), {
            target: { value: 'Learning highlights' },
        });

        const passcodeSwitch = screen.getByRole('switch', { name: /Require a passcode/ });
        const notificationSwitch = screen.getByRole('switch', {
            name: /Notify me when viewed/,
        });
        expect(passcodeSwitch).not.toBeChecked();
        expect(notificationSwitch).not.toBeChecked();
        expect(passcodeSwitch.firstElementChild?.className).toContain('left-0.5');
        expect(passcodeSwitch.firstElementChild?.className).toContain('translate-x-0');
        expect(notificationSwitch.firstElementChild?.className).toContain('left-0.5');
        expect(notificationSwitch.firstElementChild?.className).toContain('translate-x-0');

        fireEvent.click(passcodeSwitch);
        expect(passcodeSwitch).toBeChecked();
        expect(passcodeSwitch.firstElementChild?.className).toContain('translate-x-5');
        fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), {
            target: { value: '24682468' },
        });
        fireEvent.click(notificationSwitch);
        expect(notificationSwitch).toBeChecked();
        expect(notificationSwitch.firstElementChild?.className).toContain('translate-x-5');
        fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
        await screen.findByTestId('share-link-preview');
        fireEvent.click(screen.getByRole('button', { name: 'Create private link' }));

        await screen.findByText('Your link is ready');
        expect(mocks.wallet.invoke.createShareLink).toHaveBeenCalledWith(
            expect.objectContaining({ passcode: '24682468', notifyOnView: true })
        );
        const published = mocks.wallet.invoke.createShareLink.mock.calls[0][0];
        expect(JSON.stringify(published)).not.toContain('#24682468');
    });
    it('reuses encrypted input after a lost response', async () => {
        mocks.wallet.invoke.createShareLink.mockRejectedValueOnce(new Error('lost response'));
        await chooseAndCreate();
        await screen.findByRole('alert');
        expect(screen.getByRole('button', { name: /Edit/ })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Create private link' }));
        await screen.findByText('Your link is ready');
        expect(mocks.prepare).toHaveBeenCalledTimes(1);
        const calls = mocks.wallet.invoke.createShareLink.mock.calls;
        expect(calls[0][0]).toBe(calls[1][0]);
    });
    it('does not expose a pending link and retries its operation', async () => {
        mocks.wallet.invoke.createShareLink.mockResolvedValueOnce({
            status: 'pending',
            id: 'share',
            operationId: 'operation',
        });
        mocks.wallet.invoke.retryShareLinkOperation.mockResolvedValue({
            status: 'found',
            share: { status: 'active', expiresAt: null },
        });
        await chooseAndCreate();
        await screen.findByText(/Your link is still being prepared/);
        expect(screen.getByRole('button', { name: /Edit/ })).toBeDisabled();
        expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
        expect(screen.queryByRole('img', { name: 'Private link QR code' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
        await screen.findByText('Your link is ready');
        expect(mocks.wallet.invoke.retryShareLinkOperation).toHaveBeenCalledWith({
            id: 'share',
            operationId: 'operation',
        });
        expect(mocks.wallet.invoke.createShareLink).toHaveBeenCalledTimes(1);
    });
    it('recovers a not_found retry by replaying the original prepared create input', async () => {
        mocks.wallet.invoke.createShareLink
            .mockResolvedValueOnce({ status: 'pending', id: 'share', operationId: 'operation' })
            .mockResolvedValueOnce({
                status: 'completed',
                share: { status: 'active', expiresAt: null },
            });
        mocks.wallet.invoke.retryShareLinkOperation.mockResolvedValue({
            status: 'not_found',
            id: 'share',
        });
        await chooseAndCreate();
        await screen.findByText(/Your link is still being prepared/);
        fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
        await screen.findByText('Your link is ready');
        expect(mocks.wallet.invoke.createShareLink).toHaveBeenCalledTimes(2);
        const calls = mocks.wallet.invoke.createShareLink.mock.calls;
        expect(calls[0][0]).toBe(calls[1][0]);
    });
    it('surfaces a paused pending operation as a terminal error after not_found', async () => {
        mocks.wallet.invoke.createShareLink
            .mockResolvedValueOnce({ status: 'pending', id: 'share', operationId: 'operation' })
            .mockRejectedValueOnce(new Error('reservation lost'));
        mocks.wallet.invoke.retryShareLinkOperation.mockResolvedValue({
            status: 'not_found',
            id: 'share',
        });
        await chooseAndCreate();
        await screen.findByText(/Your link is still being prepared/);
        fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
        await screen.findByRole('alert');
        expect(screen.queryByText('Your link is ready')).toBeNull();
    });
    it('does not publish when the derived identity changed', async () => {
        await chooseAndPreview();
        mocks.wallet.id.did.mockReturnValue('other');
        fireEvent.click(screen.getByRole('button', { name: 'Create private link' }));
        await screen.findByRole('alert');
        expect(mocks.wallet.invoke.createShareLink).toHaveBeenCalledTimes(0);
    });
    it('creates a directly usable HTTP localhost link in development', async () => {
        mocks.appBaseUrl = 'http://localhost:3000';
        await chooseAndCreate();
        const link = (await screen.findByLabelText('Private link')) as HTMLInputElement;
        expect(link.value).toBe(
            'http://localhost:3000/s/AAAAAAAAAAAAAAAAAAAAAA#AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
        );
        expect(screen.getByRole('img', { name: 'Private link QR code' })).toBeTruthy();
    });
    it('refuses a non-https base before creating any server state', async () => {
        mocks.appBaseUrl = 'http://tenant.example';
        render(<ShareLinkCreate onDismiss={() => {}} />);
        fireEvent.click(await actionableCheckbox());
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        fireEvent.change(screen.getByLabelText('Title'), {
            target: { value: 'Learning highlights' },
        });
        fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
        await screen.findByRole('alert');
        expect(screen.queryByTestId('share-link-preview')).toBeNull();
        expect(mocks.wallet.invoke.createShareLink).not.toHaveBeenCalled();
    });
    it('shows the actual prepared payload in the recipient preview', async () => {
        render(<ShareLinkCreate onDismiss={() => {}} />);
        fireEvent.click(await actionableCheckbox());
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        fireEvent.change(screen.getByLabelText('Title'), {
            target: { value: 'Learning highlights' },
        });
        fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
        await screen.findByTestId('share-link-preview');
        expect(screen.getByText('Community leadership')).toBeTruthy();
        expect(screen.getByText('Shared by Alex')).toBeTruthy();
        expect(screen.queryByText('Signature verified')).toBeNull();
        expect(mocks.wallet.invoke.createShareLink).not.toHaveBeenCalled();
    });
    it('regenerates the draft after returning to edit before publishing', async () => {
        render(<ShareLinkCreate onDismiss={() => {}} />);
        fireEvent.click(await actionableCheckbox());
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'First' } });
        fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
        await screen.findByTestId('share-link-preview');
        fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
        fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Second' } });
        fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
        await screen.findByTestId('share-link-preview');
        expect(mocks.prepare).toHaveBeenCalledTimes(2);
        expect(mocks.wallet.invoke.createShareLink).not.toHaveBeenCalled();
    });
    it('blocks edits until the existing selection is recovered, then preserves it', async () => {
        mocks.recovery.mockRejectedValueOnce(new Error('Temporary recovery failure'));
        mocks.wallet.index.LearnCloud.getPage.mockResolvedValue({
            records: [
                { uri: 'private:one', title: 'Previously shared credential' },
                { uri: 'private:new', title: 'New credential' },
            ],
            hasMore: false,
        });
        render(
            <ShareLinkCreate
                onDismiss={() => {}}
                editShare={
                    { id: 'AAAAAAAAAAAAAAAAAAAAAA', title: 'Learning highlights' } as ShareLink
                }
            />
        );

        expect(await screen.findByRole('alert')).toBeVisible();
        expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
        expect(mocks.prepareUpdate).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Try again', exact: true }));
        await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2));
        const [original, additional] = screen.getAllByRole('checkbox');
        expect(original).toBeChecked();
        await waitFor(() => expect(additional).toBeEnabled());
        fireEvent.click(additional);
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
        await screen.findByTestId('share-link-preview');
        expect(mocks.prepareUpdate.mock.calls[0]?.[3]).toEqual(['private:one', 'private:new']);
    });

    it('replaces an existing link at the same URL instead of creating another one', async () => {
        const prepare = mocks.prepareUpdate.getMockImplementation()!;
        mocks.prepareUpdate.mockImplementationOnce(async (...args) => ({
            ...(await prepare(...args)),
            retryEndorsements: vi.fn(),
        }));
        render(
            <ShareLinkCreate
                onDismiss={() => {}}
                editShare={
                    {
                        id: 'AAAAAAAAAAAAAAAAAAAAAA',
                        title: 'Learning highlights',
                        note: 'Original note',
                        selectedCount: 1,
                        version: 1,
                        contentVersion: 1,
                        status: 'active',
                        contentState: 'finalized',
                        createdAt: '2026-09-20T00:00:00.000Z',
                        updatedAt: '2026-09-21T00:00:00.000Z',
                        expiresAt: null,
                        stoppedAt: null,
                        lastViewedAt: null,
                        passcodeProtected: true,
                        notifyOnView: true,
                        minorPolicy: {
                            isMinor: false,
                            policyResolved: true,
                            defaultExpiryDays: 365,
                            viewCountingEnabled: true,
                        },
                    } as ShareLink
                }
            />
        );
        expect(await actionableCheckbox()).toBeChecked();
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

        const passcodeSwitch = screen.getByRole('switch', { name: /Require a passcode/ });
        const notificationSwitch = screen.getByRole('switch', {
            name: /Notify me when viewed/,
        });
        expect(passcodeSwitch).toBeChecked();
        expect(notificationSwitch).toBeChecked();
        fireEvent.change(screen.getByPlaceholderText('Leave blank to keep current passcode'), {
            target: { value: '86428642' },
        });
        expect(screen.getByText(/current passcode can't be shown/)).toBeTruthy();
        const passcodeInput = screen.getByPlaceholderText('Leave blank to keep current passcode');
        expect(passcodeInput).toHaveAttribute('type', 'password');
        fireEvent.click(screen.getByRole('button', { name: 'Show passcode' }));
        expect(passcodeInput).toHaveAttribute('type', 'text');
        expect(screen.getByRole('button', { name: 'Hide passcode' })).toHaveAttribute(
            'aria-pressed',
            'true'
        );
        fireEvent.click(screen.getByRole('button', { name: 'Hide passcode' }));
        expect(passcodeInput).toHaveAttribute('type', 'password');
        fireEvent.click(notificationSwitch);
        fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
        await screen.findByTestId('share-link-preview');
        expect(screen.getByRole('alert')).toHaveTextContent(/Some item endorsements/);
        fireEvent.click(screen.getByRole('button', { name: 'Update private link' }));
        await screen.findByText('Your link is updated');
        expect(mocks.wallet.invoke.updateShareLink).toHaveBeenCalledWith(
            expect.objectContaining({
                id: 'AAAAAAAAAAAAAAAAAAAAAA',
                expectedVersion: 1,
                passcode: '86428642',
                notifyOnView: false,
            })
        );
        expect(mocks.wallet.invoke.createShareLink).not.toHaveBeenCalled();
        expect((screen.getByLabelText('Private link') as HTMLInputElement).value).toBe(
            'https://tenant.example/s/AAAAAAAAAAAAAAAAAAAAAA#AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
        );
    });
});
describe('managed resume publication boundary', () => {
    it('directs protected resume copies to Resume Builder without committing a generic link', async () => {
        mocks.prepare.mockRejectedValue(new Error('managed-resume'));
        render(<ShareLinkCreate onDismiss={() => {}} />);
        fireEvent.click(await actionableCheckbox());
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Resume copy' } });
        fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
        await screen.findByText('Use Resume Builder to publish this resume.');
        expect(mocks.wallet.invoke.createShareLink).not.toHaveBeenCalled();
        expect(mocks.wallet.invoke.updateShareLink).not.toHaveBeenCalled();
        expect(
            screen.queryByRole('button', { name: 'Create private link' })
        ).not.toBeInTheDocument();
    });
});
describe('managed resume Shared settings', () => {
    it('updates only metadata and keeps the protected attachment version and selection', async () => {
        const editShare = {
            id: 'AAAAAAAAAAAAAAAAAAAAAA',
            title: 'Resume',
            note: 'Original',
            selectedCount: 1,
            version: 3,
            contentVersion: 2,
            status: 'active',
            contentState: 'finalized',
            attachmentId: '3fb368b0-6cfb-4de5-838a-0bdb53c441bd',
            attachmentChunkCount: 3,
            passcodeProtected: true,
            notifyOnView: false,
            expiresAt: null,
        } as ShareLink;
        const originalPayload = {
            protocol: 'lc-share/v1',
            shareId: editShare.id,
            contentVersion: 2,
            sharer: { displayName: 'Owner', profileId: 'owner' },
            presentation: { verifiableCredential: [credential] },
            selection: [{ credentialIndex: 0 }],
            endorsements: [],
        };
        mocks.prepareMetadata.mockImplementation(
            async (_wallet, share, _recovery, title, note, protection) => ({
                input: {
                    id: share.id,
                    expectedVersion: share.version,
                    title,
                    note,
                    clientRequestId: 'fbf0b4dc-33aa-42e4-8c7f-5d1c0d97dc88',
                    ...protection,
                },
                key: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
                ownerDid: mocks.wallet.id.did(),
                payload: originalPayload,
            })
        );
        render(<ShareLinkCreate editShare={editShare} onDismiss={() => {}} />);
        await screen.findByText('Edit resume content in Resume Builder.');
        await waitFor(() => expect(screen.getByRole('button', { name: /Preview/ })).toBeEnabled());
        expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Back/ })).not.toBeInTheDocument();
        expect(mocks.wallet.index.LearnCloud.getPage).not.toHaveBeenCalled();
        expect(mocks.wallet.read.get).not.toHaveBeenCalled();
        fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Updated resume' } });
        fireEvent.change(screen.getByPlaceholderText('Leave blank to keep current passcode'), {
            target: { value: '12345678' },
        });
        fireEvent.click(screen.getByRole('switch', { name: /Notify me when viewed/ }));
        fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
        await screen.findByTestId('share-link-preview');
        expect(mocks.prepareMetadata).toHaveBeenCalledOnce();
        expect(mocks.prepareUpdate).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Update private link' }));
        await screen.findByText('Your link is updated');
        const input = mocks.wallet.invoke.updateShareLink.mock.calls[0][0];
        expect(input).toMatchObject({
            id: editShare.id,
            expectedVersion: 3,
            title: 'Updated resume',
            passcode: '12345678',
            notifyOnView: true,
        });
        for (const contentField of [
            'contentVersion',
            'selectedCount',
            'envelope',
            'ownerEncryptedRecovery',
            'attachment',
        ])
            expect(input).not.toHaveProperty(contentField);
        expect(mocks.wallet.invoke.createShareLink).not.toHaveBeenCalled();
        await expect(mocks.prepareMetadata.mock.results[0].value).resolves.toHaveProperty(
            'payload',
            originalPayload
        );
    });
});
describe('recipient screen', () => {
    beforeEach(() => {
        mocks.wallet.read.get.mockResolvedValue({ verifiableCredential: [credential] });
    });
    it.each([false, true])('scopes a signed CLR grant to its envelope (bound: %s)', async bound => {
        const iv = 'BBBBBBBBBBBBBBBB';
        const linkKey = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
        mocks.wallet.invoke.getShareLinkContent.mockResolvedValue({
            id: mocks.route.id,
            contentVersion: 1,
            receipt: 'same-receipt',
            envelope: { iv },
            clrEndorsementsBound: bound || undefined,
        });
        const inner = clrMilitaryComprehensiveRecord.credential;
        const wrapped = {
            type: ['VerifiableCredential', 'CertifiedBoostCredential'],
            name: 'Shared wrapper',
            boostCredential: inner,
            proof: { type: 'Ed25519Signature2020', proofValue: 'wrapper-signature' },
        };
        const endorsement = {
            name: 'Public endorsement',
            proof: { type: 'Ed25519Signature2020', proofValue: 'endorsement-signature' },
        };
        mocks.clrRenderer.mockReturnValue(<div>CLR transcript surface</div>);
        mocks.validate.mockReturnValueOnce({
            ok: true,
            manifest: {
                contentVersion: 1,
                presentation: { verifiableCredential: [endorsement, wrapped] },
                selection: [{ credentialIndex: 1 }],
                endorsements: [{ credentialIndex: 0, targetCredentialIndex: 1 }],
            },
        });
        render(<ShareLinkViewer />);

        expect(await screen.findByText('CLR transcript surface')).toBeInTheDocument();
        expect(mocks.clrRenderer).toHaveBeenCalledWith(
            expect.objectContaining({
                boost: inner,
                model: expect.any(Object),
                endorsementView: {
                    kind: 'shared',
                    access: expect.objectContaining({
                        share: {
                            kind: 'managed',
                            id: mocks.route.id,
                            contentVersion: 1,
                            ...(bound && { envelopeIv: iv }),
                        },
                        linkSecret: bound ? `${linkKey}:${iv}` : linkKey,
                    }),
                },
            })
        );
        await waitFor(() =>
            expect(mocks.verifyTree).toHaveBeenCalledWith(
                expect.anything(),
                inner,
                expect.anything(),
                expect.any(Function),
                // The original signed wrapper is still part of the credential check.
                expect.objectContaining({ credential: wrapped })
            )
        );
        const endorsementElement = await screen.findByText('Public endorsement');
        await waitFor(() =>
            expect(
                within(endorsementElement.parentElement!).getByText(proofLabel('verified'))
            ).toBeInTheDocument()
        );
        expect(document.querySelector('pre')?.textContent).toBe(JSON.stringify(wrapped, null, 2));
        expect(screen.queryByRole('heading', { name: 'Shared wrapper' })).toBeNull();
        expect(enterSharePrivacy).toHaveBeenCalled();
    });
    it('shows a neutral retry state when passcode verification is unavailable', async () => {
        mocks.wallet.invoke.resolveShareLink.mockResolvedValue({ state: 'try_later' });
        render(<ShareLinkViewer />);
        await screen.findByText('Please wait a moment');
        expect(
            screen.getByText("We couldn't check the passcode right now. Try again shortly.")
        ).toBeInTheDocument();
        expect(
            screen.queryByText('That passcode did not work. Check it and try again.')
        ).toBeNull();
        expect(mocks.wallet.invoke.getShareLinkContent).not.toHaveBeenCalled();
    });
    it('prompts for a protected share and sends the passcode only when unlocking', async () => {
        mocks.wallet.invoke.resolveShareLink.mockImplementation(
            async (_id: string, passcode?: string) =>
                passcode === '2468'
                    ? {
                          state: 'active',
                          contentVersion: 1,
                          selectedCount: 1,
                          title: 'Learning highlights',
                          sharer: { displayName: 'Alex' },
                          expiresAt: null,
                      }
                    : { state: 'passcode_required' }
        );
        render(<ShareLinkViewer />);

        await screen.findByText('Enter the passcode');
        expect(mocks.wallet.invoke.getShareLinkContent).not.toHaveBeenCalled();
        fireEvent.change(screen.getByLabelText('Passcode'), { target: { value: '2468' } });
        fireEvent.click(screen.getByRole('button', { name: 'Open credentials' }));

        await screen.findByText('Community leadership');
        expect(mocks.wallet.invoke.resolveShareLink).toHaveBeenLastCalledWith(
            'AAAAAAAAAAAAAAAAAAAAAA',
            '2468'
        );
        expect(mocks.wallet.invoke.getShareLinkContent).toHaveBeenCalledWith(
            'AAAAAAAAAAAAAAAAAAAAAA',
            '2468'
        );
        expect(window.location.href).not.toContain('2468');
    });
    it('waits for the signed-in account to restore before showing the passcode form', async () => {
        mocks.auth.loggedIn = true;
        mocks.account.walletReady = false;
        mocks.wallet.invoke.resolveShareLink.mockImplementation(
            async (_id: string, passcode?: string) =>
                passcode === '2468'
                    ? {
                          state: 'active',
                          contentVersion: 1,
                          selectedCount: 1,
                          title: 'Learning highlights',
                          sharer: { displayName: 'Alex' },
                          expiresAt: null,
                      }
                    : { state: 'passcode_required' }
        );
        const view = render(<ShareLinkViewer />);
        await act(async () => {});
        expect(screen.queryByLabelText('Passcode')).toBeNull();
        expect(screen.getByRole('status')).toBeVisible();

        mocks.account.walletReady = true;
        view.rerender(<ShareLinkViewer />);
        fireEvent.change(await screen.findByLabelText('Passcode'), {
            target: { value: '2468' },
        });
        view.rerender(<ShareLinkViewer />);
        expect(screen.getByLabelText('Passcode')).toHaveValue('2468');
        fireEvent.click(screen.getByRole('button', { name: 'Open credentials' }));
        await screen.findByText('Community leadership');
    });

    it('saves the signed presentation through send and accept for a logged-in recipient', async () => {
        mocks.auth.loggedIn = true;
        render(<ShareLinkViewer />);
        await screen.findByText('Community leadership');

        fireEvent.click(screen.getByRole('button', { name: 'Save collection' }));

        await screen.findByRole('button', { name: 'View saved collections' });
        expect(screen.getByRole('status')).toBeVisible();
        expect(mocks.wallet.invoke.sendPresentation).toHaveBeenCalledWith(
            'recipient-1',
            expect.objectContaining({ verifiableCredential: [credential] }),
            {
                type: 'learncard.share-link.v1',
                shareId: 'AAAAAAAAAAAAAAAAAAAAAA',
                title: 'Learning highlights',
                sharer: { displayName: 'Alex', profileId: 'owner' },
            },
            true
        );
        expect(mocks.wallet.invoke.acceptPresentation).toHaveBeenCalledWith(
            'lc:network:presentation:one'
        );
    });

    it('does not expose saved destination before acceptance and allows retry after rejection', async () => {
        mocks.auth.loggedIn = true;
        let rejectAcceptance!: (error: Error) => void;
        mocks.wallet.invoke.acceptPresentation.mockImplementationOnce(
            () =>
                new Promise((_, reject) => {
                    rejectAcceptance = reject;
                })
        );
        render(<ShareLinkViewer />);
        await screen.findByText('Community leadership');

        fireEvent.click(screen.getByRole('button', { name: 'Save collection' }));
        await waitFor(() => expect(mocks.wallet.invoke.acceptPresentation).toHaveBeenCalled());
        expect(screen.getByRole('button', { name: 'Saving collection…' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'View saved collections' })).toBeNull();

        rejectAcceptance(new Error('accept rejected'));
        const error = await screen.findByRole('alert');
        expect(error).toBeVisible();
        expect(error).not.toHaveTextContent('accept rejected');
        expect(screen.queryByRole('button', { name: 'View saved collections' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Save collection' })).toBeEnabled();
    });

    it.each(['new', 'pending'])(
        'keeps a %s save retryable when acceptance returns false without duplicating it',
        async initialState => {
            mocks.auth.loggedIn = true;
            const pending = {
                uri: 'lc:network:presentation:one',
                from: 'recipient-1',
                to: 'recipient-1',
                sent: '2026-09-24T12:00:00.000Z',
                metadata: {
                    type: 'learncard.share-link.v1',
                    shareId: 'AAAAAAAAAAAAAAAAAAAAAA',
                    title: 'Learning highlights',
                    sharer: { displayName: 'Alex', profileId: 'owner' },
                },
            };
            if (initialState === 'pending')
                mocks.wallet.invoke.getIncomingPresentations.mockResolvedValue([pending]);
            mocks.wallet.invoke.acceptPresentation.mockResolvedValueOnce(false);
            render(<ShareLinkViewer />);
            await screen.findByText('Community leadership');

            fireEvent.click(screen.getByRole('button', { name: 'Save collection' }));
            expect(await screen.findByRole('alert')).toBeVisible();
            expect(screen.queryByRole('button', { name: 'View saved collections' })).toBeNull();
            expect(screen.getByRole('button', { name: 'Save collection' })).toBeEnabled();

            mocks.wallet.invoke.getIncomingPresentations.mockResolvedValue([pending]);
            fireEvent.click(screen.getByRole('button', { name: 'Save collection' }));
            expect(
                await screen.findByRole('button', { name: 'View saved collections' })
            ).toBeVisible();
            expect(mocks.wallet.invoke.sendPresentation).toHaveBeenCalledTimes(
                initialState === 'new' ? 1 : 0
            );
            expect(mocks.wallet.invoke.acceptPresentation).toHaveBeenCalledTimes(2);
        }
    );

    it('shows an existing saved share without creating a duplicate presentation', async () => {
        mocks.auth.loggedIn = true;
        mocks.wallet.invoke.getReceivedPresentations.mockResolvedValue([
            {
                uri: 'lc:network:presentation:existing',
                from: 'recipient-1',
                to: 'recipient-1',
                sent: '2026-09-24T12:00:00.000Z',
                received: '2026-09-24T12:00:01.000Z',
                metadata: {
                    type: 'learncard.share-link.v1',
                    shareId: 'AAAAAAAAAAAAAAAAAAAAAA',
                    title: 'Learning highlights',
                    sharer: { displayName: 'Alex', profileId: 'owner' },
                },
            },
        ]);

        render(<ShareLinkViewer />);

        await screen.findByRole('button', { name: 'View saved collections' });
        expect(mocks.wallet.invoke.sendPresentation).not.toHaveBeenCalled();
        expect(mocks.wallet.invoke.acceptPresentation).not.toHaveBeenCalled();
    });

    it('does not call changed contents saved just because an earlier collection used the same link', async () => {
        mocks.auth.loggedIn = true;
        mocks.wallet.invoke.getReceivedPresentations.mockResolvedValue([
            {
                uri: 'lc:network:presentation:earlier',
                from: 'recipient-1',
                to: 'recipient-1',
                sent: '2026-09-24T12:00:00.000Z',
                metadata: {
                    type: 'learncard.share-link.v1',
                    shareId: mocks.route.id,
                    title: 'Earlier selection',
                    sharer: { displayName: 'Alex', profileId: 'owner' },
                },
            },
        ]);
        mocks.wallet.read.get.mockResolvedValue({
            verifiableCredential: [{ ...credential, name: 'Earlier credential' }],
        });
        render(<ShareLinkViewer />);
        await screen.findByText('Community leadership');
        await waitFor(() =>
            expect(mocks.wallet.invoke.getReceivedPresentations).toHaveBeenCalled()
        );
        await act(async () => {});
        expect(screen.getByRole('button', { name: 'Save collection' })).toBeEnabled();
        expect(screen.queryByRole('button', { name: 'View saved collections' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Save collection' }));
        await screen.findByRole('button', { name: 'View saved collections' });
        expect(mocks.wallet.invoke.sendPresentation).toHaveBeenCalledWith(
            'recipient-1',
            expect.objectContaining({ verifiableCredential: [credential] }),
            expect.objectContaining({ shareId: mocks.route.id }),
            true
        );
    });

    it('does not retain a saved state when the active account changes on the same link', async () => {
        mocks.auth.loggedIn = true;
        const view = render(<ShareLinkViewer />);
        await screen.findByText('Community leadership');
        fireEvent.click(screen.getByRole('button', { name: 'Save collection' }));
        await screen.findByRole('button', { name: 'View saved collections' });

        mocks.account.did = 'did:key:recipient-2';
        mocks.wallet.invoke.getProfile.mockResolvedValue({ profileId: 'recipient-2' });
        view.rerender(<ShareLinkViewer />);

        await screen.findByRole('button', { name: 'Save collection' });
        expect(screen.queryByRole('button', { name: 'View saved collections' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Save collection' }));
        await screen.findByRole('button', { name: 'View saved collections' });
        expect(mocks.wallet.invoke.sendPresentation).toHaveBeenLastCalledWith(
            'recipient-2',
            expect.objectContaining({ verifiableCredential: [credential] }),
            expect.objectContaining({ shareId: mocks.route.id }),
            true
        );
    });

    it('keeps a distinct collection from the same sender saveable through link navigation', async () => {
        mocks.auth.loggedIn = true;
        const firstId = mocks.route.id;
        const saved = {
            uri: 'lc:network:presentation:existing',
            from: 'recipient-1',
            to: 'recipient-1',
            sent: '2026-09-24T12:00:00.000Z',
            metadata: {
                type: 'learncard.share-link.v1',
                shareId: firstId,
                title: 'Learning highlights',
                sharer: { displayName: 'Alex', profileId: 'owner' },
            },
        };
        mocks.wallet.invoke.getReceivedPresentations.mockResolvedValue([saved]);
        const view = render(<ShareLinkViewer />);
        await screen.findByRole('button', { name: 'View saved collections' });

        const nextId = `B${'A'.repeat(21)}`;
        mocks.route.id = nextId;
        mocks.wallet.invoke.getShareLinkContent.mockResolvedValue({
            id: nextId,
            contentVersion: 1,
            receipt: 'second',
            envelope: {},
        });
        mocks.validate.mockReturnValue({
            ok: true,
            manifest: {
                shareId: nextId,
                contentVersion: 1,
                sharer: { displayName: 'Alex', profileId: 'owner' },
                presentation: { verifiableCredential: [credential] },
                selection: [{ credentialIndex: 0 }],
                endorsements: [],
            },
        });
        window.history.replaceState(null, '', `/s/${nextId}#${'A'.repeat(43)}`);
        view.rerender(<ShareLinkViewer />);
        await screen.findByRole('button', { name: 'Save collection' });
        expect(screen.queryByRole('button', { name: 'View saved collections' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Save collection' }));
        await screen.findByRole('button', { name: 'View saved collections' });
        expect(mocks.wallet.invoke.sendPresentation).toHaveBeenLastCalledWith(
            'recipient-1',
            expect.any(Object),
            expect.objectContaining({ shareId: nextId }),
            true
        );
    });

    it('resumes an interrupted save instead of sending the presentation again', async () => {
        mocks.auth.loggedIn = true;
        mocks.wallet.invoke.getIncomingPresentations.mockResolvedValue([
            {
                uri: 'lc:network:presentation:pending',
                from: 'recipient-1',
                to: 'recipient-1',
                sent: '2026-09-24T12:00:00.000Z',
                metadata: {
                    type: 'learncard.share-link.v1',
                    shareId: 'AAAAAAAAAAAAAAAAAAAAAA',
                    title: 'Learning highlights',
                    sharer: { displayName: 'Alex', profileId: 'owner' },
                },
            },
        ]);
        render(<ShareLinkViewer />);
        await screen.findByText('Community leadership');

        fireEvent.click(screen.getByRole('button', { name: 'Save collection' }));

        await screen.findByRole('button', { name: 'View saved collections' });
        expect(mocks.wallet.invoke.acceptPresentation).toHaveBeenCalledWith(
            'lc:network:presentation:pending'
        );
        expect(mocks.wallet.invoke.sendPresentation).not.toHaveBeenCalled();
    });

    it('preserves the complete share through sign-in when the recipient is logged out', async () => {
        render(<ShareLinkViewer />);
        await screen.findByText('Community leadership');

        fireEvent.click(screen.getByRole('button', { name: 'Sign in to save' }));
        expect(mocks.history.push).toHaveBeenCalledWith('/login');
        expect(mocks.redirect.authRedirect).toHaveBeenCalledWith('/s/AAAAAAAAAAAAAAAAAAAAAA');
        expect(JSON.stringify(mocks.history.push.mock.calls)).not.toContain('A'.repeat(43));
        expect(JSON.stringify(mocks.redirect.authRedirect.mock.calls)).not.toContain(
            'A'.repeat(43)
        );
        // Node 25 exposes an unusable localStorage shim without --localstorage-file.
        if (typeof localStorage.getItem === 'function')
            expect(localStorage.getItem('redirectStore') ?? '').not.toContain('A'.repeat(43));
        expect(sessionStorage.getItem('learncard:share-link:private-return')).toContain(
            'A'.repeat(43)
        );
        expect(sessionStorage.getItem('learncard:share-link:save-after-sign-in')).toBe(
            'AAAAAAAAAAAAAAAAAAAAAA'
        );
    });

    it('restores the fragment in the tab after login and resumes the pending save', async () => {
        const key = 'A'.repeat(43);
        sessionStorage.setItem('learncard:share-link:save-after-sign-in', 'AAAAAAAAAAAAAAAAAAAAAA');
        sessionStorage.setItem(
            'learncard:share-link:private-return',
            JSON.stringify({ id: 'AAAAAAAAAAAAAAAAAAAAAA', hash: `#${key}`, createdAt: Date.now() })
        );
        window.history.replaceState(null, '', '/s/AAAAAAAAAAAAAAAAAAAAAA');
        mocks.auth.loggedIn = true;
        mocks.history.replace.mockImplementation(({ pathname, hash }) => {
            window.history.replaceState(null, '', `${pathname}${hash}`);
        });
        const view = render(<ShareLinkViewer />);
        expect(mocks.history.replace).toHaveBeenCalledWith({
            pathname: '/s/AAAAAAAAAAAAAAAAAAAAAA',
            hash: `#${key}`,
        });
        view.rerender(<ShareLinkViewer />);
        await screen.findByRole('button', { name: 'View saved collections' });
        expect(mocks.wallet.invoke.sendPresentation).toHaveBeenCalledTimes(1);
        expect(sessionStorage.getItem('learncard:share-link:private-return')).toBeNull();
    });

    it('completes a pending save automatically after sign-in returns to the share', async () => {
        sessionStorage.setItem('learncard:share-link:save-after-sign-in', 'AAAAAAAAAAAAAAAAAAAAAA');
        mocks.auth.loggedIn = true;
        render(<ShareLinkViewer />);

        await screen.findByRole('button', { name: 'View saved collections' });
        expect(mocks.wallet.invoke.sendPresentation).toHaveBeenCalledWith(
            'recipient-1',
            expect.objectContaining({ verifiableCredential: [credential] }),
            {
                type: 'learncard.share-link.v1',
                shareId: 'AAAAAAAAAAAAAAAAAAAAAA',
                title: 'Learning highlights',
                sharer: { displayName: 'Alex', profileId: 'owner' },
            },
            true
        );
        expect(mocks.wallet.invoke.acceptPresentation).toHaveBeenCalledWith(
            'lc:network:presentation:one'
        );
        expect(sessionStorage.getItem('learncard:share-link:save-after-sign-in')).toBeNull();
    });
    it('does not request content without a key', async () => {
        window.history.replaceState(null, '', '/s/AAAAAAAAAAAAAAAAAAAAAA');
        render(<ShareLinkViewer />);
        await screen.findByText('This link is incomplete');
        expect(mocks.wallet.invoke.resolveShareLink).not.toHaveBeenCalled();
    });
    it('expires a saved private return key and keeps another share pending', async () => {
        const saved = { id: 'B'.repeat(22), hash: `#${'A'.repeat(43)}`, createdAt: Date.now() };
        sessionStorage.setItem('learncard:share-link:private-return', JSON.stringify(saved));
        window.history.replaceState(null, '', '/s/AAAAAAAAAAAAAAAAAAAAAA');
        const first = render(<ShareLinkViewer />);
        await screen.findByText('This link is incomplete');
        expect(sessionStorage.getItem('learncard:share-link:private-return')).toBe(
            JSON.stringify(saved)
        );
        first.unmount();
        sessionStorage.setItem(
            'learncard:share-link:private-return',
            JSON.stringify({ ...saved, createdAt: Date.now() - 16 * 60 * 1000 })
        );
        render(<ShareLinkViewer />);
        await screen.findByText('This link is incomplete');
        expect(sessionStorage.getItem('learncard:share-link:private-return')).toBeNull();
    });
    it('retries the same passcode when the recipient submits it again', async () => {
        mocks.wallet.invoke.resolveShareLink.mockResolvedValue({ state: 'passcode_required' });
        render(<ShareLinkViewer />);
        await screen.findByText('Enter the passcode');
        fireEvent.change(screen.getByLabelText(/Passcode/i), { target: { value: '2468' } });
        fireEvent.click(screen.getByRole('button', { name: 'Open credentials' }));
        await waitFor(() => expect(mocks.wallet.invoke.resolveShareLink).toHaveBeenCalledTimes(2));
        fireEvent.click(screen.getByRole('button', { name: 'Open credentials' }));
        await waitFor(() => expect(mocks.wallet.invoke.resolveShareLink).toHaveBeenCalledTimes(3));
    });
    it('does not carry a passcode into another private link', async () => {
        mocks.wallet.invoke.resolveShareLink.mockResolvedValue({ state: 'passcode_required' });
        const view = render(<ShareLinkViewer />);
        await screen.findByText('Enter the passcode');
        fireEvent.change(screen.getByLabelText(/Passcode/i), {
            target: { value: 'first-link-passcode' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Open credentials' }));
        await waitFor(() =>
            expect(mocks.wallet.invoke.resolveShareLink).toHaveBeenCalledWith(
                'AAAAAAAAAAAAAAAAAAAAAA',
                'first-link-passcode'
            )
        );

        const nextId = `B${'A'.repeat(21)}`;
        mocks.route.id = nextId;
        window.history.replaceState(null, '', `/s/${nextId}#B${'A'.repeat(42)}`);
        view.rerender(<ShareLinkViewer />);

        await waitFor(() =>
            expect(mocks.wallet.invoke.resolveShareLink).toHaveBeenCalledWith(nextId, undefined)
        );
        expect(
            mocks.wallet.invoke.resolveShareLink.mock.calls.filter(
                ([shareId]) => shareId === nextId
            )
        ).toEqual([[nextId, undefined]]);
        expect(screen.getByLabelText(/Passcode/i)).toHaveValue('');
    });
    it('asks for the passcode again if it changes after metadata resolves', async () => {
        mocks.wallet.invoke.resolveShareLink
            .mockResolvedValueOnce({ state: 'passcode_required' })
            .mockResolvedValueOnce({
                state: 'active',
                contentVersion: 1,
                selectedCount: 1,
                title: 'Learning highlights',
                sharer: { displayName: 'Alex' },
                expiresAt: null,
            })
            .mockResolvedValue({ state: 'passcode_required' });
        mocks.wallet.invoke.getShareLinkContent.mockRejectedValueOnce({
            data: { code: 'UNAUTHORIZED' },
        });
        render(<ShareLinkViewer />);
        await screen.findByText('Enter the passcode');
        fireEvent.change(screen.getByLabelText(/Passcode/), { target: { value: '2468' } });
        fireEvent.click(screen.getByRole('button', { name: 'Open credentials' }));
        await screen.findByText('That passcode did not work. Check it and try again.');
        expect(screen.queryByText('Connection issue')).toBeNull();
    });
    it.each(['expired', 'stopped', 'not_found'])(
        'does not decrypt or acknowledge %s',
        async state => {
            mocks.wallet.invoke.resolveShareLink.mockResolvedValueOnce({ state });
            render(<ShareLinkViewer />);
            await screen.findByText('Ask the sender for a new link.');
            expect(mocks.decrypt).not.toHaveBeenCalled();
            expect(mocks.wallet.invoke.acknowledgeShareLinkView).not.toHaveBeenCalled();
        }
    );
    it('does not acknowledge wrong-key or corrupt content', async () => {
        mocks.decrypt.mockRejectedValueOnce(new Error('wrong key'));
        render(<ShareLinkViewer />);
        await screen.findByText('We couldn’t unlock these credentials');
        expect(mocks.wallet.invoke.acknowledgeShareLinkView).not.toHaveBeenCalled();
    });
    it('does not acknowledge an invalid manifest', async () => {
        mocks.validate.mockReturnValueOnce({ ok: false });
        render(<ShareLinkViewer />);
        await screen.findByText('We couldn’t unlock these credentials');
        expect(mocks.wallet.invoke.acknowledgeShareLinkView).not.toHaveBeenCalled();
    });
    it('acknowledges only once after visible render', async () => {
        const view = render(<ShareLinkViewer />);
        await screen.findByText('Community leadership');
        await waitFor(() => expect(mocks.intersect).toBeDefined());
        expect(mocks.wallet.invoke.acknowledgeShareLinkView).not.toHaveBeenCalled();
        mocks.intersect?.([{ isIntersecting: true }]);
        await waitFor(() =>
            expect(mocks.wallet.invoke.acknowledgeShareLinkView).toHaveBeenCalledWith(
                'same-receipt'
            )
        );
        view.rerender(<ShareLinkViewer />);
        mocks.intersect?.([{ isIntersecting: true }]);
        expect(mocks.wallet.invoke.acknowledgeShareLinkView).toHaveBeenCalledTimes(1);
    });
    it('does not count a background tab until its content becomes visible', async () => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        render(<ShareLinkViewer />);
        await screen.findByText('Community leadership');
        await waitFor(() => expect(mocks.intersect).toBeDefined());
        mocks.intersect?.([{ isIntersecting: true }]);
        expect(mocks.wallet.invoke.acknowledgeShareLinkView).not.toHaveBeenCalled();
        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            value: 'visible',
        });
        fireEvent(document, new Event('visibilitychange'));
        await waitFor(() =>
            expect(mocks.wallet.invoke.acknowledgeShareLinkView).toHaveBeenCalledTimes(1)
        );
    });
    it('copies the full private link only on a deliberate gesture', async () => {
        render(<ShareLinkViewer />);
        await screen.findByText('Community leadership');
        expect(Clipboard.write).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
        await waitFor(() =>
            expect(Clipboard.write).toHaveBeenCalledWith({
                string: `https://${window.location.host}/s/AAAAAAAAAAAAAAAAAAAAAA#${'A'.repeat(43)}`,
            })
        );
        expect(mocks.wallet.invoke.acknowledgeShareLinkView).not.toHaveBeenCalled();
    });
    it('downloads only the signed presentation and excludes private material', async () => {
        const signed = {
            ...credential,
            credentialSubject: { id: 'did:example:owner' },
            proof: { type: 'Ed25519Signature2020', proofValue: 'selected-signature' },
        };
        const endorsement = {
            name: 'Public endorsement',
            proof: { type: 'Ed25519Signature2020', proofValue: 'endorsement-signature' },
        };
        const holderProof = { type: 'Ed25519Signature2020', proofValue: 'holder-signature' };
        mocks.validate.mockReturnValueOnce({
            ok: true,
            manifest: {
                presentation: {
                    verifiableCredential: [signed, endorsement],
                    proof: holderProof,
                },
                selection: [{ credentialIndex: 0 }],
                endorsements: [{ credentialIndex: 1, targetCredentialIndex: 0 }],
                ownerEncryptedRecovery: { protected: 'owner-recovery-secret' },
                ownerSourceRef: 'private:one',
            },
        });
        const createObjectURL = vi.fn((_blob: Blob) => 'blob:mock');
        const revokeObjectURL = vi.fn();
        const patched = URL as unknown as {
            createObjectURL?: unknown;
            revokeObjectURL?: unknown;
        };
        const originalCreate = patched.createObjectURL;
        const originalRevoke = patched.revokeObjectURL;
        patched.createObjectURL = createObjectURL;
        patched.revokeObjectURL = revokeObjectURL;
        const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        try {
            render(<ShareLinkViewer />);
            await screen.findByText('Community leadership');
            fireEvent.click(screen.getByRole('button', { name: 'Download JSON' }));
            await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
            const blob = createObjectURL.mock.calls[0][0];
            expect(blob.type).toBe('application/json');
            const contents = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result));
                reader.onerror = () => reject(reader.error);
                reader.readAsText(blob);
            });
            expect(JSON.parse(contents)).toEqual({
                verifiableCredential: [signed, endorsement],
                proof: holderProof,
            });
            expect(contents).not.toContain('ownerEncryptedRecovery');
            expect(contents).not.toContain('owner-recovery-secret');
            expect(contents).not.toContain('private:one');
            expect(contents).not.toContain('A'.repeat(43));
            await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock'));
            expect(mocks.wallet.invoke.acknowledgeShareLinkView).not.toHaveBeenCalled();
        } finally {
            click.mockRestore();
            patched.createObjectURL = originalCreate;
            patched.revokeObjectURL = originalRevoke;
        }
    });
    it('keeps at most one pending acknowledgement frame and drops stale callbacks', async () => {
        const frames: FrameRequestCallback[] = [];
        const requestFrame = vi.fn((callback: FrameRequestCallback) => {
            frames.push(callback);
            return frames.length;
        });
        const cancelFrame = vi.fn();
        vi.stubGlobal('requestAnimationFrame', requestFrame);
        vi.stubGlobal('cancelAnimationFrame', cancelFrame);
        const view = render(<ShareLinkViewer />);
        await screen.findByText('Community leadership');
        await waitFor(() => expect(mocks.intersect).toBeDefined());
        mocks.intersect?.([{ isIntersecting: true }]);
        mocks.intersect?.([{ isIntersecting: true }]);
        fireEvent(document, new Event('visibilitychange'));
        expect(requestFrame).toHaveBeenCalledTimes(1);
        view.unmount();
        expect(cancelFrame).toHaveBeenCalled();
        frames.forEach(callback => callback(0));
        await Promise.resolve();
        expect(mocks.wallet.invoke.acknowledgeShareLinkView).not.toHaveBeenCalled();
    });
    it('does not acknowledge after unmount during anonymous client lookup', async () => {
        const view = render(<ShareLinkViewer />);
        await screen.findByText('Community leadership');
        await waitFor(() => expect(mocks.intersect).toBeDefined());
        let resolveWallet!: (wallet: typeof mocks.wallet) => void;
        mocks.anonymousWallet.mockReturnValueOnce(
            new Promise(resolve => {
                resolveWallet = resolve;
            })
        );
        mocks.intersect?.([{ isIntersecting: true }]);
        view.unmount();
        await act(async () => {
            resolveWallet(mocks.wallet);
        });
        expect(mocks.wallet.invoke.acknowledgeShareLinkView).not.toHaveBeenCalled();
    });
    it('gives verification its full budget after a slow content fetch', async () => {
        vi.useFakeTimers();
        try {
            let resolveContent!: (content: unknown) => void;
            mocks.wallet.invoke.getShareLinkContent.mockReturnValueOnce(
                new Promise(resolve => {
                    resolveContent = resolve;
                })
            );
            mocks.wallet.invoke.verifyPresentation.mockReturnValue(new Promise(() => {}));
            mocks.wallet.invoke.verifyCredential.mockReturnValue(new Promise(() => {}));
            render(<ShareLinkViewer />);
            // Flush the async load without waitFor, whose polling relies on timers.
            await act(async () => {
                for (let tick = 0; tick < 20; tick++) await Promise.resolve();
            });
            await act(async () => {
                await vi.advanceTimersByTimeAsync(45_000);
                resolveContent({
                    id: 'AAAAAAAAAAAAAAAAAAAAAA',
                    contentVersion: 1,
                    receipt: 'same-receipt',
                    envelope: {},
                });
                for (let tick = 0; tick < 20; tick++) await Promise.resolve();
            });
            expect(screen.getByText('Community leadership')).toBeTruthy();
            expect(screen.getAllByText('Checking signature…').length).toBeGreaterThan(0);
            await act(async () => {
                await vi.advanceTimersByTimeAsync(30_001);
            });
            expect(screen.queryByText('Checking signature…')).toBeNull();
            expect(screen.getAllByText('Could not fully verify').length).toBeGreaterThan(0);
            expect(mocks.wallet.invoke.acknowledgeShareLinkView).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });
});

it('keeps results while typing, then filters locally and clears immediately', async () => {
    render(<ShareLinkCreate onDismiss={() => {}} />);
    await screen.findByRole('checkbox');
    const requests = mocks.wallet.index.LearnCloud.getPage.mock.calls.length;
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'no-match' } });
    expect(screen.getByRole('checkbox')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Updating results…');
    await waitFor(() => expect(screen.queryByRole('checkbox')).toBeNull());
    expect(mocks.wallet.index.LearnCloud.getPage).toHaveBeenCalledTimes(requests);
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear search' })[0]);
    expect(screen.getByRole('checkbox')).toBeTruthy();
    expect(screen.getByRole('searchbox')).toHaveFocus();
});

it('searches later index pages without resolving offscreen titled credentials', async () => {
    mocks.wallet.index.LearnCloud.getPage
        .mockResolvedValueOnce({
            records: Array.from({ length: 30 }, (_, i) => ({
                uri: `private:${i}`,
                title: `Course ${i}`,
            })),
            hasMore: true,
            cursor: 'next',
        })
        .mockResolvedValueOnce({
            records: [{ uri: 'private:target', title: 'Hidden gem' }],
            hasMore: false,
        });
    mocks.wallet.read.get.mockImplementation(async (uri: string) => ({
        ...credential,
        name: uri === 'private:target' ? 'Hidden gem' : uri,
    }));
    render(<ShareLinkCreate onDismiss={() => {}} />);
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(30));
    expect(mocks.wallet.index.LearnCloud.getPage).toHaveBeenCalledWith(undefined, {
        cursor: 'next',
        limit: 100,
        sort: 'newestFirst',
    });
    expect(mocks.wallet.read.get).not.toHaveBeenCalledWith('private:target');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Hidden gem' } });
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(1));
    await waitFor(() => expect(mocks.wallet.read.get).toHaveBeenCalledWith('private:target'));
    await waitFor(() => expect(screen.getByRole('checkbox')).toBeEnabled());
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear search' })[0]);
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
});

it('shows a centered spinner until the first wallet page is ready', async () => {
    let resolveFirst!: (page: unknown) => void;
    mocks.wallet.index.LearnCloud.getPage.mockReturnValueOnce(
        new Promise(resolve => {
            resolveFirst = resolve;
        })
    );
    render(<ShareLinkCreate onDismiss={() => {}} />);
    const spinner = screen.getByRole('progressbar', { name: 'Loading credentials…' });
    expect(spinner.parentElement).toHaveClass('items-center', 'justify-center');
    expect(screen.queryByText('Loading credentials…')).not.toBeInTheDocument();
    await act(async () => {
        resolveFirst({
            records: [{ uri: 'private:first', title: 'First credential' }],
            hasMore: false,
        });
    });
    await actionableCheckbox();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
});

it('makes the first page actionable before later pages or legacy titles resolve', async () => {
    let resolveTail!: (page: unknown) => void;
    const tail = new Promise(resolve => {
        resolveTail = resolve;
    });
    mocks.wallet.index.LearnCloud.getPage
        .mockResolvedValueOnce({
            records: [{ uri: 'private:first', title: 'First credential' }],
            hasMore: true,
            cursor: 'later',
        })
        .mockReturnValueOnce(tail);
    mocks.wallet.read.get.mockImplementation(async (uri: string) => ({
        ...credential,
        name: uri === 'private:legacy' ? 'Late legacy title' : 'First credential',
    }));

    render(<ShareLinkCreate onDismiss={() => {}} />);
    fireEvent.click(await actionableCheckbox());
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
    expect(mocks.wallet.index.LearnCloud.getPage).toHaveBeenCalledWith(undefined, {
        cursor: undefined,
        limit: 12,
        sort: 'newestFirst',
    });

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Late legacy title' } });
    await waitFor(() => expect(screen.queryByRole('checkbox')).not.toBeInTheDocument());
    expect(screen.getByRole('status')).toHaveTextContent('Updating results…');
    await act(async () => {
        resolveTail({ records: [{ uri: 'private:legacy' }], hasMore: false });
    });
    await actionableCheckbox();
    expect(screen.getByText('Late legacy title')).toBeVisible();
});

it('retries a failed legacy title read without clearing search', async () => {
    mocks.wallet.index.LearnCloud.getPage.mockResolvedValue({
        records: [{ uri: 'private:legacy' }],
        hasMore: false,
    });
    mocks.wallet.read.get
        .mockRejectedValueOnce(new Error('Temporary read failure'))
        .mockResolvedValueOnce({ ...credential, name: 'Recovered legacy title' });

    render(<ShareLinkCreate onDismiss={() => {}} />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Recovered legacy' } });
    const retry = await screen.findByRole('button', { name: /Retry unavailable/i });
    await waitFor(() => expect(screen.queryByRole('checkbox')).not.toBeInTheDocument());
    expect(screen.queryByText(/no matching credentials/i)).not.toBeInTheDocument();

    fireEvent.click(retry);
    expect(await screen.findByText('Recovered legacy title')).toBeVisible();
    expect(screen.getByRole('searchbox')).toHaveValue('Recovered legacy');
    expect(await actionableCheckbox()).toBeEnabled();
});

it('enables a fast row while a neighboring credential is still resolving', async () => {
    mocks.wallet.index.LearnCloud.getPage.mockResolvedValue({
        records: [
            { uri: 'private:fast', title: 'Fast credential' },
            { uri: 'private:slow', title: 'Slow credential' },
        ],
        hasMore: false,
    });
    mocks.wallet.read.get.mockImplementation((uri: string) =>
        uri === 'private:slow' ? new Promise(() => {}) : Promise.resolve(credential)
    );

    render(<ShareLinkCreate onDismiss={() => {}} />);
    await waitFor(() => expect(screen.getAllByRole('checkbox')[0]).toBeEnabled());
    expect(screen.getAllByRole('checkbox')[1]).toBeDisabled();
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
});

it('reuses the wallet index on reopen without retaining selections', async () => {
    mocks.wallet.index.LearnCloud.getPage.mockResolvedValue({
        records: [{ uri: 'private:one', title: 'Cached credential' }],
        hasMore: false,
    });
    const view = render(<ShareLinkCreate onDismiss={() => {}} />);
    fireEvent.click(await actionableCheckbox());
    view.unmount();
    render(<ShareLinkCreate onDismiss={() => {}} />);
    expect(screen.getByText('Cached credential')).toBeVisible();
    expect(await actionableCheckbox()).not.toBeChecked();
    expect(mocks.wallet.index.LearnCloud.getPage).toHaveBeenCalledTimes(1);
});

it('can search past record 200 without opening offscreen documents', async () => {
    mocks.wallet.index.LearnCloud.getPage.mockImplementation((_query, { cursor, limit }) => {
        const offset = Number(cursor ?? 0);
        const end = Math.min(offset + limit, 240);
        return Promise.resolve({
            records: Array.from({ length: end - offset }, (_, i) => ({
                uri: `private:${offset + i}`,
                title:
                    offset + i === 230 ? 'Record deep in the wallet' : `Credential ${offset + i}`,
            })),
            cursor: end === 240 ? undefined : String(end),
            hasMore: end < 240,
        });
    });
    render(<ShareLinkCreate onDismiss={() => {}} />);
    await waitFor(() => expect(mocks.wallet.index.LearnCloud.getPage).toHaveBeenCalledTimes(4));
    expect(mocks.wallet.read.get).not.toHaveBeenCalledWith('private:230');

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Deep in the wallet' } });
    expect(await screen.findByText('Record deep in the wallet')).toBeVisible();
    await actionableCheckbox();
    expect(mocks.wallet.read.get).toHaveBeenCalledWith('private:230');
    expect(mocks.wallet.read.get).not.toHaveBeenCalledWith('private:229');
});

it('keeps the first page usable and retries a failed next page', async () => {
    mocks.wallet.index.LearnCloud.getPage
        .mockResolvedValueOnce({
            records: [{ uri: 'private:first', title: 'Available first page' }],
            hasMore: true,
            cursor: 'next',
        })
        .mockRejectedValueOnce(new Error('Network unavailable'))
        .mockResolvedValueOnce({
            records: [{ uri: 'private:second', title: 'Recovered second page' }],
            hasMore: false,
        });

    render(<ShareLinkCreate onDismiss={() => {}} />);
    await screen.findByRole('alert');
    fireEvent.click(await actionableCheckbox());
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Recovered second page')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(mocks.wallet.index.LearnCloud.getPage).toHaveBeenCalledTimes(3);
});

it('discards visible and in-flight rows when the active wallet switches', async () => {
    let resolveOld!: (page: unknown) => void;
    const oldTail = new Promise(resolve => {
        resolveOld = resolve;
    });
    mocks.wallet.index.LearnCloud.getPage
        .mockResolvedValueOnce({
            records: [{ uri: 'private:old', title: 'Previous wallet' }],
            hasMore: true,
            cursor: 'old-tail',
        })
        .mockReturnValueOnce(oldTail)
        .mockResolvedValue({
            records: [{ uri: 'private:new', title: 'New wallet' }],
            hasMore: false,
        });
    const view = render(<ShareLinkCreate onDismiss={() => {}} />);
    fireEvent.click(await actionableCheckbox());
    await waitFor(() => expect(mocks.wallet.index.LearnCloud.getPage).toHaveBeenCalledTimes(2));

    mocks.account.switchedDid = 'did:key:other-wallet';
    view.rerender(<ShareLinkCreate onDismiss={() => {}} />);
    expect(screen.queryByText('Previous wallet')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();

    mocks.account.did = mocks.account.switchedDid;
    view.rerender(<ShareLinkCreate onDismiss={() => {}} />);
    await act(async () => {
        resolveOld({
            records: [{ uri: 'private:late', title: 'Previous wallet late page' }],
            hasMore: false,
        });
    });
    expect(await screen.findByText('New wallet')).toBeVisible();
    expect(await actionableCheckbox()).not.toBeChecked();
    expect(screen.queryByText('Previous wallet late page')).not.toBeInTheDocument();
});

it('combines category and title filters while preserving selections', async () => {
    mocks.wallet.index.LearnCloud.getPage.mockResolvedValue({
        records: [
            { uri: 'private:badge', title: 'Badge course', category: 'Social Badge' },
            { uri: 'private:award', title: 'Award course', category: 'Achievement' },
        ],
        hasMore: false,
    });
    render(<ShareLinkCreate onDismiss={() => {}} />);
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2));
    await waitFor(() => expect(screen.getAllByRole('checkbox')[0]).toBeEnabled());
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Filter', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Achievement', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply Filter' }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Badge' } });
    await waitFor(() => expect(screen.queryByRole('checkbox')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Achievement', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('checkbox')).toBeChecked();
});

it('reviews selections across filters and clears the entire selection', async () => {
    mocks.wallet.index.LearnCloud.getPage.mockResolvedValue({
        records: [
            { uri: 'private:badge', title: 'Badge', category: 'Social Badge' },
            { uri: 'private:award', title: 'Award', category: 'Achievement' },
        ],
        hasMore: false,
    });
    render(<ShareLinkCreate onDismiss={() => {}} />);
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(2));
    await waitFor(() => expect(screen.getAllByRole('checkbox')[1]).toBeEnabled());
    screen.getAllByRole('checkbox').forEach(box => fireEvent.click(box));
    expect(screen.getByText('Across 2 categories')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Badge' } });
    await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'View selected' }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    expect(screen.getByText('Across 1 category')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Deselect all' }));
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    expect(screen.getByRole('searchbox')).toHaveValue('Badge');
});

describe.each(['owner', 'recipient'] as const)('%s published category display', surface => {
    it.each([{ categories: ['Achievement'] }, { categories: undefined }])(
        'uses stored categories $categories and falls back for legacy links',
        async ({ categories }) => {
            mocks.inferredCategory = 'Social Badge';
            const presentation = {
                verifiableCredential: [credential],
                ...(categories ? { lcCredentialCategories: categories } : {}),
            };
            mocks.validate.mockReturnValue({
                ok: true,
                manifest: {
                    sharer: { displayName: 'Alex', profileId: 'owner' },
                    presentation,
                    selection: [{ credentialIndex: 0 }],
                    endorsements: [],
                },
            });
            if (surface === 'owner') {
                mocks.wallet.invoke.getShareLinkOwnerContent.mockResolvedValue({
                    id: mocks.route.id,
                    contentVersion: 1,
                    envelope: {},
                });
                const share = {
                    id: mocks.route.id,
                    title: 'Learning highlights',
                    selectedCount: 1,
                    contentVersion: 1,
                    createdAt: '2026-09-24T12:00:00.000Z',
                    expiresAt: null,
                } as ShareLink;
                render(<ShareLinkOwnerPreview share={share} onDismiss={() => {}} />);
            } else {
                render(<ShareLinkViewer />);
            }
            const preview = await screen.findByTestId('share-link-preview');
            expect(
                within(preview).getByText(categories ? 'Achievement' : 'Social Badge', {
                    exact: true,
                })
            ).toBeVisible();
        }
    );
});
