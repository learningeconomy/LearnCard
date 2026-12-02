import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { VC } from '@learncard/types';

import BoostMediaPreview from './BoostMediaPreview';

const {
    getFilestackPreviewUrlMock,
    resolvePdfDocumentResourceMock,
    revokeUrlsMock,
    getVideoMetadataMock,
    useDeviceTypeByWidthMock,
    detailsSideBarMock,
} = vi.hoisted(() => ({
    getFilestackPreviewUrlMock: vi.fn(),
    resolvePdfDocumentResourceMock: vi.fn(),
    revokeUrlsMock: vi.fn(),
    getVideoMetadataMock: vi.fn(),
    useDeviceTypeByWidthMock: vi.fn(),
    detailsSideBarMock: vi.fn(),
}));

vi.mock('swiper/react', () => ({
    Swiper: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    SwiperSlide: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));

vi.mock('swiper/modules', () => ({ Navigation: {} }));

vi.mock('@ionic/react', () => ({
    IonContent: ({ children }: React.PropsWithChildren) => <main>{children}</main>,
    IonFooter: ({ children }: React.PropsWithChildren) => <footer>{children}</footer>,
    IonPage: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));

vi.mock('learn-card-base', () => ({
    BoostCategoryOptionsEnum: { accomplishment: 'accomplishment' },
    DisplayTypeEnum: { Media: 'media' },
    getLogger: () => ({ error: vi.fn() }),
    getVideoMetadata: getVideoMetadataMock,
    useDeviceTypeByWidth: useDeviceTypeByWidthMock,
    useModal: () => ({ closeModal: vi.fn() }),
}));

vi.mock('learn-card-base/helpers/credentialHelpers', () => ({
    // The preview renders a screen-reader-only heading from the credential
    // name, so the mock resolves the same fields the real helper prefers.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
    getCredentialName: (credential: any): string =>
        credential?.name ?? credential?.credentialSubject?.achievement?.name ?? '',
    getExistingAttachmentsOrEvidence: (
        attachments: unknown[],
        evidence: unknown[],
        rawArtifact?: Record<string, string>
    ) => {
        if (attachments.length > 0) return attachments;
        if (evidence.length > 0) return evidence;
        if (!rawArtifact?.data) return [];

        return [
            {
                ...rawArtifact,
                title: rawArtifact.fileName,
                type: 'document',
                url: rawArtifact.data,
            },
        ];
    },
}));

vi.mock('learn-card-base/filestack/images/images.helpers', () => ({
    getFilestackPreviewUrl: getFilestackPreviewUrlMock,
}));

vi.mock('../../../../pages/ids/view-id/IdDetails/helpers/pdfDocumentResource.helpers', () => ({
    resolvePdfDocumentResource: resolvePdfDocumentResourceMock,
}));

vi.mock('./BoostDetailsSideBar', () => ({
    default: (props: { verificationCredential?: VC }) => {
        detailsSideBarMock(props);
        return null;
    },
}));
vi.mock('./helpers/MediaCollapseButton', () => ({ default: () => null }));
vi.mock('./helpers/MediaLoader', () => ({ default: () => <div>Loading document</div> }));
vi.mock('../../../svgs/SlimCaretLeft', () => ({ default: () => null }));
vi.mock('../../../svgs/SlimCaretRight', () => ({ default: () => null }));
vi.mock('learn-card-base/components/boost/boostFooter/BoostFooter', () => ({
    default: () => null,
}));
// Surface footerProps so tests can assert on which footer controls are offered.
// The preview renders the accessible footer wrapper rather than the shared
// base layout, so the stub has to stand in for that module.
vi.mock('../../../accessibility/AccessibleBoostFooterLayout', () => ({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
    default: ({ children, footerProps }: any) => (
        <div
            data-testid="footer-layout"
            data-show-full-screen={String(!!footerProps?.showFullScreen)}
        >
            {children}
        </div>
    ),
}));
vi.mock('learn-card-base/svgs/SpilledCup', () => ({ default: () => null }));

const CERTIFICATE_DATA = 'data:application/pdf;base64,Y2VydGlmaWNhdGU=';

const credential = {
    attachments: [
        {
            type: 'document',
            title: 'certificate.pdf',
            fileName: 'certificate.pdf',
            fileType: 'PDF',
            data: CERTIFICATE_DATA,
        },
    ],
} as unknown as VC;

const videoCredential = {
    attachments: [
        {
            type: 'video',
            title: 'A video',
            url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        },
    ],
} as unknown as VC;

const rawArtifactCredential = {
    rawArtifact: {
        type: 'certificate',
        fileName: 'legacy-certificate.pdf',
        fileSize: '1 KB',
        fileType: 'PDF',
        data: CERTIFICATE_DATA,
    },
} as unknown as VC;

describe('BoostMediaPreview', () => {
    beforeEach(() => {
        getFilestackPreviewUrlMock.mockReset();
        resolvePdfDocumentResourceMock.mockReset();
        revokeUrlsMock.mockReset();
        useDeviceTypeByWidthMock.mockReturnValue({ isMobile: true });
        detailsSideBarMock.mockClear();

        resolvePdfDocumentResourceMock.mockResolvedValue({
            metadata: { type: 'application/pdf' },
            resource: {
                previewUrl: 'blob:certificate-preview',
                downloadUrl: 'blob:certificate-preview',
                isPdfDataSource: true,
                revokeUrls: revokeUrlsMock,
            },
        });
    });

    it('passes the original verification credential to the desktop details panel', async () => {
        useDeviceTypeByWidthMock.mockReturnValue({ isMobile: false });
        const verificationCredential: VC = { ...credential, name: 'Original signed name' };
        const { container } = render(
            <BoostMediaPreview
                credential={credential}
                verificationCredential={verificationCredential}
                openDetailsSideModal={vi.fn()}
                handleShareBoost={vi.fn()}
                onDotsClick={vi.fn()}
                verifications={[]}
            />
        );

        expect(detailsSideBarMock.mock.lastCall?.[0].verificationCredential).toBe(
            verificationCredential
        );
        await waitFor(() => expect(container.querySelector('iframe')).toBeTruthy());
    });

    it('previews an embedded PDF attachment without sending it to Filestack', async () => {
        // Resolver behavior is shared by attachment and raw-artifact sources.

        const { container, unmount } = render(
            <BoostMediaPreview
                credential={credential}
                openDetailsSideModal={vi.fn()}
                handleShareBoost={vi.fn()}
                onDotsClick={vi.fn()}
                verifications={[]}
            />
        );

        await waitFor(() => {
            expect(container.querySelector('iframe')).toHaveAttribute(
                'src',
                'blob:certificate-preview'
            );
        });

        expect(resolvePdfDocumentResourceMock).toHaveBeenCalledWith(
            CERTIFICATE_DATA,
            'certificate.pdf'
        );
        expect(getFilestackPreviewUrlMock).not.toHaveBeenCalled();

        unmount();
        expect(revokeUrlsMock).toHaveBeenCalledOnce();
    });

    it('falls back to an embedded raw artifact when there are no attachments', async () => {
        const { container } = render(
            <BoostMediaPreview
                credential={rawArtifactCredential}
                openDetailsSideModal={vi.fn()}
                handleShareBoost={vi.fn()}
                onDotsClick={vi.fn()}
                verifications={[]}
            />
        );

        await waitFor(() => {
            expect(container.querySelector('iframe')).toHaveAttribute(
                'src',
                'blob:certificate-preview'
            );
        });

        expect(resolvePdfDocumentResourceMock).toHaveBeenCalledWith(
            CERTIFICATE_DATA,
            'legacy-certificate.pdf'
        );
    });

    describe('video that must open in an external browser', () => {
        const setProtocol = (protocol: string) => {
            Object.defineProperty(window, 'location', {
                configurable: true,
                writable: true,
                value: { ...window.location, protocol },
            });
        };

        beforeEach(() => {
            getVideoMetadataMock.mockResolvedValue({
                type: 'youtube',
                videoId: 'dQw4w9WgXcQ',
                embedUrl: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
                thumbnailUrl: 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
            });
        });

        afterEach(() => setProtocol('http:'));

        it('hides the expand-to-full-screen control — there is nothing inline to expand', async () => {
            setProtocol('capacitor:');

            const { findByTestId, findByRole, container } = render(
                <BoostMediaPreview
                    credential={videoCredential}
                    openDetailsSideModal={vi.fn()}
                    handleShareBoost={vi.fn()}
                    onDotsClick={vi.fn()}
                    verifications={[]}
                />
            );

            await findByRole('button', { name: 'Watch on YouTube' });
            expect(container.querySelector('iframe')).not.toBeInTheDocument();
            expect(await findByTestId('footer-layout')).toHaveAttribute(
                'data-show-full-screen',
                'false'
            );
        });

        it('keeps the expand control when the video plays inline', async () => {
            setProtocol('https:');

            const { findByTestId, container } = render(
                <BoostMediaPreview
                    credential={videoCredential}
                    openDetailsSideModal={vi.fn()}
                    handleShareBoost={vi.fn()}
                    onDotsClick={vi.fn()}
                    verifications={[]}
                />
            );

            await waitFor(() => expect(container.querySelector('iframe')).toBeInTheDocument());
            expect(await findByTestId('footer-layout')).toHaveAttribute(
                'data-show-full-screen',
                'true'
            );
        });
    });
});
