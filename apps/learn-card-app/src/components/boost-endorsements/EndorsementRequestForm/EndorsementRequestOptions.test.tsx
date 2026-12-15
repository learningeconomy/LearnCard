import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VC } from '@learncard/types';
import { getClrChildEndorsementTarget } from '../../clr-renderer/clrChildEndorsementTarget';

const {
    clipboardWriteMock,
    getReaderMock,
    initWalletMock,
    logWarnMock,
    mutateMock,
    presentToastMock,
    targetIdMock,
} = vi.hoisted(() => ({
    clipboardWriteMock: vi.fn(),
    getReaderMock: vi.fn(),
    initWalletMock: vi.fn(),
    logWarnMock: vi.fn(),
    mutateMock: vi.fn(),
    presentToastMock: vi.fn(),
    targetIdMock: vi.fn(),
}));

vi.mock('@capacitor/clipboard', () => ({
    Clipboard: { write: clipboardWriteMock },
}));

vi.mock('../../boost/boost-options-menu/ShareBoostLink', () => ({ default: () => null }));
vi.mock('./EndorsementRequestSuccess', () => ({ default: () => null }));
vi.mock('learn-card-base/helpers/walletHelpers', () => ({ getBespokeLearnCard: getReaderMock }));
vi.mock('learn-card-base/svgs/QRCodeScanner', () => ({ default: () => null }));
vi.mock('learn-card-base/svgs/CopyStack', () => ({ default: () => null }));
vi.mock('learn-card-base/svgs/Mail', () => ({ default: () => null }));
vi.mock('learn-card-base', () => ({
    CredentialCategoryEnum: { achievement: 'Achievement' },
    ModalTypes: { FullScreen: 'fullscreen' },
    ToastTypeEnum: { Error: 'error' },
    getLogger: () => ({ warn: logWarnMock }),
    useGetCurrentLCNUser: () => ({ currentLCNUser: { displayName: 'Requester' } }),
    useGetVCInfo: () => ({ achievementType: 'Achievement', title: 'Credential' }),
    useModal: () => ({
        newModal: vi.fn(),
        closeModal: vi.fn(),
        closeAllModals: vi.fn(),
    }),
    useShareBoostMutation: () => ({ mutate: mutateMock, isPending: false }),
    useToast: () => ({ presentToast: presentToastMock }),
    useWallet: () => ({ initWallet: initWalletMock }),
    useTenantBaseUrl: () => 'http://localhost:3000',
}));
vi.mock('learn-card-base/helpers/credentialHelpers', () => ({
    getEndorsementTargetId: targetIdMock,
}));
vi.mock('@analytics', () => ({
    AnalyticsEvents: { GENERATE_SHARE_LINK: 'generate-share-link' },
    useAnalytics: () => ({ track: vi.fn() }),
}));
vi.mock('../../../paraglide/messages.js', () => ({
    'endorsement.request.options.linkGenerationFailed': () => 'Unable to generate request',
    'toasts.boost.endorsementLinkCopied': () => 'Copied',
    'endorsement.request.options.howToSend': () => 'How to send',
    'endorsement.request.options.childDisclosure': () =>
        'Only this item and its learning record title',
    'endorsement.request.draft.tryAgain': () => 'Try Again',
    'endorsement.request.options.generating': () => 'Generating',
    'endorsement.request.options.copyLink': () => 'Copy Link',
    'endorsement.request.options.getCode': () => 'Get Code',
    'endorsement.request.options.whatToSay': () => 'What to say',
    'endorsement.request.options.messagePlaceholder': () => 'Message',
    'endorsement.request.options.emailPlaceholder': () => 'Email',
    'endorsement.request.options.sending': () => 'Sending',
    'endorsement.request.options.sendEmail': () => 'Send Email',
}));

import EndorsementRequestOptions from './EndorsementRequestOptions';

const credential = { id: 'credential:test' } as never;

describe('EndorsementRequestOptions', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        targetIdMock.mockImplementation(async (value: { id?: string }) =>
            Promise.resolve(value.id ?? `urn:sha256:${'a'.repeat(64)}`)
        );
    });

    it('keeps request actions disabled until link generation settles', async () => {
        render(
            <EndorsementRequestOptions
                credential={credential}
                shareCredentialUri="lc:credential:record-a"
                categoryType={'Achievement' as never}
                endorsementRequest={{ email: '', text: '' }}
                setEndorsementRequest={vi.fn()}
            />
        );

        await waitFor(() => expect(mutateMock).toHaveBeenCalledOnce());

        const copyButton = screen.getByRole('button', { name: /generating/i });
        const qrButton = screen.getByRole('button', { name: /get code/i });
        expect(copyButton).toBeDisabled();
        expect(qrButton).toBeDisabled();

        const callbacks = mutateMock.mock.calls[0][1];
        act(() => {
            callbacks.onSuccess({
                link: 'https://learncard.app/share-boost?uri=credential%3Atest&seed=seed&pin=1234',
            });
        });

        expect(copyButton).toBeDisabled();
        expect(qrButton).toBeDisabled();

        act(() => callbacks.onSettled());

        expect(screen.getByRole('button', { name: /copy link/i })).toBeEnabled();
        expect(qrButton).toBeEnabled();
    });

    it('copies an environment-aware local endorsement request URL', async () => {
        render(
            <EndorsementRequestOptions
                credential={credential}
                shareCredentialUri="lc:credential:record-a"
                categoryType={'Achievement' as never}
                endorsementRequest={{ email: '', text: '' }}
                setEndorsementRequest={vi.fn()}
            />
        );

        await waitFor(() => expect(mutateMock).toHaveBeenCalledOnce());
        const callbacks = mutateMock.mock.calls[0][1];
        act(() => {
            callbacks.onSuccess({
                link: 'https://learncard.app/share-boost?uri=credential%3Atest&seed=seed&pin=1234',
            });
            callbacks.onSettled();
        });

        fireEvent.click(screen.getByRole('button', { name: /copy link/i }));

        await waitFor(() =>
            expect(clipboardWriteMock).toHaveBeenCalledWith({
                string: 'http://localhost:3000/?uri=credential%3Atest&seed=seed&pin=1234&credentialId=credential%3Atest&endorsementRequest=true',
            })
        );
    });

    it.each([
        ['https://www.w3.org/2018/credentials/v1', 'web', 'network.example.test'],
        ['https://www.w3.org/ns/credentials/v2', 'web', 'pr-123.preview.learncard.ai:brain'],
        ['https://www.w3.org/ns/credentials/v2', 'key', 'pr-123.preview.learncard.ai:brain'],
    ])('creates a child-only invitation (%s, %s, %s)', async (context, method, authority) => {
        const profile = `did:web:${authority}:users:learner`;
        const key = 'did:key:zLearner';
        const learner = method === 'web' ? profile : key;
        const signedChild = {
            '@context': [context],
            id: 'urn:uuid:training',
            type: ['VerifiableCredential', 'AchievementCredential'],
            issuer: 'did:web:school.example.test',
            credentialSubject: { id: learner },
            proof: {
                type: 'DataIntegrityProof',
                cryptosuite: 'eddsa-jcs-2022',
                proofPurpose: 'assertionMethod',
                verificationMethod: 'did:web:school.example.test#key',
            },
        } satisfies VC;
        const target = (await getClrChildEndorsementTarget(signedChild, learner))!;
        const reader = 'did:key:request-reader';
        getReaderMock.mockImplementation(async (key: string) => {
            if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('Invalid reader key');
            return { id: { did: () => reader } };
        });
        const issuePresentation = vi.fn(async (presentation: unknown) => presentation);
        const uploadEncrypted = vi.fn(async () => 'credential:encrypted-child-review');
        initWalletMock.mockResolvedValue({
            id: { did: () => key },
            invoke: {
                getProfile: async () => ({ did: profile }),
                resolveDid: async () => ({ id: profile, controller: key }),
                didToVerificationMethod: async () => `${key}#zLearner`,
                verifyCredential: async () => ({ errors: [], checks: ['proof'] }),
                issuePresentation,
            },
            store: { LearnCloud: { uploadEncrypted } },
        });

        render(
            <EndorsementRequestOptions
                credential={signedChild}
                clrChild={{ targetId: target.id, parentTitle: 'Learning record' }}
                categoryType={'Achievement' as never}
                endorsementRequest={{}}
                setEndorsementRequest={vi.fn()}
            />
        );

        const copy = screen.getByRole('button', { name: /copy link|generating/i });
        await waitFor(() => expect(copy).toBeEnabled());
        fireEvent.click(copy);
        await waitFor(() => expect(clipboardWriteMock).toHaveBeenCalledOnce());
        const url = new URL(clipboardWriteMock.mock.calls[0][0].string);
        expect(url.searchParams.get('credentialId')).toBe(target.id);
        expect(url.searchParams.get('uri')).toBe('credential:encrypted-child-review');
        expect(getReaderMock).toHaveBeenCalledWith(
            `${url.searchParams.get('seed')}${url.searchParams.get('pin')}`
        );
        expect(issuePresentation).toHaveBeenCalledWith(
            expect.objectContaining(
                method === 'key' ? { lcClrLearnerProfile: profile } : { holder: profile }
            ),
            {
                proofPurpose: 'authentication',
                verificationMethod: method === 'key' ? `${key}#zLearner` : `${profile}#owner`,
            }
        );
        expect(uploadEncrypted).toHaveBeenCalledWith(
            expect.objectContaining({
                '@context': expect.arrayContaining([context]),
                holder: learner,
                verifiableCredential: [signedChild],
                lcClrParentTitle: 'Learning record',
            }),
            { recipients: [reader] }
        );
    });

    it('retries a failed standalone request and copies the regenerated link', async () => {
        render(
            <EndorsementRequestOptions
                credential={credential}
                shareCredentialUri="lc:credential:record-a"
                categoryType={'Achievement' as never}
                endorsementRequest={{ email: '', text: '' }}
                setEndorsementRequest={vi.fn()}
            />
        );

        await waitFor(() => expect(mutateMock).toHaveBeenCalledOnce());
        act(() => {
            mutateMock.mock.calls[0][1].onError(new Error('Network unavailable'));
            mutateMock.mock.calls[0][1].onSettled();
        });

        expect(screen.getByRole('button', { name: /copy link/i })).toBeDisabled();
        expect(screen.getByRole('button', { name: /get code/i })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: /try again/i }));
        expect(mutateMock).toHaveBeenCalledTimes(2);
        expect(screen.getByRole('button', { name: /generating/i })).toBeDisabled();

        act(() => {
            mutateMock.mock.calls[1][1].onSuccess({
                link: 'https://learncard.app/share-boost?uri=credential%3Aretry&seed=retry-seed&pin=5678',
            });
            mutateMock.mock.calls[1][1].onSettled();
        });

        expect(screen.queryByRole('button', { name: /try again/i })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /copy link/i }));
        await waitFor(() =>
            expect(clipboardWriteMock).toHaveBeenCalledWith({
                string: 'http://localhost:3000/?uri=credential%3Aretry&seed=retry-seed&pin=5678&credentialId=credential%3Atest&endorsementRequest=true',
            })
        );
    });

    it('reports malformed generated links without enabling request actions', async () => {
        render(
            <EndorsementRequestOptions
                credential={credential}
                shareCredentialUri="lc:credential:record-a"
                categoryType={'Achievement' as never}
                endorsementRequest={{ email: '', text: '' }}
                setEndorsementRequest={vi.fn()}
            />
        );

        await waitFor(() => expect(mutateMock).toHaveBeenCalledOnce());

        const callbacks = mutateMock.mock.calls[0][1];
        act(() => {
            callbacks.onSuccess({ link: 'not-a-url' });
            callbacks.onSettled();
        });

        expect(presentToastMock).toHaveBeenCalledWith('Unable to generate request', {
            type: 'error',
            hasDismissButton: true,
        });
        expect(screen.getByRole('button', { name: /copy link/i })).toBeDisabled();
        expect(screen.getByRole('button', { name: /get code/i })).toBeDisabled();
    });

    it('stops the loading state when credential identity resolution fails', async () => {
        const error = new Error('Unable to derive credential identity');
        targetIdMock.mockRejectedValueOnce(error);

        render(
            <EndorsementRequestOptions
                credential={credential}
                shareCredentialUri="lc:credential:record-a"
                categoryType={'Achievement' as never}
                endorsementRequest={{ email: '', text: '' }}
                setEndorsementRequest={vi.fn()}
            />
        );

        expect(await screen.findByRole('button', { name: /copy link/i })).toBeDisabled();
        expect(screen.queryByText(/generating/i)).not.toBeInTheDocument();
        expect(mutateMock).not.toHaveBeenCalled();
        expect(logWarnMock).toHaveBeenCalledWith(
            'endorsement.request.link.failed',
            error,
            expect.objectContaining({ stage: 'identity-resolution' })
        );
    });

    it('retries credential identity resolution before generating a request', async () => {
        targetIdMock.mockRejectedValueOnce(new Error('Identity unavailable'));
        render(
            <EndorsementRequestOptions
                credential={credential}
                shareCredentialUri="lc:credential:record-a"
                categoryType={'Achievement' as never}
                endorsementRequest={{ email: '', text: '' }}
                setEndorsementRequest={vi.fn()}
            />
        );

        fireEvent.click(await screen.findByRole('button', { name: /try again/i }));
        await waitFor(() => expect(mutateMock).toHaveBeenCalledOnce());
        expect(targetIdMock).toHaveBeenCalledTimes(2);
        expect(screen.getByRole('button', { name: /generating/i })).toBeDisabled();
    });

    it('logs the share mutation stage without exposing credential values', async () => {
        render(
            <EndorsementRequestOptions
                credential={credential}
                shareCredentialUri="lc:credential:record-a"
                categoryType={'Achievement' as never}
                endorsementRequest={{ email: '', text: '' }}
                setEndorsementRequest={vi.fn()}
            />
        );

        await waitFor(() => expect(mutateMock).toHaveBeenCalledOnce());

        const error = new Error('Unable to read the shared credential cache');
        act(() => mutateMock.mock.calls[0][1].onError(error));

        expect(logWarnMock).toHaveBeenCalledWith('endorsement.request.link.failed', error, {
            stage: 'share-mutation',
            hasCredentialId: true,
            hasCredentialUri: true,
            hasShareCredentialUri: true,
            isCertifiedBoostCredential: false,
        });
    });

    it('generates a request for an idless credential using a content identity', async () => {
        const idlessCredential = {
            '@context': ['https://www.w3.org/2018/credentials/v1'],
            type: ['VerifiableCredential'],
            issuer: 'did:example:issuer',
            credentialSubject: { id: 'did:example:holder' },
            proof: { type: 'Ed25519Signature2020', proofValue: 'zExample' },
        } as never;

        render(
            <EndorsementRequestOptions
                credential={idlessCredential}
                shareCredentialUri="lc:credential:idless-record"
                categoryType={'Achievement' as never}
                endorsementRequest={{ email: '', text: '' }}
                setEndorsementRequest={vi.fn()}
            />
        );

        await waitFor(() => expect(mutateMock).toHaveBeenCalledOnce());

        const mutationInput = mutateMock.mock.calls[0][0];
        expect(mutationInput).toEqual({
            credential: idlessCredential,
            credentialUri: 'lc:credential:idless-record',
            credentialId: expect.stringMatching(/^urn:sha256:[0-9a-f]{64}$/),
        });
        expect(logWarnMock).not.toHaveBeenCalled();
        expect(presentToastMock).not.toHaveBeenCalled();
    });

    it('regenerates requests with each credential record URI', async () => {
        const { rerender } = render(
            <EndorsementRequestOptions
                credential={{ id: 'credential:first' } as never}
                shareCredentialUri="lc:credential:record-first"
                categoryType={'Achievement' as never}
                endorsementRequest={{ email: '', text: '' }}
                setEndorsementRequest={vi.fn()}
            />
        );

        await waitFor(() =>
            expect(mutateMock).toHaveBeenCalledWith(
                {
                    credential: { id: 'credential:first' },
                    credentialUri: 'lc:credential:record-first',
                    credentialId: 'credential:first',
                },
                expect.anything()
            )
        );

        rerender(
            <EndorsementRequestOptions
                credential={{ id: 'credential:second' } as never}
                shareCredentialUri="lc:credential:record-second"
                categoryType={'Achievement' as never}
                endorsementRequest={{ email: '', text: '' }}
                setEndorsementRequest={vi.fn()}
            />
        );

        await waitFor(() =>
            expect(mutateMock).toHaveBeenLastCalledWith(
                {
                    credential: { id: 'credential:second' },
                    credentialUri: 'lc:credential:record-second',
                    credentialId: 'credential:second',
                },
                expect.anything()
            )
        );
    });
});
