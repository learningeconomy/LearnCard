import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VC } from '@learncard/types';
import { ClrEndorsementEntry } from './ClrEndorsementEntry';
import { setLocale } from '../../paraglide/runtime.js';

const confirm = vi.hoisted(() => vi.fn());
const qualification = vi.hoisted(() => ({ text: '' }));

vi.mock('learn-card-base', () => ({
    useConfirmation: () => confirm,
    useGetVCInfo: () => ({ issuerName: 'Jordan Rivera', endorsementComment: qualification.text }),
    UserProfilePicture: () => null,
}));
vi.mock('../clr-transcript/ClrTranscriptEvidenceList', () => ({ default: () => null }));

const endorsement = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiableCredential', 'EndorsementCredential'],
    issuer: 'did:example:jordan',
    credentialSubject: { id: 'urn:example:learning-record-item' },
    description: 'Maya documented the field readings clearly.',
} as VC;

const openActions = async () => {
    const trigger = screen.getByRole('button', { name: 'Actions for Jordan Rivera’s endorsement' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    await screen.findByRole('menu');
};

describe('CLR endorsement entry', () => {
    beforeEach(() => {
        setLocale('en', { reload: false });
        confirm.mockReset();
        qualification.text = '';
        vi.stubGlobal(
            'ResizeObserver',
            class {
                observe = vi.fn();
                disconnect = vi.fn();
            }
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    it('reads as ordinary content with no management or empty metadata for a shared viewer', () => {
        qualification.text = ' \n ';
        const { container } = render(
            <ul>
                <ClrEndorsementEntry endorsement={endorsement} />
            </ul>
        );
        expect(screen.getByText('Jordan Rivera')).toBeVisible();
        expect(screen.getByText('Maya documented the field readings clearly.')).toBeVisible();
        expect(screen.queryByText('Qualifications')).not.toBeInTheDocument();
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
        expect(screen.queryByText('Hidden')).not.toBeInTheDocument();
        expect(container.querySelector('time')).not.toBeInTheDocument();
        expect(screen.queryByText('·')).not.toBeInTheDocument();
    });

    it('offers Show for a hidden endorsement, and only deletes after confirmation', async () => {
        const onVisibilityChange = vi.fn().mockResolvedValue(true);
        const onDelete = vi.fn().mockResolvedValue(undefined);
        confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        render(
            <ul>
                <ClrEndorsementEntry
                    endorsement={{ ...endorsement, validFrom: '2026-05-18T15:30:00.000Z' }}
                    relationship={{ type: 'other', label: 'Field supervisor' }}
                    management={{ visible: false, onVisibilityChange, onDelete }}
                />
            </ul>
        );
        expect(screen.getByText('Field supervisor', { exact: true })).toBeVisible();
        expect(screen.getByText('May 18, 2026', { exact: true })).toHaveAttribute(
            'datetime',
            '2026-05-18T15:30:00.000Z'
        );
        expect(screen.queryByText('·')).not.toBeInTheDocument();
        expect(screen.getByText('Hidden')).toBeVisible();
        await openActions();
        fireEvent.click(screen.getByRole('menuitem', { name: 'Show endorsement' }));
        await waitFor(() => expect(onVisibilityChange).toHaveBeenCalledWith(true));

        await openActions();
        fireEvent.click(screen.getByRole('menuitem', { name: 'Delete endorsement…' }));
        await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
        expect(onDelete).not.toHaveBeenCalled();

        await openActions();
        fireEvent.click(screen.getByRole('menuitem', { name: 'Delete endorsement…' }));
        await waitFor(() => expect(onDelete).toHaveBeenCalledOnce());
    });
});
