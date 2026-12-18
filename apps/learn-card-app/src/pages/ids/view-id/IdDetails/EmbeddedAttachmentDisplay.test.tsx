import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { VC } from '@learncard/types';

import BoostSideMenuMediaDetails from '../../../../components/boost/boostCMS/BoostPreview/BoostSideMenuMediaDetails';
import MediaAttachmentsBox from './MediaAttachmentBoxCerts';
import ClrTranscriptEvidenceList from '../../../../components/clr-transcript/ClrTranscriptEvidenceList';
import { normalizeClrCredential } from 'learn-card-base/helpers/credentials/clr/normalize';

const { openAttachmentUrlMock, resolvePdfDocumentResourceMock } = vi.hoisted(() => ({
    openAttachmentUrlMock: vi.fn(),
    resolvePdfDocumentResourceMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('learn-card-base', () => ({
    BoostMediaOptionsEnum: {
        photo: 'photo',
        document: 'document',
        video: 'video',
    },
    CertificateDisplayIcon: () => <svg aria-hidden="true" />,
    getAttachmentTypeIcon: () => ({
        AttachmentIcon: () => <svg aria-hidden="true" />,
        title: 'Document',
    }),
}));

vi.mock('@learncard/react', () => ({
    Lightbox: () => null,
}));

vi.mock('../../../../theme/hooks/useTheme', () => ({
    default: () => ({ colors: { defaults: { primaryColor: 'emerald-600' } } }),
}));

vi.mock('./helpers/pdfDocumentResource.helpers', () => ({
    resolvePdfDocumentResource: resolvePdfDocumentResourceMock,
}));

vi.mock('learn-card-base/helpers/credentials/clr/helpers', () => ({
    openAttachmentUrl: openAttachmentUrlMock,
}));

const CERTIFICATE_DATA = 'data:application/pdf;base64,Y2VydGlmaWNhdGU=';

const embeddedDocument = {
    title: 'certificate.pdf',
    fileName: 'certificate.pdf',
    fileSize: '1 KB',
    fileType: 'PDF',
    type: 'document',
    data: CERTIFICATE_DATA,
};

describe('embedded certificate attachment display', () => {
    beforeEach(() => {
        openAttachmentUrlMock.mockReset();
        resolvePdfDocumentResourceMock.mockClear();
    });
    it('opens a data-only attachment from standard credential details', async () => {
        // The persisted attachment intentionally has data instead of a public URL.
        const attachment = embeddedDocument as unknown as NonNullable<
            React.ComponentProps<typeof MediaAttachmentsBox>['attachments']
        >[number];

        render(
            <MediaAttachmentsBox
                attachments={[attachment]}
                getFileMetadata={() => ({ fileExtension: 'pdf', sizeInBytes: 11 })}
            />
        );

        const attachmentButton = await screen.findByRole('button', { name: /certificate\.pdf/i });
        fireEvent.click(attachmentButton);

        await waitFor(() => {
            expect(openAttachmentUrlMock).toHaveBeenCalledWith(CERTIFICATE_DATA, 'certificate.pdf');
        });
    });

    it('opens a data-only attachment from the media display', async () => {
        // Minimal display fixture; proof fields are irrelevant to this view contract.
        const credential = {
            attachments: [embeddedDocument],
        } as unknown as VC;

        render(<BoostSideMenuMediaDetails credential={credential} />);
        fireEvent.click(screen.getByText('certificate.pdf'));

        await waitFor(() => {
            expect(openAttachmentUrlMock).toHaveBeenCalledWith(CERTIFICATE_DATA, 'certificate.pdf');
        });
    });
});

it('renders ordinary mapped evidence and portfolio URLs as links instead of videos', async () => {
    const getVideoMetadata = vi.fn();
    render(
        <MediaAttachmentsBox
            evidence={
                [
                    {
                        id: 'https://evidence.example.test/12',
                        type: ['Evidence'],
                        name: 'Evidence',
                    },
                    {
                        id: 'https://portfolio.example.test/ada',
                        type: ['Evidence'],
                        name: 'Portfolio',
                    },
                ] as never
            }
            getVideoMetadata={getVideoMetadata}
        />
    );
    const evidence = await screen.findByRole('button', { name: /Evidence.*link/i });
    expect(await screen.findByRole('button', { name: /Portfolio.*link/i })).toBeTruthy();
    expect(screen.queryByText('video')).toBeNull();
    expect(getVideoMetadata).not.toHaveBeenCalled();
    fireEvent.click(evidence);
    await waitFor(() =>
        expect(openAttachmentUrlMock).toHaveBeenCalledWith(
            'https://evidence.example.test/12',
            expect.any(String)
        )
    );
});

it('previews an opaque photo upload and a video in CLR evidence, with file and link actions', async () => {
    openAttachmentUrlMock.mockClear();
    const photo = 'https://media.example.test/UnM3HX';
    const video = 'https://media.example.test/interview.webm?token=example';
    const report = 'https://media.example.test/report.pdf';
    const evidence = normalizeClrCredential({
        type: ['VerifiableCredential', 'EndorsementCredential'],
        evidence: [
            { id: photo, name: 'Field journal photo', genre: 'photo' },
            { id: video, name: 'Field interview', genre: 'video' },
            { id: report, name: 'Report', genre: 'document' },
            { id: 'https://example.test/project', name: 'Project site', genre: 'link' },
            { name: 'Observation', narrative: 'Recorded during fieldwork.' },
        ],
    }).collection.evidence;

    render(<ClrTranscriptEvidenceList evidence={evidence} inline />);
    const photoLink = await screen.findByRole('link', { name: 'Field journal photo' });
    const preview = photoLink.querySelector('img');
    const caption = screen.getByText('Field journal photo');
    expect(preview).toHaveAttribute('src', photo);
    expect(caption.closest('a')).toBe(photoLink);
    expect(photoLink).toHaveAttribute('href', photo);
    expect(
        preview!.compareDocumentPosition(caption) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    const videoAction = screen.getByRole('button', { name: 'Field interview' });
    const videoPreview = videoAction.parentElement?.querySelector('video');
    expect(videoPreview).toHaveAttribute('src', video);
    expect(videoPreview).not.toHaveAttribute('controls');
    expect(videoPreview).toHaveProperty('muted', true);
    expect(screen.getByRole('button', { name: 'Project site' }).querySelector('img')).toBeNull();
    expect(screen.getByText('Recorded during fieldwork.')).toBeVisible();

    fireEvent.click(photoLink);
    await waitFor(() =>
        expect(openAttachmentUrlMock).toHaveBeenCalledWith(photo, expect.any(String))
    );
    openAttachmentUrlMock.mockClear();

    fireEvent.error(preview!);
    expect(photoLink.querySelector('img')).toBeNull();
    fireEvent.click(photoLink);
    await waitFor(() =>
        expect(openAttachmentUrlMock).toHaveBeenCalledWith(photo, expect.any(String))
    );
    fireEvent.click(videoAction);
    await waitFor(() =>
        expect(openAttachmentUrlMock).toHaveBeenCalledWith(video, expect.any(String))
    );
    fireEvent.click(screen.getByRole('button', { name: 'Report' }));
    await waitFor(() =>
        expect(openAttachmentUrlMock).toHaveBeenCalledWith(report, expect.any(String))
    );
});
