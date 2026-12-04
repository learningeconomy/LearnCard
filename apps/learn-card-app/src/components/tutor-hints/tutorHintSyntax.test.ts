import { describe, expect, it } from 'vitest';
import { prepareTutorHintMarkdown, toTutorHint } from './tutorHintSyntax';

describe('prepareTutorHintMarkdown', () => {
    it('leaves plain text unchanged', () => {
        expect(prepareTutorHintMarkdown('Hello there.')).toBe('Hello there.');
    });

    it('keeps complete annotations intact', () => {
        const s = 'via the {{NTT|Number Theoretic Transform}} method.';
        expect(prepareTutorHintMarkdown(s)).toBe(s);
    });

    it('escapes raw HTML inside complete annotations', () => {
        expect(prepareTutorHintMarkdown('a {{NTT|<img src=x onerror=alert(1)>}} b')).toBe(
            'a {{NTT|&lt;img src=x onerror=alert(1)&gt;}} b'
        );
    });

    it('hides a trailing partial annotation while streaming, showing only the term', () => {
        const streaming = { streaming: true };
        expect(prepareTutorHintMarkdown('Thanks to {{NT', streaming)).toBe('Thanks to NT');
        expect(prepareTutorHintMarkdown('Thanks to {{NTT|', streaming)).toBe('Thanks to NTT');
        expect(prepareTutorHintMarkdown('Thanks to {{NTT|Number Theo', streaming)).toBe(
            'Thanks to NTT'
        );
        expect(prepareTutorHintMarkdown('Thanks to {{', streaming)).toBe('Thanks to ');
    });

    it('leaves a trailing partial annotation literal unless streaming', () => {
        expect(prepareTutorHintMarkdown('What does {{term|description')).toBe(
            'What does {{term|description'
        );
        expect(prepareTutorHintMarkdown('What does {{term|description', { streaming: false })).toBe(
            'What does {{term|description'
        );
        expect(prepareTutorHintMarkdown('What does {{term|description', { streaming: true })).toBe(
            'What does term'
        );
    });

    it('leaves unclosed annotations that are not at the end alone', () => {
        expect(prepareTutorHintMarkdown('a {{NTT|def\nb c')).toBe('a {{NTT|def\nb c');
    });

    it('does not touch inline code or fenced code', () => {
        const inline = 'use `{{NTT|<b>x</b>}}` here';
        expect(prepareTutorHintMarkdown(inline)).toBe(inline);
        const fence = '```\n{{NTT|<b>x</b>}}\n```';
        expect(prepareTutorHintMarkdown(fence)).toBe(fence);
        expect(prepareTutorHintMarkdown('```\n{{NTT|par')).toBe('```\n{{NTT|par');
    });
});

describe('toTutorHint', () => {
    it('normalizes whitespace', () => {
        expect(toTutorHint(' NTT ', 'Number   Theoretic\nTransform')).toEqual({
            term: 'NTT',
            definition: 'Number Theoretic Transform',
        });
    });

    it('rejects empty term or definition', () => {
        expect(toTutorHint('', 'x')).toBeNull();
        expect(toTutorHint('x', '  ')).toBeNull();
    });

    it('caps long definitions', () => {
        const hint = toTutorHint('NTT', 'word '.repeat(100));
        expect(hint).not.toBeNull();
        expect(Array.from(hint!.definition).length).toBeLessThanOrEqual(240);
        expect(hint!.definition.endsWith('…')).toBe(true);
    });

    it('rejects overly long terms', () => {
        expect(toTutorHint('x'.repeat(61), 'def')).toBeNull();
    });
});
