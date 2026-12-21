import { z } from 'zod';

import { AiConsentError } from '../learncard/consent';
import { classifyLearnCardFailure } from '../learncard/errors';
import {
    isCorrectTutorRecognitionAnswer,
    TUTOR_RECOGNITION_QUESTION,
    type TutorRecognitionPilot,
} from '../services/tutorRecognition';

const threadIdSchema = z.string().trim().min(1).max(128);
const answerSchema = z.strictObject({
    threadId: threadIdSchema,
    answer: z.string().trim().min(1).max(32),
});

type TutorRecognitionDependencies = {
    getPilot: () => TutorRecognitionPilot | null;
    hasTutorExchange: (did: string, threadId: string) => Promise<boolean>;
    resolveRecipient: (did: string) => Promise<string | undefined>;
    submit: (pilot: TutorRecognitionPilot) => Promise<void>;
};

/** The Passport HTTP host supplies the verified owner DID inside its owner-operation guard. */
export const handleTutorRecognition = async (
    request: Request,
    did: string,
    respond: (body: unknown, status?: number) => Response,
    deps: TutorRecognitionDependencies
): Promise<Response> => {
    if (request.method !== 'GET' && request.method !== 'POST') {
        return respond({ error: 'Method not allowed' }, 405);
    }

    const pilot = deps.getPilot();
    const unavailable = () => respond({ error: 'Not found' }, 404);
    if (!pilot || did !== pilot.learnerDid) return unavailable();

    try {
        if (request.method === 'GET') {
            const threadId = threadIdSchema.safeParse(
                new URL(request.url).searchParams.get('threadId')
            );
            if (!threadId.success) return respond({ error: 'Invalid tutor session' }, 400);
            if (!(await deps.hasTutorExchange(did, threadId.data))) return unavailable();

            return respond({ question: TUTOR_RECOGNITION_QUESTION });
        }

        const input = answerSchema.safeParse(await request.json().catch(() => undefined));
        if (!input.success) return respond({ error: 'Invalid skill check answer' }, 400);
        if (!(await deps.hasTutorExchange(did, input.data.threadId))) return unavailable();
        if (!isCorrectTutorRecognitionAnswer(input.data.answer))
            return respond({ status: 'try_again' });
        if ((await deps.resolveRecipient(did)) !== pilot.learnerProfileId) return unavailable();
    } catch (error) {
        if (
            classifyLearnCardFailure(error) === 'learncard_subject_not_found' ||
            (error instanceof AiConsentError &&
                (error.reason === 'missing' ||
                    error.reason === 'revoked' ||
                    error.reason === 'expired' ||
                    error.reason === 'guardian_required'))
        ) {
            return unavailable();
        }
        throw error;
    }

    await deps.submit(pilot);
    return respond({ status: 'awaiting_review' });
};
