import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TUTOR_HINT_GUIDANCE } from './tutorHintPrompt';

describe('TUTOR_HINT_GUIDANCE', () => {
    test('documents the {{term|definition}} syntax', () => {
        expect(TUTOR_HINT_GUIDANCE).toContain('{{term|short definition}}');
        expect(TUTOR_HINT_GUIDANCE).toContain('{{NTT|Number Theoretic Transform');
    });

    test('keeps hints sparse and avoids re-hinting known terms', () => {
        expect(TUTOR_HINT_GUIDANCE).toContain('only the first time it appears');
        expect(TUTOR_HINT_GUIDANCE).toContain('at most 2 hints per message');
        expect(TUTOR_HINT_GUIDANCE).toContain('Never hint a term the learner just used correctly');
    });

    test('is included in both tutor system prompts in the websocket handler', () => {
        const source = readFileSync(join(import.meta.dir, '../websocket/index.ts'), 'utf8');
        expect(source.match(/\$\{TUTOR_HINT_GUIDANCE\}/g)?.length).toBe(2);
    });
});
