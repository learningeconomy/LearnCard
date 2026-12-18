import { describe, expect, it } from 'vitest';
import {
    RecognitionTemplatePreviewInputValidator,
    RecognitionTemplatePreviewResultValidator,
} from '@learncard/types';

import { previewRecognitionTemplate } from './recognition-template-preview';

const badge = {
    name: 'L4 • Reliability Improvement',
    description: 'Improved the reliability of a service the team maintains.',
    criteria: {
        narrative: 'Link a merged PR with a regression test and explain the improvement.',
        id: 'https://example.org/engineering/ladder#l4',
    },
    image: 'https://example.org/badges/reliability.png',
    alignment: [
        {
            targetName: 'Prevent repeat incidents',
            targetUrl: 'urn:example:skills:reliability',
            targetFramework: 'Engineering ladder',
            targetCode: 'L4',
        },
    ],
    ctid: 'CE-01234567-89AB-CDEF-0123-456789ABCDEF',
};

describe('previewRecognitionTemplate', () => {
    it('returns a deterministic badge preview with criteria, artwork, and skill alignments', () => {
        const input = { ...badge, name: `  ${badge.name}  ` };
        const result = previewRecognitionTemplate(input);

        expect(result).toEqual({ valid: true, preview: badge });
        expect(RecognitionTemplatePreviewResultValidator.parse(result)).toEqual(result);
        expect(previewRecognitionTemplate(input)).toEqual(result);
        expect(input.name).toBe(`  ${badge.name}  `);
    });

    it('reports field paths for correctable errors sent through the input schema', () => {
        const input = {
            ...badge,
            name: ' ',
            criteria: { ...badge.criteria, id: 'mailto:someone@example.org' },
            alignment: [{ ...badge.alignment[0], targetUrl: 'data:text/plain,invalid' }],
            ctid: 'unregistered',
        };
        const result = previewRecognitionTemplate(
            RecognitionTemplatePreviewInputValidator.parse(input)
        );

        expect(result.valid).toBe(false);
        if (result.valid) throw new Error('Expected validation errors');

        expect(result.errors).toMatchObject([
            { path: 'name', code: 'name_required' },
            { path: 'criteria.id', code: 'invalid_url' },
            { path: 'alignment.0.targetUrl', code: 'invalid_url' },
            { path: 'ctid', code: 'invalid_ctid' },
        ]);
        expect(RecognitionTemplatePreviewResultValidator.parse(result)).toEqual(result);
    });

    it.each([
        {
            path: 'criteria.id',
            code: 'invalid_url',
            fields: { criteria: { ...badge.criteria, id: 'relative-criteria' } },
        },
        {
            path: 'alignment.0.targetUrl',
            code: 'invalid_url',
            fields: {
                alignment: [{ ...badge.alignment[0], targetUrl: 'relative-skill-reference' }],
            },
        },
        {
            path: 'criteria.id',
            code: 'invalid_url',
            fields: { criteria: { ...badge.criteria, id: 'ftp://example.org/criteria' } },
        },
        {
            path: 'alignment.0.targetUrl',
            code: 'invalid_url',
            fields: {
                alignment: [{ ...badge.alignment[0], targetUrl: 'mailto:skill@example.org' }],
            },
        },
        { path: 'ctid', code: 'invalid_ctid', fields: { ctid: 'unregistered' } },
    ])('rejects invalid $path in a successful preview', ({ path, code, fields }) => {
        const preview = { ...badge, ...fields };

        expect(previewRecognitionTemplate(preview)).toMatchObject({
            valid: false,
            errors: [{ path, code }],
        });
        expect(
            RecognitionTemplatePreviewResultValidator.safeParse({ valid: true, preview })
        ).toMatchObject({
            success: false,
        });
    });

    it('returns correctable errors for missing rubric criteria and unsupported fields', () => {
        const result = previewRecognitionTemplate({
            ...badge,
            name: ' ',
            criteria: { narrative: ' ', id: 'relative-criteria', override: true },
            alignment: [{ ...badge.alignment[0], targetUrl: 'mailto:skill@example.org' }],
            ctid: 'unregistered',
            image: 'javascript:void(0)',
            issuer: 'did:example:untrusted',
        });

        expect(result.valid).toBe(false);
        if (result.valid) throw new Error('Expected validation errors');

        expect(result.errors).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ path: 'name', code: 'name_required' }),
                expect.objectContaining({ path: 'criteria.narrative', code: 'invalid_field' }),
                expect.objectContaining({ path: 'criteria.id', code: 'invalid_url' }),
                expect.objectContaining({ path: 'alignment.0.targetUrl', code: 'invalid_url' }),
                expect.objectContaining({ path: 'ctid', code: 'invalid_ctid' }),
                expect.objectContaining({ path: 'criteria.override', code: 'invalid_field' }),
                expect.objectContaining({ path: 'image', code: 'invalid_field' }),
                expect.objectContaining({ path: 'issuer', code: 'invalid_field' }),
            ])
        );
    });
});
