// @vitest-environment jsdom

import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { VC } from '@learncard/types';
import type { BoostCMSMediaAttachment } from '../boost/boost';
import { setExternalUrlOpener } from '../../../../react-learn-card/src/helpers/externalUrl.helpers';
import { VCDisplayCard2 as RealVCDisplayCard2 } from '../../../../react-learn-card/src/components/VCDisplayCard2/VCDisplayCard2';

const mocks = vi.hoisted(() => ({
    displayCard: vi.fn((_props: unknown): React.ReactNode => null),
    verifyCredential: vi.fn(),
}));

vi.mock('@learncard/react', () => ({
    VCDisplayCard2: (props: unknown) => mocks.displayCard(props),
}));
vi.mock('react-flip-toolkit', () => ({
    Flipper: ({ children }: React.PropsWithChildren) => <>{children}</>,
    Flipped: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));
vi.mock('../id/IDDisplayCard', () => ({ default: () => null }));
vi.mock('./FamilyBoostPreview/FamilyBoostPreview', () => ({ default: () => null }));
vi.mock('learn-card-base/hooks/useVerifyCredential', () => ({
    default: () => ({ verifyCredential: mocks.verifyCredential }),
}));
vi.mock('learn-card-base/hooks/useRegistry', () => ({
    useKnownDIDRegistry: () => ({ data: undefined }),
}));
vi.mock('learn-card-base/hooks/useGetCurrentUser', () => ({ default: () => undefined }));
vi.mock('learn-card-base/hooks/useGetVCInfo', () => ({
    useGetVCInfo: () => ({
        issuerName: 'Resolved Issuer',
        issuerDid: 'did:key:resolved-issuer',
        issueeName: 'urn:sha256:endorsement-target',
        title: 'Endorsement of First Aid',
        achievementType: 'Achievement',
        formattedAchievementType: 'Achievement',
        displayType: 'badge',
    }),
}));
vi.mock('learn-card-base', () => ({
    BoostCategoryOptionsEnum: {
        id: 'ID',
        membership: 'Membership',
        globalAdminId: 'Global Admin ID',
        nationalNetworkAdminId: 'National Network Admin ID',
        troopLeaderId: 'Troop Leader ID',
        scoutId: 'Scout ID',
        family: 'Family',
        socialBadge: 'Social Badge',
        achievement: 'Achievement',
        learningHistory: 'Learning History',
        workHistory: 'Work History',
        accomplishment: 'Accomplishment',
    },
    BrandingEnum: { learncard: 'learncard', scoutPass: 'scoutPass' },
    CredentialBadge: () => null,
    CredentialSubjectDisplay: () => null,
}));
vi.mock('learn-card-base/helpers/lifecycleVerification.helpers', () => ({
    applyLifecycleStatusToVerifications: (items: unknown[]) => items,
}));
vi.mock('learn-card-base/helpers/credentialHelpers', async importOriginal => {
    const actual = await importOriginal<typeof import('../../helpers/credentialHelpers')>();
    return {
        unwrapBoostCredential: actual.unwrapBoostCredential,
        getRenderableEvidenceAttachments: actual.getRenderableEvidenceAttachments,
        getDefaultCategoryForCredential: () => 'Social Badge',
    };
});
vi.mock('learn-card-base/helpers/credentials/ids', () => ({
    ID_CARD_DISPLAY_TYPES: { PermanentResidentCard: 'PermanentResidentCard' },
}));
vi.mock('learn-card-base/helpers/didHelpers', () => ({ formatDid: (did: string) => did }));
vi.mock('../../helpers/openAttachmentUrl', () => ({ openAttachmentUrl: vi.fn() }));
vi.mock('../CredentialBadge/CredentialIssuerPopover', () => ({
    default: () => null,
    useCredentialIssuerPopover: () => ({
        credentialIssuerPopoverProps: {},
        openCredentialIssuerPopover: vi.fn(),
    }),
}));

import VCDisplayCardWrapper2 from './VCDisplayCardWrapper2';

const endorsement = {
    '@context': ['https://www.w3.org/2018/credentials/v1'],
    type: ['VerifiableCredential', 'EndorsementCredential'],
    issuer: 'did:key:endorser',
    issuanceDate: '2026-09-18T00:00:00.000Z',
    credentialSubject: { id: 'urn:sha256:endorsement-target' },
} as unknown as VC;

describe('VCDisplayCardWrapper2', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.displayCard.mockImplementation(() => null);
    });

    afterEach(cleanup);

    it('passes the inner award date and issuance date to the renderer for a certified boost', () => {
        const innerCredential = { ...endorsement, awardedDate: '2027-10-01T00:00:00Z' };
        const wrappedCredential = {
            ...endorsement,
            type: ['VerifiableCredential', 'CertifiedBoostCredential'],
            issuanceDate: '2026-10-26T12:00:00Z',
            awardedDate: '2028-01-01T00:00:00Z',
            boostCredential: innerCredential,
        } as unknown as VC;

        render(
            <VCDisplayCardWrapper2 credential={wrappedCredential} categoryType="Social Badge" />
        );

        const displayProps = mocks.displayCard.mock.calls.at(-1)?.[0] as { credential: VC };
        expect(displayProps.credential).toEqual(expect.objectContaining(innerCredential));
        expect(displayProps.credential.awardedDate).toBe('2027-10-01T00:00:00Z');
        expect(displayProps.credential.issuanceDate).toBe(endorsement.issuanceDate);
        expect(displayProps.credential.boostCredential).toBeUndefined();
    });

    it('forwards endorsement identity overrides to the final credential card', () => {
        const issuerImage = <span>Issuer image</span>;

        render(
            <VCDisplayCardWrapper2
                credential={endorsement}
                categoryType="Social Badge"
                issueeOverride="did:key:endorser"
                issuerOverride="Endorser Profile"
                subjectImageComponent={issuerImage}
            />
        );

        const displayProps = mocks.displayCard.mock.calls.at(-1)?.[0] as {
            credential: VC;
            issueeOverride?: string;
            issuerOverride?: string;
            subjectImageComponent?: React.ReactNode;
        };

        expect(displayProps.credential.credentialSubject).toEqual({
            id: 'urn:sha256:endorsement-target',
        });
        expect(displayProps.issueeOverride).toBe('did:key:endorser');
        expect(displayProps.issuerOverride).toBe('Endorser Profile');
        expect(displayProps.subjectImageComponent).toBe(issuerImage);
    });

    describe('evidence media presentation', () => {
        const evidenceUrl = 'https://images.example.test/evidence.jpg';
        const attachments = [
            {
                type: 'photo',
                title: 'Attachment',
                url: 'https://images.example.test/attachment.jpg',
            },
        ];
        const evidence = [
            { type: ['Evidence'], genre: 'photo', name: 'Photo evidence', id: evidenceUrl },
        ];

        const makeCredential = (fields: Record<string, unknown> = {}): VC => ({
            '@context': [
                'https://www.w3.org/2018/credentials/v1',
                'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
            ],
            type: ['VerifiableCredential', 'OpenBadgeCredential'],
            issuer: 'did:example:issuer',
            issuanceDate: '2026-09-18T00:00:00Z',
            credentialSubject: { id: 'did:example:holder', achievement: { name: 'First Aid' } },
            display: { displayType: 'badge' },
            proof: {
                type: 'Ed25519Signature2020',
                created: '2026-09-18T00:00:00Z',
                proofPurpose: 'assertionMethod',
                verificationMethod: 'did:example:issuer#key-1',
                proofValue: 'zExample',
            },
            ...fields,
        });

        const freezeDeep = (value: unknown): void => {
            if (!value || typeof value !== 'object') return;
            Object.values(value).forEach(freezeDeep);
            Object.freeze(value);
        };

        it.each([
            ['evidence only', { evidence }, evidenceUrl],
            ['singleton evidence', { evidence: evidence[0] }, evidenceUrl],
            [
                'uppercase evidence',
                { evidence: evidence.map(item => ({ ...item, genre: 'PHOTO' })) },
                evidenceUrl,
            ],
            [
                'mixed-case evidence',
                { evidence: evidence.map(item => ({ ...item, genre: 'pHoTo' })) },
                evidenceUrl,
            ],
            ['attachments only', { attachments }, attachments[0].url],
            ['both fields', { attachments, evidence }, attachments[0].url],
            ['empty attachments', { attachments: [], evidence }, evidenceUrl],
        ])(
            'renders and opens photos for %s without changing the signed input',
            async (_label, fields, expectedUrl) => {
                mocks.displayCard.mockImplementation(props => (
                    <RealVCDisplayCard2
                        {...(props as React.ComponentProps<typeof RealVCDisplayCard2>)}
                    />
                ));
                const credential = makeCredential(fields);
                const original = JSON.stringify(credential);
                freezeDeep(credential);

                const { container } = render(<VCDisplayCardWrapper2 credential={credential} />);

                expect(screen.queryByRole('heading', { name: 'Media Attachments' })).toBeNull();
                fireEvent.click(screen.getByRole('button', { name: 'Details' }));

                expect(screen.getByRole('heading', { name: 'Media Attachments' })).toBeTruthy();
                const thumbnail = container.querySelector<HTMLImageElement>(
                    '.media-attachment.photo img'
                );
                expect(thumbnail?.getAttribute('src')).toBe(expectedUrl);
                expect(container.querySelectorAll('.media-attachment.photo')).toHaveLength(1);
                fireEvent.click(thumbnail!.closest('button')!);
                // The real lightbox renders into a portal outside the card container.
                await waitFor(() =>
                    expect(document.querySelectorAll(`img[src="${expectedUrl}"]`)).toHaveLength(2)
                );
                const lightboxImage = document.querySelector<HTMLImageElement>(
                    `img[src="${expectedUrl}"][alt=""]`
                );
                expect(lightboxImage).toBeTruthy();
                fireEvent.keyDown(window, { key: 'Escape' });
                expect(document.querySelectorAll(`img[src="${expectedUrl}"]`)).toHaveLength(1);

                await waitFor(() =>
                    expect(mocks.verifyCredential).toHaveBeenCalledWith(
                        credential,
                        expect.any(Function)
                    )
                );
                expect(mocks.verifyCredential.mock.calls[0][0]).toBe(credential);
                expect(JSON.stringify(credential)).toBe(original);
                const presented = (mocks.displayCard.mock.calls.at(-1)?.[0] as { credential: VC })
                    .credential;
                expect(presented.proof).toBe(credential.proof);
                expect(presented.evidence).toBe(credential.evidence);
                if (credential.attachments?.length)
                    expect(presented.attachments).toBe(credential.attachments);
                else expect(presented).not.toBe(credential);
            }
        );

        it.each([
            {},
            { attachments: [], evidence: [] },
            { rawArtifact: { data: 'data:image/png;base64,AAAA', fileType: 'PNG' } },
        ])('omits the media section without attachments or evidence (%j)', fields => {
            mocks.displayCard.mockImplementation(props => (
                <RealVCDisplayCard2
                    {...(props as React.ComponentProps<typeof RealVCDisplayCard2>)}
                />
            ));
            render(
                <VCDisplayCardWrapper2
                    credential={makeCredential(fields)}
                    isFrontOverride={false}
                />
            );
            expect(screen.queryByRole('heading', { name: 'Media Attachments' })).toBeNull();
        });

        it('offers a working external opener for evidence-only direct video', async () => {
            mocks.displayCard.mockImplementation(props => (
                <RealVCDisplayCard2
                    {...(props as React.ComponentProps<typeof RealVCDisplayCard2>)}
                />
            ));
            const url = 'https://media.example.test/evidence.mp4';
            const opened: string[] = [];
            setExternalUrlOpener(value => {
                opened.push(value);
            });
            const credential = makeCredential({
                evidence: [{ type: ['Evidence'], genre: 'VIDEO', id: url }],
            });
            const original = JSON.stringify(credential);
            freezeDeep(credential);
            try {
                const { container } = render(
                    <VCDisplayCardWrapper2 credential={credential} isFrontOverride={false} />
                );
                const thumbnail =
                    container.querySelector<HTMLButtonElement>('.media-attachment.video');
                expect(thumbnail).toBeTruthy();
                fireEvent.click(thumbnail!);
                fireEvent.click(await screen.findByRole('button', { name: 'Open Video' }));
                expect(opened).toEqual([url]);
                expect(JSON.stringify(credential)).toBe(original);
                expect(mocks.verifyCredential).toHaveBeenCalledWith(
                    credential,
                    expect.any(Function)
                );
            } finally {
                setExternalUrlOpener(undefined);
            }
        });

        it.each([
            ['a string', 'not-an-array'],
            ['an array-like object', { length: 1 }],
            ['malformed singleton evidence', { genre: 'photo', id: evidenceUrl }],
            ['null evidence', null],
            ['null entries', [null]],
            ['missing genre', [{ id: evidenceUrl }]],
            ['unsupported genre', [{ genre: 'text', id: evidenceUrl }]],
            ['missing URL', [{ genre: 'photo' }]],
            ['empty URL', [{ genre: 'photo', id: '' }]],
            ['whitespace URL', [{ genre: 'photo', id: '   ' }]],
            ['malformed URL', [{ genre: 'photo', id: 'not a URL' }]],
            ['malformed absolute URL', [{ genre: 'photo', id: 'https://' }]],
            ['unsupported URL protocol', [{ genre: 'photo', id: 'javascript:void(0)' }]],
            ['relative photo', [{ genre: 'photo', id: '/photo.jpg' }]],
            [
                'protocol-relative photo',
                [{ genre: 'photo', id: '//images.example.test/photo.jpg' }],
            ],
            ['blob photo', [{ genre: 'photo', id: 'blob:https://example.test/photo' }]],
            ['inline photo', [{ genre: 'photo', id: 'data:image/png;base64,AAAA' }]],
            ['HTML document', [{ genre: 'document', id: 'data:text/html;base64,PHNjcmlwdD4=' }]],
            ['HTML link', [{ genre: 'link', id: 'data:text/html;base64,PHNjcmlwdD4=' }]],
            ['SVG photo', [{ genre: 'photo', id: 'data:image/svg+xml;base64,PHN2Zz4=' }]],
            ['inline PDF', [{ genre: 'document', id: 'data:application/pdf;base64,JVBERg==' }]],
        ])('omits unusable derived media for %s', async (_label, invalidEvidence) => {
            mocks.displayCard.mockImplementation(props => (
                <RealVCDisplayCard2
                    {...(props as React.ComponentProps<typeof RealVCDisplayCard2>)}
                />
            ));
            const credential = makeCredential({ evidence: invalidEvidence });
            const original = JSON.stringify(credential);
            freezeDeep(credential);
            const { container } = render(
                <VCDisplayCardWrapper2 credential={credential} isFrontOverride={false} />
            );

            expect(screen.queryByRole('heading', { name: 'Media Attachments' })).toBeNull();
            expect(container.querySelector('.media-attachment')).toBeNull();
            const presented = (mocks.displayCard.mock.calls.at(-1)?.[0] as { credential: VC })
                .credential;
            expect(presented).toBe(credential);
            expect(JSON.stringify(credential)).toBe(original);
            await waitFor(() =>
                expect(mocks.verifyCredential).toHaveBeenCalledWith(
                    credential,
                    expect.any(Function)
                )
            );
        });

        it('keeps valid evidence media when mixed with unusable entries', async () => {
            mocks.displayCard.mockImplementation(props => (
                <RealVCDisplayCard2
                    {...(props as React.ComponentProps<typeof RealVCDisplayCard2>)}
                />
            ));
            const credential = makeCredential({
                evidence: [
                    null,
                    { genre: 'text', id: evidenceUrl },
                    { genre: 'photo' },
                    { genre: 'document', id: 'data:text/html;base64,PHNjcmlwdD4=' },
                    { genre: 'photo', id: 'blob:https://example.test/photo' },
                    ...evidence,
                ],
            });
            const original = JSON.stringify(credential);
            freezeDeep(credential);
            const { container } = render(
                <VCDisplayCardWrapper2 credential={credential} isFrontOverride={false} />
            );
            expect(container.querySelectorAll('.media-attachment.photo')).toHaveLength(1);
            expect(container.querySelector('img')?.getAttribute('src')).toBe(evidenceUrl);
            const presented = (mocks.displayCard.mock.calls.at(-1)?.[0] as { credential: VC })
                .credential;
            expect(presented.evidence).toBe(credential.evidence);
            expect(presented.proof).toBe(credential.proof);
            expect(JSON.stringify(credential)).toBe(original);
            await waitFor(() => expect(mocks.verifyCredential).toHaveBeenCalled());
        });

        it('preserves existing attachments without filtering them or inspecting malformed evidence', () => {
            const existingAttachments = [{ type: 'custom', url: '' }];
            const credential = makeCredential({
                attachments: existingAttachments,
                evidence: 'invalid',
            });
            freezeDeep(credential);
            render(<VCDisplayCardWrapper2 credential={credential} />);
            const presented = (mocks.displayCard.mock.calls.at(-1)?.[0] as { credential: VC })
                .credential;
            expect(presented).toBe(credential);
            expect(presented.attachments).toBe(existingAttachments);
        });

        it.each(['link', 'document', 'video'])(
            'normalizes unexpected %s evidence titles before rendering',
            async genre => {
                mocks.displayCard.mockImplementation(props => (
                    <RealVCDisplayCard2
                        {...(props as React.ComponentProps<typeof RealVCDisplayCard2>)}
                    />
                ));
                const credential = makeCredential({
                    evidence: [
                        { genre, id: evidenceUrl, name: { unexpected: 'object' } },
                        { genre, id: evidenceUrl, name: 42 },
                        { genre, id: evidenceUrl, name: ['unexpected'] },
                        { genre, id: evidenceUrl, name: 'Valid title' },
                    ],
                });
                const original = JSON.stringify(credential);
                freezeDeep(credential);
                render(<VCDisplayCardWrapper2 credential={credential} isFrontOverride={false} />);
                const presented = (mocks.displayCard.mock.calls.at(-1)?.[0] as { credential: VC })
                    .credential;
                expect(
                    presented.attachments?.map(
                        (attachment: BoostCMSMediaAttachment) => attachment.title
                    )
                ).toEqual(['', '', '', 'Valid title']);
                expect(screen.getByText('Valid title')).toBeTruthy();
                expect(presented.evidence).toBe(credential.evidence);
                expect(presented.proof).toBe(credential.proof);
                expect(JSON.stringify(credential)).toBe(original);
                await waitFor(() =>
                    expect(mocks.verifyCredential).toHaveBeenCalledWith(
                        credential,
                        expect.any(Function)
                    )
                );
            }
        );

        it.each([
            ['photo', evidenceUrl],
            ['video', 'https://media.example.test/video.mp4'],
            ['document', 'https://media.example.test/document.pdf'],
            ['link', 'https://example.test/portfolio'],
            ['photo', 'http://images.example.test/photo.jpg'],
        ])('retains supported %s evidence at %s', (genre, url) => {
            render(
                <VCDisplayCardWrapper2
                    credential={makeCredential({ evidence: [{ genre, url }] })}
                />
            );
            const presented = (mocks.displayCard.mock.calls.at(-1)?.[0] as { credential: VC })
                .credential;
            expect(presented.attachments).toEqual([expect.objectContaining({ type: genre, url })]);
        });

        it.each(['certificate', 'id'])('preserves %s Details media rendering', displayType => {
            mocks.displayCard.mockImplementation(props => (
                <RealVCDisplayCard2
                    {...(props as React.ComponentProps<typeof RealVCDisplayCard2>)}
                />
            ));
            const credential = makeCredential({ attachments, display: { displayType } });
            const { container } = render(
                <VCDisplayCardWrapper2 credential={credential} isFrontOverride={false} />
            );
            expect(container.querySelector(`img[src="${attachments[0].url}"]`)).toBeTruthy();
            const presented = (mocks.displayCard.mock.calls.at(-1)?.[0] as { credential: VC })
                .credential;
            expect(presented).toBe(credential);
            expect(presented.display?.displayType).toBe(displayType);
        });

        it('derives evidence even when the display type also needs normalization', () => {
            const credential = makeCredential({ evidence, display: undefined });
            render(
                <VCDisplayCardWrapper2
                    credential={credential}
                    skipVerification
                    verificationItems={[]}
                />
            );
            const presented = (mocks.displayCard.mock.calls.at(-1)?.[0] as { credential: VC })
                .credential;
            expect(presented.attachments).toEqual([
                expect.objectContaining({
                    type: 'photo',
                    title: 'Photo evidence',
                    url: evidenceUrl,
                }),
            ]);
            expect(presented.display?.displayType).toBe('badge');
            expect(credential.attachments).toBeUndefined();
            expect(credential.display).toBeUndefined();
            expect(mocks.verifyCredential).not.toHaveBeenCalled();
        });
    });
});

it('does not reverify when the authoring preview supplies its own verification presentation', () => {
    mocks.verifyCredential.mockClear();
    render(
        <VCDisplayCardWrapper2
            credential={endorsement}
            categoryType="Social Badge"
            skipVerification
            verificationItems={[]}
            customFooterComponent={<span>Preview</span>}
        />
    );
    expect(mocks.verifyCredential).not.toHaveBeenCalled();
    expect(mocks.displayCard.mock.calls.at(-1)?.[0]).toEqual(
        expect.objectContaining({
            verificationItems: [],
            customFooterComponent: expect.anything(),
        })
    );
});
