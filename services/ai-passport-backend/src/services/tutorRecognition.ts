import { createHash } from 'node:crypto';
import { getApiTokenClient } from '@learncard/network-brain-client';
import {
    RecognitionBatchIdValidator,
    RecognitionDraftInputValidator,
    RECOGNITION_DRAFT_GRANT_HEADER,
} from '@learncard/types';
import { z } from 'zod';
import { describeLearnCardFailure } from '../learncard/errors';
import { logSafeEvent, type TutorRecognitionStage } from '../logging';
import { isLoopbackOrigin } from '../utils/loopback';

const STAGING_API_ORIGIN = 'https://staging-lca-backend.fly.dev';
const STAGING_BRAIN_URL = 'https://staging.network.learncard.com/trpc';
const PILOT_MAX_MS = 55 * 60 * 1000;
const BRAIN_TIMEOUT_MS = 10_000;
const CRITERION = 'Calculate a 15% tip on an $80 bill independently.';
const CRITERION_ID = 'tip-transfer-v1';

export const TUTOR_RECOGNITION_QUESTION =
    'A meal costs $80. What is a 15% tip? Reply with just the tip amount.';

export const isCorrectTutorRecognitionAnswer = (answer: unknown): boolean =>
    (typeof answer === 'number' && answer === 12) ||
    (typeof answer === 'string' && /^\$?12(?:\.0{1,2})?$/.test(answer.trim()));

const pilotConfig = z.object({
    learnerDid: z.string().min(1).max(256),
    learnerProfileId: RecognitionDraftInputValidator.shape.recipientProfileId.min(1).max(200),
    boostId: RecognitionDraftInputValidator.shape.boostId,
    grantId: z.uuid(),
    token: z
        .string()
        .regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
        .max(8192),
    startsAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    brainUrl: z.string(),
    apiOrigin: z.string(),
});

const transportSettings = Symbol('tutorRecognitionTransport');
export type TutorRecognitionPilot = Readonly<{
    learnerDid: string;
    learnerProfileId: string;
    boostId: string;
    startsAt: string;
    expiresAt: string;
    [transportSettings]: Readonly<{
        brainUrl: string;
        token: string;
        grantId: string;
    }>;
}>;

const isPilotActive = (
    pilot: Pick<TutorRecognitionPilot, 'startsAt' | 'expiresAt'>,
    now: number
): boolean => {
    const start = Date.parse(pilot.startsAt);
    const end = Date.parse(pilot.expiresAt);
    return end - start <= PILOT_MAX_MS && start <= now && now < end;
};

const parseEndpoint = (value: string, pathname: string): URL | null => {
    try {
        const url = new URL(value);
        return !url.username &&
            !url.password &&
            !url.href.includes('?') &&
            !url.href.includes('#') &&
            url.pathname === pathname
            ? url
            : null;
    } catch {
        return null;
    }
};

/** Load the single enrolled actor and template only during an explicitly configured pilot. */
export const getTutorRecognitionPilot = (
    environment: NodeJS.ProcessEnv = process.env,
    now = Date.now()
): TutorRecognitionPilot | null => {
    const mode = environment.TUTOR_RECOGNITION_MODE;
    if (mode !== 'staging' && mode !== 'local') return null;

    const config = pilotConfig.safeParse({
        learnerDid: environment.TUTOR_RECOGNITION_LEARNER_DID,
        learnerProfileId: environment.TUTOR_RECOGNITION_LEARNER_PROFILE_ID,
        boostId: environment.TUTOR_RECOGNITION_BOOST_ID,
        grantId: environment.TUTOR_RECOGNITION_DRAFT_GRANT_ID,
        token: environment.TUTOR_RECOGNITION_DRAFT_TOKEN,
        startsAt: environment.TUTOR_RECOGNITION_STARTS_AT,
        expiresAt: environment.TUTOR_RECOGNITION_EXPIRES_AT,
        brainUrl: environment.LEARNCARD_NETWORK_URL,
        apiOrigin: environment.DOMAIN,
    });
    if (!config.success || !isPilotActive(config.data, now)) return null;

    const { learnerDid, learnerProfileId, boostId, startsAt, expiresAt, token, grantId } =
        config.data;
    const brain = parseEndpoint(config.data.brainUrl, '/trpc');
    const api = parseEndpoint(config.data.apiOrigin, '/');
    if (!brain || !api) return null;

    if (mode === 'staging') {
        if (
            brain.href !== STAGING_BRAIN_URL ||
            api.origin !== STAGING_API_ORIGIN ||
            (environment.FLY_APP_NAME && environment.FLY_APP_NAME !== 'staging-lca-backend')
        ) {
            return null;
        }
    } else if (
        (environment.NODE_ENV !== undefined &&
            environment.NODE_ENV !== 'development' &&
            environment.NODE_ENV !== 'test') ||
        environment.FLY_APP_NAME ||
        ![api, brain].every(url => isLoopbackOrigin(url.origin))
    ) {
        return null;
    }

    const networkDid = `did:web:${encodeURIComponent(brain.host)}:users:${learnerProfileId}`;
    if (learnerDid !== networkDid && !/^did:key:z[1-9A-HJ-NP-Za-km-z]{32,160}$/.test(learnerDid)) {
        return null;
    }

    return {
        learnerDid,
        learnerProfileId,
        boostId,
        startsAt,
        expiresAt,
        [transportSettings]: { brainUrl: brain.href, token, grantId },
    };
};

export const submitTutorRecognition = async (
    pilot: TutorRecognitionPilot
): Promise<{ draftId: string; batchId: string }> => {
    const now = Date.now();
    if (!isPilotActive(pilot, now)) throw new Error('The tutor Recognition pilot is inactive.');

    const { learnerProfileId, boostId } = pilot;
    const { brainUrl, token, grantId } = pilot[transportSettings];
    const signal = AbortSignal.timeout(
        Math.min(BRAIN_TIMEOUT_MS, Date.parse(pilot.expiresAt) - now)
    );
    let stage: TutorRecognitionStage = 'connect';

    try {
        const brain = await getApiTokenClient(
            brainUrl,
            token,
            undefined,
            { [RECOGNITION_DRAFT_GRANT_HEADER]: grantId },
            (request, init) => fetch(request, { ...init, redirect: 'error' })
        );
        stage = 'list_templates';
        // With limit 1, a cursor means the grant contains a second template even if it is hidden.
        const { records, nextCursor } = await brain.recognition.listRecognitionTemplates.query(
            { limit: 1 },
            { signal }
        );
        stage = 'validate_template';
        if (
            nextCursor !== undefined ||
            records.length !== 1 ||
            records[0]?.boostId !== boostId ||
            records[0].status !== 'LIVE'
        ) {
            throw new Error('The tutor template is unavailable.');
        }

        const idempotencyKey = createHash('sha256')
            .update(JSON.stringify([CRITERION_ID, pilot.startsAt, learnerProfileId, boostId]))
            .digest('hex');
        stage = 'create_draft';
        signal.throwIfAborted();
        const { draftId } = await brain.recognition.draftRecognition.mutate(
            {
                boostId,
                recipientProfileId: learnerProfileId,
                evidenceRefs: [CRITERION],
                idempotencyKey,
            },
            { signal }
        );
        stage = 'assemble_batch';
        signal.throwIfAborted();
        const batch = await brain.recognition.assembleBatch.mutate(
            { draftIds: [draftId] },
            { signal }
        );
        const { batchId } = RecognitionBatchIdValidator.parse({ batchId: batch.batchId });
        return { draftId, batchId };
    } catch (error) {
        const { trpcCode } = describeLearnCardFailure(error);
        logSafeEvent('warn', 'tutor_recognition_failed', {
            tutorRecognitionStage: stage,
            trpcCode,
            ...(signal.aborted ? { failureCode: 'request_timeout' } : {}),
        });
        // eslint-disable-next-line preserve-caught-error -- Upstream causes can contain private Recognition data.
        throw new Error('The tutor Recognition review could not be prepared.');
    }
};
