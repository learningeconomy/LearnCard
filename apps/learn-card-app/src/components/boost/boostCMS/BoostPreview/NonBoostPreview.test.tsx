import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
    MISSING_BOOST_ID_WARNING,
    VerificationStatusEnum,
    type VC,
    type VerificationItem,
} from '@learncard/types';
import { BoostCategoryOptionsEnum, DisplayTypeEnum } from 'learn-card-base';

type MenuProps = {
    onDotsClick?: () => void;
};

type FooterLayoutProps = React.PropsWithChildren<{
    footerProps?: {
        handleClose?: () => void;
        handleDotMenu?: () => void;
        handleDetails?: () => void;
    };
}>;
const mocks = vi.hoisted(() => ({
    newModal: vi.fn(),
    verify: vi.fn(),
    boostDisplayName: vi.fn<() => string>(),
    fullPage: vi.fn(),
    displayCard: vi.fn(),
    media: vi.fn(),
}));

vi.mock('learn-card-base', () => ({
    boostPreviewStore: {
        useTracked: { selectedDisplayView: () => 'default' },
        set: {
            updateSelectedTab: vi.fn(),
            updateSelectedDisplayView: vi.fn(),
        },
    },
    useWallet: () => ({ initWallet: async () => ({ invoke: { verifyCredential: mocks.verify } }) }),
    useGetCredentialWithEdits: (credential?: VC) => ({
        credentialWithEdits: credential?.boostId
            ? { ...credential, name: mocks.boostDisplayName() }
            : undefined,
    }),
    PreviewTypeEnum: { Media: 'media' },
    useModal: () => ({ newModal: mocks.newModal, closeModal: vi.fn() }),
    ModalTypes: { Right: 'right' },
    useDeviceTypeByWidth: () => ({ isMobile: true }),
    DisplayTypeEnum: {
        Course: 'course',
        Certificate: 'certificate',
        ID: 'id',
        Media: 'media',
    },
    BoostCategoryOptionsEnum: {
        achievement: 'Achievement',
        learningHistory: 'Learning History',
    },
}));

vi.mock('@ionic/react', () => ({
    IonPage: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('@learncard/react', () => ({
    getVCDisplayCardVariant: () => 'certificate',
    VCDisplayCard2: ({
        customFooterComponent,
        ...props
    }: {
        customFooterComponent?: React.ReactNode;
    }) => {
        mocks.displayCard(props);
        return <div>{customFooterComponent}</div>;
    },
}));
vi.mock('learn-card-base/hooks/useRegistry', () => ({
    useKnownDIDRegistry: () => ({ data: undefined }),
}));
vi.mock('learn-card-base/components/CredentialBadge/ReactCredentialIssuerPopover', () => ({
    default: () => null,
    useReactCredentialIssuerPopover: () => ({
        credentialIssuerPopoverProps: {},
        openCredentialIssuerPopover: vi.fn(),
    }),
}));
vi.mock('learn-card-base/helpers/verificationPrettifier', () => ({
    prettifyVerificationItems: (items: unknown[]) => items,
}));
vi.mock('@learncard/render-method-plugin', () => ({
    getSvgMustacheRenderMethod: () => null,
}));
vi.mock('@analytics', () => ({
    AnalyticsEvents: { CREDENTIAL_VIEWED: 'credential-viewed' },
    useAnalytics: () => ({ track: vi.fn() }),
}));
vi.mock('learn-card-base/stores/boostPreviewStore', () => ({
    BoostPreviewDisplayViewEnum: { Issuer: 'issuer', Default: 'default' },
}));
vi.mock('learn-card-base/helpers/credentialHelpers', () => ({
    unwrapBoostCredential: (credential: VC) =>
        credential.type.includes('CertifiedBoostCredential')
            ? (credential.boostCredential ?? credential)
            : credential,
    getAchievementType: () => 'Certification',
    getCredentialName: () => 'Video of first badge',
    isBoostCredential: (credential: VC) => credential.type.includes('CertifiedBoostCredential'),
}));
vi.mock('learn-card-base/helpers/lifecycleVerification.helpers', () => ({
    applyLifecycleStatusToVerifications: (verifications: unknown[]) => verifications,
}));
vi.mock('learn-card-base/components/vcmodal/VCDisplayCardWrapper2', () => ({
    default: ({
        onDotsClick,
        customFooterComponent,
        ...props
    }: MenuProps & { customFooterComponent?: React.ReactNode; skipVerification?: boolean }) => {
        mocks.displayCard(props);
        return (
            <div>
                <span>Generic credential preview</span>
                {customFooterComponent}
                {onDotsClick && <button type="button">Embedded options</button>}
            </div>
        );
    },
}));
vi.mock('../../../accessibility/AccessibleBoostFooterLayout', () => ({
    default: ({ children, footerProps }: FooterLayoutProps) => (
        <div>
            {children}
            {footerProps?.handleClose && (
                <button type="button" onClick={footerProps.handleClose}>
                    Footer close
                </button>
            )}
            {footerProps?.handleDotMenu && <button type="button">Footer options</button>}
            {footerProps?.handleDetails && (
                <button type="button" onClick={footerProps.handleDetails}>
                    Footer details
                </button>
            )}
        </div>
    ),
}));
vi.mock('../../../render-method/RenderMethodDisplay', () => ({ default: () => null }));
vi.mock('./BoostDetailsSideBar', () => ({ default: () => <div>Generic details sidebar</div> }));
vi.mock('./BoostDetailsSideMenu', () => ({ default: () => null }));
vi.mock('./VerifiedChildCLRFooter', () => ({ default: () => <div>Verified child CLR</div> }));
vi.mock('../../../boost-endorsements/EndorsementBadge', () => ({ default: () => null }));
vi.mock('./BoostMediaPreview', () => ({
    default: (props: MenuProps & { verificationCredential?: VC }) => {
        mocks.media(props);
        return <div>{props.onDotsClick && <button type="button">Media options</button>}</div>;
    },
}));
vi.mock('../../../clr-transcript/surfaces/ClrTranscriptFullPage', () => ({
    default: (props: unknown) => {
        mocks.fullPage(props);
        return null;
    },
    createClrRecordNavigator: () => ({
        selectRecord: vi.fn(),
        openRecord: vi.fn(),
    }),
}));
vi.mock('../../../clr-transcript/ClrCourseDetailPanel', () => ({
    default: () => <div>CLR course detail</div>,
}));
vi.mock('learn-card-base/helpers/credentials/clr/renderer', () => {
    const getAchievement = (rawCredential: Record<string, unknown>) => {
        const subject = rawCredential.credentialSubject as Record<string, unknown> | undefined;
        return subject?.achievement as Record<string, unknown> | undefined;
    };

    return {
        isStandaloneCourseCredential: (rawCredential: Record<string, unknown>) => {
            const achievement = getAchievement(rawCredential);
            const issuer = rawCredential.issuer as Record<string, unknown> | undefined;

            return (
                achievement?.achievementType === 'Course' &&
                Boolean(achievement.name) &&
                Boolean(issuer?.name)
            );
        },
        normalizeClrTranscriptDisplayModel: (rawCredential: Record<string, unknown>) => {
            const achievement = getAchievement(rawCredential);

            return {
                courses:
                    achievement?.achievementType === 'Course' &&
                    rawCredential.id !== 'urn:credential:course-without-normalized-course'
                        ? [{ name: { value: achievement.name } }]
                        : [],
                competencies: [],
                associations: [],
                evidence: [],
                header: {},
            };
        },
        ClrTranscriptSurface: { Full: 'full' },
    };
});
vi.mock('learn-card-base/helpers/credentials/clr/helpers', () => ({
    getDownloadableEvidence: () => [],
}));

import NonBoostPreview from './NonBoostPreviewContent';
import BoostPreview from './BoostPreview';

const credential = {
    '@context': ['https://www.w3.org/2018/credentials/v1'],
    id: 'urn:credential:certificate',
    type: ['VerifiableCredential'],
    issuer: 'did:example:issuer',
    issuanceDate: '2026-08-06T00:00:00.000Z',
    credentialSubject: {
        id: 'did:example:learner',
        achievement: { name: 'Video of first badge' },
    },
    display: { displayType: 'certificate' },
} as unknown as VC;

const courseCredential = {
    ...credential,
    id: 'urn:credential:course',
    issuer: { id: 'did:example:issuer', name: 'Example Institution' },
    credentialSubject: {
        id: 'did:example:learner',
        achievement: {
            achievementType: 'Course',
            name: 'Applied Data Ethics',
        },
    },
} as unknown as VC;

describe('NonBoostPreview', () => {
    it('leaves CLR verification to the shared renderer rather than running a second generic check', async () => {
        mocks.verify.mockClear();
        render(
            <NonBoostPreview
                credential={credential}
                verificationItems={[]}
                categoryType={BoostCategoryOptionsEnum.learningHistory}
                customThumbComponent={null}
                customBodyCardComponent={null}
                customFooterComponent={null}
                customIssueHistoryComponent={null}
                handleCloseModal={vi.fn()}
                isClrCredential
            />
        );
        await waitFor(() => expect(mocks.fullPage).toHaveBeenCalled());
        expect(mocks.verify).not.toHaveBeenCalled();
    });
    it('only exposes credential options through the preview footer', () => {
        const handleCloseModal = vi.fn();
        render(
            <NonBoostPreview
                credential={credential}
                verificationItems={[]}
                categoryType={BoostCategoryOptionsEnum.achievement}
                customThumbComponent={null}
                customBodyCardComponent={null}
                customFooterComponent={null}
                customIssueHistoryComponent={null}
                handleCloseModal={handleCloseModal}
                handleShareBoost={vi.fn()}
                onDotsClick={vi.fn()}
                displayType={DisplayTypeEnum.Certificate}
                isPreview
            />
        );

        expect(screen.getByRole('button', { name: 'Footer options' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Embedded options' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Footer close' }));
        expect(handleCloseModal).toHaveBeenCalledOnce();
    });

    it('passes the credential record URI to earned credential options', () => {
        render(
            <NonBoostPreview
                credential={credential}
                credentialUri="lc:credential:record-a"
                verificationItems={[]}
                categoryType={BoostCategoryOptionsEnum.achievement}
                customThumbComponent={null}
                customBodyCardComponent={null}
                customFooterComponent={null}
                customIssueHistoryComponent={null}
                handleCloseModal={vi.fn()}
                handleShareBoost={vi.fn()}
                displayType={DisplayTypeEnum.Certificate}
                isPreview
            />
        );

        fireEvent.click(screen.getByRole('button', { name: 'Footer details' }));

        const detailsElement = mocks.newModal.mock.calls[0][0] as React.ReactElement<{
            shareCredentialUri?: string;
        }>;
        expect(detailsElement.props.shareCredentialUri).toBe('lc:credential:record-a');
    });

    it('keeps options and the original verification credential available for media previews', () => {
        render(
            <NonBoostPreview
                credential={credential}
                verificationItems={[]}
                categoryType={BoostCategoryOptionsEnum.achievement}
                customThumbComponent={null}
                customBodyCardComponent={null}
                customFooterComponent={null}
                customIssueHistoryComponent={null}
                handleCloseModal={vi.fn()}
                handleShareBoost={vi.fn()}
                onDotsClick={vi.fn()}
                displayType={DisplayTypeEnum.Media}
                isPreview
            />
        );

        expect(screen.getByRole('button', { name: 'Media options' })).toBeTruthy();
        expect(mocks.media.mock.lastCall?.[0].verificationCredential).toBe(credential);
    });

    it('uses the CLR course presentation for an eligible standalone Course credential', () => {
        render(
            <NonBoostPreview
                credential={courseCredential}
                verificationItems={[]}
                categoryType={BoostCategoryOptionsEnum.learningHistory}
                customThumbComponent={null}
                customBodyCardComponent={null}
                customFooterComponent={null}
                customIssueHistoryComponent={null}
                handleCloseModal={vi.fn()}
                handleShareBoost={vi.fn()}
                displayType={DisplayTypeEnum.Course}
                isPreview
            />
        );

        expect(screen.getByText('CLR course detail')).toBeTruthy();
        expect(screen.queryByText('Generic credential preview')).toBeNull();
        expect(screen.queryByText('Generic details sidebar')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Footer details' })).toBeNull();
    });

    it('keeps a CLR child Course credential in the generic child presentation', () => {
        render(
            <NonBoostPreview
                credential={courseCredential}
                verificationItems={[]}
                categoryType={BoostCategoryOptionsEnum.learningHistory}
                customThumbComponent={null}
                customBodyCardComponent={null}
                customFooterComponent={null}
                customIssueHistoryComponent={null}
                handleCloseModal={vi.fn()}
                handleShareBoost={vi.fn()}
                isClrChildCredential
                isPreview
            />
        );

        expect(screen.getByText('Generic credential preview')).toBeTruthy();
        expect(screen.getByText('Preview')).toBeTruthy();
        expect(screen.queryByText('Verified child CLR')).toBeNull();
        expect(screen.queryByText('CLR course detail')).toBeNull();
    });

    it('falls back to the generic preview when a standalone Course cannot be normalized', () => {
        render(
            <NonBoostPreview
                credential={{
                    ...courseCredential,
                    id: 'urn:credential:course-without-normalized-course',
                }}
                verificationItems={[]}
                categoryType={BoostCategoryOptionsEnum.learningHistory}
                customThumbComponent={null}
                customBodyCardComponent={null}
                customFooterComponent={null}
                customIssueHistoryComponent={null}
                handleCloseModal={vi.fn()}
                handleShareBoost={vi.fn()}
                displayType={DisplayTypeEnum.Course}
                isPreview
            />
        );

        expect(screen.getByText('Generic credential preview')).toBeTruthy();
        expect(screen.queryByText('CLR course detail')).toBeNull();
    });
});

it('shows a neutral footer and prevents nested proof verification for an unsigned preview', () => {
    mocks.verify.mockClear();
    render(
        <NonBoostPreview
            credential={credential}
            verificationItems={[{ check: 'proof', status: VerificationStatusEnum.Failed }]}
            categoryType={BoostCategoryOptionsEnum.achievement}
            customThumbComponent={null}
            customBodyCardComponent={null}
            customFooterComponent={<span>Verified Credential Failed</span>}
            customIssueHistoryComponent={null}
            handleCloseModal={vi.fn()}
            isPreview
        />
    );
    expect(screen.getByText('Preview')).toBeTruthy();
    expect(screen.getByText('Verification runs after you issue it.')).toBeTruthy();
    expect(screen.queryByText('Verified Credential Failed')).toBeNull();
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(mocks.displayCard.mock.lastCall?.[0].skipVerification).toBe(true);
    expect(mocks.displayCard.mock.lastCall?.[0].verificationItems).toEqual([]);
});

it('retains proof verification and the supplied footer for an issued credential', async () => {
    const proof = [{ check: 'proof', status: VerificationStatusEnum.Success }];
    mocks.verify.mockClear();
    mocks.verify.mockResolvedValue(proof);
    render(
        <NonBoostPreview
            credential={credential}
            verificationItems={[]}
            categoryType={BoostCategoryOptionsEnum.achievement}
            customThumbComponent={null}
            customBodyCardComponent={null}
            customFooterComponent={<span>Issued credential footer</span>}
            customIssueHistoryComponent={null}
            handleCloseModal={vi.fn()}
        />
    );
    expect(screen.getByText('Issued credential footer')).toBeTruthy();
    expect(screen.queryByText('Verification runs after you issue it.')).toBeNull();
    await waitFor(() => expect(mocks.verify).toHaveBeenCalledWith(credential, {}, true));
    expect(mocks.displayCard.mock.lastCall?.[0].skipVerification).toBe(false);
});

describe.each([
    ['non-boost', NonBoostPreview],
    ['boost', BoostPreview],
] as const)('%s preview verification guard', (_, Preview) => {
    it.each([
        ['no proof', undefined, false],
        ['an object proof', { type: 'DataIntegrityProof', proofValue: 'invalid-proof' }, true],
        ['a proof array', [{ type: 'DataIntegrityProof', proofValue: 'invalid-proof' }], true],
    ] as const)(
        'only suppresses verification with %s when unsigned',
        async (_label, proof, signed) => {
            mocks.verify.mockClear();
            mocks.displayCard.mockClear();
            const failed = [{ check: 'proof', status: VerificationStatusEnum.Failed }];
            mocks.verify.mockResolvedValue(failed);
            const value = { ...credential, proof } as VC;
            const view = render(
                <Preview
                    credential={value}
                    verificationItems={[]}
                    categoryType={BoostCategoryOptionsEnum.achievement}
                    customThumbComponent={null}
                    customBodyCardComponent={null}
                    customFooterComponent={<span>Verification footer</span>}
                    customIssueHistoryComponent={null}
                    handleCloseModal={vi.fn()}
                    isPreview
                />
            );
            if (signed) {
                expect(screen.queryByText('Verification runs after you issue it.')).toBeNull();
                expect(screen.getByText('Verification footer')).toBeTruthy();
                await waitFor(() => {
                    expect(mocks.verify).toHaveBeenCalledWith(value, {}, true);
                    expect(mocks.displayCard.mock.lastCall?.[0].verificationItems).toEqual(failed);
                });
            } else {
                expect(screen.getByText('Verification runs after you issue it.')).toBeTruthy();
                expect(mocks.verify).not.toHaveBeenCalled();
            }
            view.unmount();
        }
    );
});

it.each([false, true])(
    'pairs the mobile Boost details with a direct verification input (wrapped: %s)',
    async wrapped => {
        const direct: VC = { ...credential, type: ['VerifiableCredential', 'BoostCredential'] };
        const input: VC = wrapped
            ? {
                  ...credential,
                  type: ['VerifiableCredential', 'CertifiedBoostCredential'],
                  boostCredential: direct,
              }
            : direct;
        const warnings: VerificationItem[] = [
            {
                check: 'Boost Authenticity',
                status: VerificationStatusEnum.Error,
                message: MISSING_BOOST_ID_WARNING,
            },
        ];
        mocks.newModal.mockClear();
        mocks.verify.mockReset().mockResolvedValue(warnings);
        render(
            <BoostPreview
                credential={input}
                verificationItems={[]}
                categoryType={BoostCategoryOptionsEnum.achievement}
                customThumbComponent={null}
                customBodyCardComponent={null}
                customFooterComponent={null}
                customIssueHistoryComponent={null}
                isEarnedBoost
            />
        );

        await waitFor(() =>
            expect(mocks.displayCard.mock.lastCall?.[0].verificationItems).toEqual(warnings)
        );
        expect(mocks.verify).toHaveBeenCalledWith(direct, {}, true);
        fireEvent.click(screen.getByRole('button', { name: 'Footer details' }));

        const details = mocks.newModal.mock.lastCall?.[0];
        expect(details.props.verificationItems).toEqual(warnings);
        expect(details.props.verificationCredential).toBe(wrapped ? undefined : direct);
    }
);

it('verifies an earned Boost once on open and again only when its signed credential changes', async () => {
    const proof = {
        type: 'DataIntegrityProof',
        proofPurpose: 'assertionMethod',
        verificationMethod: 'did:example:issuer#key',
        proofValue: 'original-proof',
    };
    const signedCredential: VC = {
        ...credential,
        name: 'Signed title',
        boostId: 'lc:network:untrusted.example/trpc:boost:example',
        proof,
    };
    const updatedCredential: VC = {
        ...signedCredential,
        proof: { ...proof, proofValue: 'updated-proof' },
    };
    const validProofWithUntrustedNetwork: VerificationItem[] = [
        { check: 'Boost Authenticity', status: VerificationStatusEnum.Error },
        { check: 'proof', status: VerificationStatusEnum.Success },
    ];
    const failed = [{ check: 'proof', status: VerificationStatusEnum.Failed }];
    const initialVerification = Promise.withResolvers<VerificationItem[]>();
    // A duplicate call stays pending so the old verification loop fails by count.
    mocks.verify
        .mockReset()
        .mockImplementation(() => new Promise(() => {}))
        .mockReturnValueOnce(initialVerification.promise);
    mocks.boostDisplayName.mockReturnValue('Edited title');

    const preview = (value: VC) => (
        <BoostPreview
            credential={value}
            verificationItems={[]}
            categoryType={BoostCategoryOptionsEnum.achievement}
            customThumbComponent={null}
            customBodyCardComponent={null}
            customFooterComponent={null}
            customIssueHistoryComponent={null}
            isEarnedBoost
        />
    );

    const { rerender } = render(preview(signedCredential));
    await act(async () => initialVerification.resolve(validProofWithUntrustedNetwork));

    expect(mocks.verify).toHaveBeenCalledTimes(1);
    expect(mocks.verify.mock.calls[0][0]).toBe(signedCredential);
    expect(mocks.displayCard.mock.lastCall?.[0].credential.name).toBe('Edited title');
    expect(mocks.displayCard.mock.lastCall?.[0].verificationItems).toEqual(
        validProofWithUntrustedNetwork
    );

    mocks.boostDisplayName.mockReturnValue('New display title');
    await act(async () => rerender(preview(signedCredential)));
    expect(mocks.displayCard.mock.lastCall?.[0].credential.name).toBe('New display title');
    expect(mocks.verify).toHaveBeenCalledTimes(1);

    await act(async () => rerender(preview(structuredClone(signedCredential))));
    expect(mocks.verify).toHaveBeenCalledTimes(1);

    mocks.verify.mockResolvedValueOnce(failed);
    await act(async () => rerender(preview(updatedCredential)));
    expect(mocks.verify).toHaveBeenCalledTimes(2);
    expect(mocks.verify.mock.calls[1][0]).toBe(updatedCredential);
    expect(mocks.displayCard.mock.lastCall?.[0].verificationItems).toEqual(failed);

    const changedClaim = { ...updatedCredential, description: 'A changed signed claim' };
    mocks.verify.mockResolvedValueOnce(failed);
    await act(async () => rerender(preview(changedClaim)));
    expect(mocks.verify).toHaveBeenCalledTimes(3);
    expect(mocks.verify.mock.calls[2][0]).toBe(changedClaim);
});
