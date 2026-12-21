import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (relative: string) => readFileSync(join(__dirname, relative), 'utf8');

const CHAT = '../new-ai-session/LearnCardAiChatBot/MessageWithQuestions.tsx';

/**
 * Wiring check: tutor hint parsing is opt-in per MarkdownRenderer, so only tutor output
 * should pass `tutorHints`, and only the live streaming tutor bubble should pass `streaming`.
 */
describe('tutor hint scoping in the AI Sessions chat', () => {
    it('enables hints for committed assistant messages but not learner messages', () => {
        const source = read(CHAT);
        const assistantStart = source.indexOf("if (message.role === 'assistant')");
        const learnerStart = source.indexOf('// User message');
        expect(assistantStart).toBeGreaterThan(-1);
        expect(learnerStart).toBeGreaterThan(assistantStart);
        const assistantBlock = source.slice(assistantStart, learnerStart);
        const learnerBlock = source.slice(learnerStart, source.indexOf('(oldProps, newProps)'));
        expect(assistantBlock).toContain('<MarkdownRenderer tutorHints>');
        expect(learnerBlock).toContain('<MarkdownRenderer>');
        expect(learnerBlock).not.toContain('tutorHints');
    });

    it('passes the streaming flag only from the live streaming tutor bubble', () => {
        const source = read(CHAT);
        const streamingStart = source.indexOf('export const StreamingMessage');
        expect(streamingStart).toBeGreaterThan(-1);
        const before = source.slice(0, streamingStart);
        const streamingBlock = source.slice(streamingStart);
        expect(streamingBlock).toMatch(/<MarkdownRenderer tutorHints streaming>/);
        expect(before).not.toMatch(/<MarkdownRenderer[^>]*\bstreaming\b/);
    });

    it('keeps hints off for content outside tutor chat output by default', () => {
        const renderer = read('../ai-assessment/AiAssessment/helpers/MarkdownRenderer.tsx');
        expect(renderer).toContain('tutorHints = false');
        const lazy = read('../ai-assessment/AiAssessment/helpers/LazyMarkdownRenderer.tsx');
        expect(lazy).toContain('tutorHints={tutorHints}');
        expect(lazy).toContain('streaming={streaming}');
    });
});
