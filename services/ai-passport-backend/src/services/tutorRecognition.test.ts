import { describe, expect, it, spyOn } from 'bun:test';
import { RECOGNITION_DRAFT_GRANT_HEADER } from '@learncard/types';
import {
    getTutorRecognitionPilot,
    isCorrectTutorRecognitionAnswer,
    submitTutorRecognition,
} from './tutorRecognition';

const boostId = 'bba221ec-c17e-427f-8684-b630edfe961f';
const grantId = '43d1c43a-ffdd-4f3c-a444-4acdc8af7bad';
const draftId = 'd359b0a1-a4d5-468d-b92d-247c7ff8152f';
const batchId = 'a'.repeat(64);
const token = 'test.token.synthetic';
const learnerProfileId = 'tutor-test-learner';
const recipientDid = `did:key:z${'a'.repeat(40)}`;

const localEnvironment = (brainUrl = 'http://127.0.0.1:4000/trpc') => ({
    NODE_ENV: 'test',
    DOMAIN: 'http://localhost:3001',
    LEARNCARD_NETWORK_URL: brainUrl,
    TUTOR_RECOGNITION_MODE: 'local',
    TUTOR_RECOGNITION_LEARNER_DID: recipientDid,
    TUTOR_RECOGNITION_LEARNER_PROFILE_ID: learnerProfileId,
    TUTOR_RECOGNITION_BOOST_ID: boostId,
    TUTOR_RECOGNITION_DRAFT_GRANT_ID: grantId,
    TUTOR_RECOGNITION_DRAFT_TOKEN: token,
    TUTOR_RECOGNITION_STARTS_AT: new Date(Date.now() - 60_000).toISOString(),
    TUTOR_RECOGNITION_EXPIRES_AT: new Date(Date.now() + 30 * 60_000).toISOString(),
});

describe('tutor Recognition pilot', () => {
    it('accepts an exact tip amount without accepting an expression or other text', () => {
        for (const answer of [12, '12', '$12', '$12.0', ' 12.00 ', '$12.00']) {
            expect(isCorrectTutorRecognitionAnswer(answer)).toBe(true);
        }
        for (const answer of [
            11,
            undefined,
            {},
            '12e0',
            '$12 CAD',
            '8 + 4',
            '12.01',
            '$12 or $80',
        ]) {
            expect(isCorrectTutorRecognitionAnswer(answer)).toBe(false);
        }
    });

    it('requires an active, correctly scoped staging or local configuration', () => {
        const local = localEnvironment();
        expect(getTutorRecognitionPilot(local)).toMatchObject({ learnerDid: recipientDid });
        const staging = {
            ...local,
            NODE_ENV: 'production',
            DOMAIN: 'https://staging-lca-backend.fly.dev',
            FLY_APP_NAME: 'staging-lca-backend',
            LEARNCARD_NETWORK_URL: 'https://staging.network.learncard.com/trpc',
            TUTOR_RECOGNITION_MODE: 'staging',
        };
        const pilot = getTutorRecognitionPilot(staging);
        expect(pilot).toMatchObject({ learnerProfileId, boostId });
        expect(JSON.stringify(pilot)).not.toContain(token);

        for (const environment of [
            { ...local, TUTOR_RECOGNITION_MODE: undefined },
            { ...local, TUTOR_RECOGNITION_DRAFT_TOKEN: 'not-a-token' },
            { ...local, NODE_ENV: 'production' },
            { ...local, FLY_APP_NAME: 'staging-lca-backend' },
            {
                ...local,
                TUTOR_RECOGNITION_LEARNER_DID: 'did:web:wrong.example:users:tutor-test-learner',
            },
            {
                ...local,
                TUTOR_RECOGNITION_EXPIRES_AT: new Date(Date.now() + 56 * 60_000).toISOString(),
            },
            { ...local, TUTOR_RECOGNITION_EXPIRES_AT: new Date(Date.now() - 1_000).toISOString() },
            { ...local, TUTOR_RECOGNITION_STARTS_AT: new Date(Date.now() + 60_000).toISOString() },
            { ...local, LEARNCARD_NETWORK_URL: 'http://127.0.0.1@wrong.example/trpc' },
            { ...staging, DOMAIN: 'https://api.learncloud.ai' },
            { ...staging, FLY_APP_NAME: 'lca-backend' },
            { ...staging, LEARNCARD_NETWORK_URL: 'https://network.learncard.com/trpc' },
        ]) {
            expect(getTutorRecognitionPilot(environment)).toBeNull();
        }
    });

    it('rechecks the pilot window at submission time', async () => {
        const startsAt = '2025-01-01T00:00:00.000Z';
        const pilot = getTutorRecognitionPilot(
            {
                ...localEnvironment('http://127.0.0.1:1/trpc'),
                TUTOR_RECOGNITION_STARTS_AT: startsAt,
                TUTOR_RECOGNITION_EXPIRES_AT: '2025-01-01T00:15:00.000Z',
            },
            Date.parse(startsAt)
        );
        if (!pilot) throw new Error('The pilot window should be open at its start');

        await expect(submitTutorRecognition(pilot)).rejects.toThrow('pilot is inactive');
    });

    it('submits only the pinned draft and returns its draft and batch identifiers', async () => {
        const calls: Array<{ path: string; body: unknown }> = [];
        const server = Bun.serve({
            hostname: '127.0.0.1',
            port: 0,
            async fetch(request) {
                expect(request.headers.get('authorization')).toBe(`Bearer ${token}`);
                expect(request.headers.get(RECOGNITION_DRAFT_GRANT_HEADER)).toBe(grantId);
                const path = new URL(request.url).pathname;
                const raw = (await request.json()) as Record<string, string | object>;
                const body = typeof raw['0'] === 'string' ? JSON.parse(raw['0']) : raw['0'];
                calls.push({ path, body });
                let data;
                switch (path) {
                    case '/trpc/recognition.listRecognitionTemplates':
                        data = { records: [{ boostId, status: 'LIVE' }] };
                        break;
                    case '/trpc/recognition.draftRecognition':
                        data = {
                            draftId,
                            expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
                        };
                        break;
                    case '/trpc/recognition.assembleBatch':
                        data = { batchId };
                        break;
                    default:
                        return new Response(null, { status: 404 });
                }
                return Response.json([{ result: { data } }]);
            },
        });
        try {
            const pilot = getTutorRecognitionPilot(
                localEnvironment(new URL('/trpc', server.url).href)
            );
            if (!pilot) throw new Error('Local tutor test pilot should be active');
            const expected = { draftId, batchId };
            expect(await submitTutorRecognition(pilot)).toEqual(expected);
            expect(await submitTutorRecognition(pilot)).toEqual(expected);
            const first = calls.slice(0, 3);
            expect(first).toEqual([
                { path: '/trpc/recognition.listRecognitionTemplates', body: { limit: 1 } },
                {
                    path: '/trpc/recognition.draftRecognition',
                    body: {
                        boostId,
                        recipientProfileId: learnerProfileId,
                        evidenceRefs: ['Calculate a 15% tip on an $80 bill independently.'],
                        idempotencyKey: expect.stringMatching(/^[0-9a-f]{64}$/),
                    },
                },
                { path: '/trpc/recognition.assembleBatch', body: { draftIds: [draftId] } },
            ]);
            expect(calls.slice(3)).toEqual(first);
            expect(JSON.stringify(calls)).not.toContain(recipientDid);
        } finally {
            await server.stop(true);
        }
    });

    it('stops before drafting when Brain exposes a provisional or broader grant', async () => {
        let preflight: object = { records: [{ boostId, status: 'PROVISIONAL' }] };
        const paths: string[] = [];
        const server = Bun.serve({
            hostname: '127.0.0.1',
            port: 0,
            fetch(request) {
                paths.push(new URL(request.url).pathname);
                return Response.json([{ result: { data: preflight } }]);
            },
        });
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const pilot = getTutorRecognitionPilot(
                localEnvironment(new URL('/trpc', server.url).href)
            );
            if (!pilot) throw new Error('Local tutor test pilot should be active');
            await expect(submitTutorRecognition(pilot)).rejects.toThrow('could not be prepared');
            preflight = { records: [{ boostId, status: 'LIVE' }], nextCursor: 1 };
            await expect(submitTutorRecognition(pilot)).rejects.toThrow('could not be prepared');
            expect(paths).toEqual(Array(2).fill('/trpc/recognition.listRecognitionTemplates'));
            expect(warn.mock.calls).toEqual(
                Array(2).fill([
                    {
                        event: 'tutor_recognition_failed',
                        tutorRecognitionStage: 'validate_template',
                    },
                ])
            );
        } finally {
            warn.mockRestore();
            await server.stop(true);
        }
    });

    it('logs the batch failure stage and only an approved upstream error code', async () => {
        let code = 'SERVICE_UNAVAILABLE';
        const detail = `Private upstream error: ${token} ${learnerProfileId} ${recipientDid}`;
        const server = Bun.serve({
            hostname: '127.0.0.1',
            port: 0,
            fetch(request) {
                switch (new URL(request.url).pathname) {
                    case '/trpc/recognition.listRecognitionTemplates':
                        return Response.json([
                            { result: { data: { records: [{ boostId, status: 'LIVE' }] } } },
                        ]);
                    case '/trpc/recognition.draftRecognition':
                        return Response.json([{ result: { data: { draftId } } }]);
                    default:
                        return Response.json(
                            [
                                {
                                    error: {
                                        code: -32603,
                                        message: detail,
                                        data: { code, httpStatus: 503 },
                                    },
                                },
                            ],
                            { status: 503 }
                        );
                }
            },
        });
        const warn = spyOn(console, 'warn').mockImplementation(() => {});
        try {
            const pilot = getTutorRecognitionPilot(
                localEnvironment(new URL('/trpc', server.url).href)
            );
            if (!pilot) throw new Error('Local tutor test pilot should be active');

            await expect(submitTutorRecognition(pilot)).rejects.toThrow(
                'The tutor Recognition review could not be prepared.'
            );
            code = detail;
            await expect(submitTutorRecognition(pilot)).rejects.toThrow(
                'The tutor Recognition review could not be prepared.'
            );
            expect(warn.mock.calls).toEqual([
                [
                    {
                        event: 'tutor_recognition_failed',
                        tutorRecognitionStage: 'assemble_batch',
                        trpcCode: 'SERVICE_UNAVAILABLE',
                    },
                ],
                [
                    {
                        event: 'tutor_recognition_failed',
                        tutorRecognitionStage: 'assemble_batch',
                    },
                ],
            ]);
        } finally {
            warn.mockRestore();
            await server.stop(true);
        }
    });

    it('does not follow a Brain redirect or send the grant to another origin', async () => {
        let redirected = 0;
        const destination = Bun.serve({
            hostname: '127.0.0.1',
            port: 0,
            fetch() {
                redirected++;
                return new Response(null, { status: 404 });
            },
        });
        const brain = Bun.serve({
            hostname: '127.0.0.1',
            port: 0,
            fetch: () => Response.redirect(destination.url, 307),
        });
        try {
            const pilot = getTutorRecognitionPilot(
                localEnvironment(new URL('/trpc', brain.url).href)
            );
            if (!pilot) throw new Error('Local tutor test pilot should be active');
            await expect(submitTutorRecognition(pilot)).rejects.toThrow('could not be prepared');
            expect(redirected).toBe(0);
        } finally {
            await brain.stop(true);
            await destination.stop(true);
        }
    });
});
