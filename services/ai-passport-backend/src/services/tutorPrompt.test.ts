import { describe, expect, it } from 'bun:test';

import { TUTOR_HINT_GUIDANCE } from './tutorHintPrompt';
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
            it('ends each turn right after one question', () => {
                expect(prompt).toContain('ending right after one question');
                expect(prompt).toContain('Ask exactly one question per turn');
                expect(prompt).toContain('no hints, no example answers, no extra teaching');
            });

            it('no longer answers every question with a question', () => {
                expect(prompt).not.toContain('always answering every question with a question');
                expect(prompt).not.toContain('better to start with some');
                expect(prompt).toContain("Don't answer every question with a question");
            });

            it('does not credit vague or partial answers', () => {
                expect(prompt).toContain('A vague or partly right answer is not a correct one');
                expect(prompt).toContain(
                    "don't credit them with an insight they didn't actually say"
                );
                expect(prompt).toContain('without naming the missing procedure, term, or answer');
                expect(prompt).toContain(
                    'After two unsuccessful vague or partial attempts at the same idea'
                );
            });

            it('opens by gauging what the learner already knows', () => {
                expect(prompt).toContain("When you don't yet know what the learner already knows");
                expect(prompt).toContain('not a welcome speech, overview, or lesson');
            });

            it('tells the tutor how to mark inline hint terms', () => {
                expect(prompt).toContain(TUTOR_HINT_GUIDANCE);
            });

            it('keeps the existing output rules', () => {
                expect(prompt).toContain(
                    'Your response should not include the word "socratic" unless it is part of the user\'s question.'
                );
                expect(prompt.toLowerCase()).toContain('markdown formatting when appropriate');
                expect(prompt).toContain('remark-math and rehype-katex');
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
