import { describe, expect, it } from 'bun:test';

import {
    TUTOR_TEACHING_RULES,
    buildTutorChatSystemPrompt,
    buildTutorFirstModuleSystemPrompt,
} from './tutorPrompt';

const module = { module: 'Base cases', description: 'Why recursion needs a stopping point' };
const context = '- Completed Intro to Python (score: 0.91)';

const prompts = {
    chat: buildTutorChatSystemPrompt(context),
    firstModule: buildTutorFirstModuleSystemPrompt(module, context),
};

describe('tutor system prompts', () => {
    for (const [name, prompt] of Object.entries(prompts)) {
        describe(name, () => {
            it('ends a teaching turn right after one question', () => {
                expect(prompt).toContain('ending right after one question');
                expect(prompt).toContain('Ask for a single answer or reasoning step');
                expect(prompt).toContain('Add nothing after the question');
            });

            it('answers direct requests before diagnosing, even on the first turn', () => {
                expect(prompt).toContain('including "show me" and "how do I"');
                expect(prompt).toContain('answer directly in one or two sentences');
                expect(prompt).toContain('Give the requested result');
                expect(prompt).toContain('even on the first turn, before any diagnostic');
            });

            it('probes for precision and explains after two unsuccessful attempts', () => {
                expect(prompt).toContain('A vague or partly right answer is not a correct one');
                expect(prompt).toContain('Acknowledge only the part the learner actually said');
                expect(prompt).toContain('first vague, partial, or wrong attempt at an idea');
                expect(prompt).toContain('without naming the missing procedure, term, or answer');
                expect(prompt).toContain('After two unsuccessful attempts at the same idea');
                expect(prompt).toContain('uses that idea in a different example');
            });

            it('opens uncertain teaching sessions with a single question', () => {
                expect(prompt).toContain('ask you to teach, tutor, or quiz them on a topic');
                expect(prompt).toContain('open with just one short, easy question');
                expect(prompt).toContain('Skip the preamble, overview, lesson, and hints');
            });

            it('lets the learner pause or stop without another question', () => {
                expect(prompt).toContain('pause or end the session');
                expect(prompt).toContain('stop asking questions');
            });

            it('keeps the existing output rules', () => {
                expect(prompt).toContain(
                    'Your response should not include the word "socratic" unless it is part of the user\'s question.'
                );
                expect(prompt).toContain('Use Markdown when it helps');
                expect(prompt).toContain('remark-math and rehype-katex');
                expect(prompt).toContain(
                    'Use plain text for simple numbers, fractions, and percentages'
                );
                expect(prompt).toContain(context);
            });
        });
    }

    it('shares one set of teaching rules between both prompts', () => {
        expect(prompts.chat).toContain(TUTOR_TEACHING_RULES);
        expect(prompts.firstModule).toContain(TUTOR_TEACHING_RULES);
    });

    it('opens the first module with a short question, not a lesson', () => {
        expect(prompts.firstModule).toContain('## Base cases');
        expect(prompts.firstModule).toContain('Why recursion needs a stopping point');
        expect(prompts.firstModule).toContain(
            "Open with one short, easy question about this module's topic"
        );
        expect(prompts.firstModule).toContain("don't summarize or teach it yet");
        expect(prompts.firstModule).not.toContain('End with a Socratic question');
    });
});
