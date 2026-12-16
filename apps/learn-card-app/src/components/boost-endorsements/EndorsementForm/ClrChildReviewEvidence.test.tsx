import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { UnsignedVC } from '@learncard/types';
import { ClrChildReviewEvidence } from './ClrChildReviewEvidence';

vi.mock('../../../paraglide/messages.js', () => ({
    'endorsement.child.supportingEvidence': () => 'Supporting evidence',
    'clrRenderer.evidence': () => 'Evidence',
}));

const item: UnsignedVC = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    id: 'urn:uuid:selected',
    issuer: 'did:example:college',
    credentialSubject: { id: 'did:example:learner' },
};

describe('CLR child request evidence', () => {
    it('separates narrative, resource links and identifiers in a single list', () => {
        render(
            <ClrChildReviewEvidence
                credential={{
                    ...item,
                    evidence: [
                        {
                            type: ['Evidence'],
                            name: 'Observation',
                            description: 'Three field visits.',
                        },
                        {
                            type: ['Evidence'],
                            id: 'https://example.test/final-report.pdf',
                            name: 'Final report',
                            description: 'Sampling results.',
                        },
                        { type: ['Evidence'], id: 'urn:uuid:evaluation', name: 'Evaluation' },
                        { type: ['Evidence'], id: 'javascript:alert(1)', name: 'Untrusted URL' },
                    ],
                }}
            />
        );

        expect(screen.getByRole('heading', { name: 'Supporting evidence' })).toBeVisible();
        const list = within(screen.getByRole('list'));
        expect(list.getByText('Three field visits.')).toBeVisible();
        expect(list.getByText('Sampling results.')).toBeVisible();
        expect(list.getByRole('link', { name: 'Final report' })).toHaveAttribute(
            'href',
            'https://example.test/final-report.pdf'
        );
        expect(list.getByText('Evaluation')).toBeVisible();
        expect(list.getByText('Untrusted URL')).toBeVisible();
        expect(list.getAllByRole('link')).toHaveLength(1);
    });

    it('does not substitute records reached through the item when its own evidence is absent', () => {
        render(
            <ClrChildReviewEvidence
                credential={{
                    ...item,
                    credentialSubject: {
                        id: 'did:example:learner',
                        verifiableCredential: [
                            {
                                ...item,
                                id: 'urn:uuid:related',
                                evidence: [{ type: ['Evidence'], name: 'Unrelated observation' }],
                            },
                        ],
                    },
                }}
            />
        );

        expect(
            screen.queryByRole('heading', { name: 'Supporting evidence' })
        ).not.toBeInTheDocument();
        expect(screen.queryByText('Unrelated observation')).not.toBeInTheDocument();
    });
});
