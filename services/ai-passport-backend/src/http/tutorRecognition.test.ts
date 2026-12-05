import { expect, mock, test } from 'bun:test';

import { getTutorRecognitionPilot, TUTOR_RECOGNITION_QUESTION } from '../services/tutorRecognition';
import { createJsonResponse } from './jsonResponse';
import { handleTutorRecognition } from './tutorRecognition';

const learnerDid = `did:key:z${'a'.repeat(40)}`;
const learnerProfileId = 'pilot-learner';
const threadId = 'synthetic-tutor-session';
const url = 'http://localhost/threads/tutor-recognition';
const get = () => new Request(`${url}?threadId=${threadId}`);
const post = (body: unknown) => new Request(url, { method: 'POST', body: JSON.stringify(body) });

const setup = () => {
    const pilot = getTutorRecognitionPilot({
        NODE_ENV: 'test',
        DOMAIN: 'http://localhost:3001',
        LEARNCARD_NETWORK_URL: 'http://localhost:4000/trpc',
        TUTOR_RECOGNITION_MODE: 'local',
        TUTOR_RECOGNITION_LEARNER_DID: learnerDid,
        TUTOR_RECOGNITION_LEARNER_PROFILE_ID: learnerProfileId,
        TUTOR_RECOGNITION_BOOST_ID: 'bba221ec-c17e-427f-8684-b630edfe961f',
        TUTOR_RECOGNITION_DRAFT_GRANT_ID: '43d1c43a-ffdd-4f3c-a444-4acdc8af7bad',
        TUTOR_RECOGNITION_DRAFT_TOKEN: 'test.token.synthetic',
        TUTOR_RECOGNITION_STARTS_AT: new Date(Date.now() - 3000).toISOString(),
        TUTOR_RECOGNITION_EXPIRES_AT: new Date(Date.now() + 3000).toISOString(),
    });
    if (!pilot) throw new Error('Expected an active synthetic tutor pilot');
    const deps = {
        getPilot: mock(() => pilot),
        hasTutorExchange: mock(async () => true),
        resolveRecipient: mock(async () => learnerProfileId),
        submit: mock(async () => {}),
    };
    return {
        deps,
        pilot,
        run: (request: Request, did = learnerDid) =>
            handleTutorRecognition(request, did, createJsonResponse, deps),
    };
};

test('only the enrolled learner with a tutor exchange can see the skill check', async () => {
    const { deps, run } = setup();
    expect((await run(get(), 'did:example:other-learner')).status).toBe(404);
    expect(deps.hasTutorExchange).not.toHaveBeenCalled();

    deps.hasTutorExchange.mockResolvedValueOnce(false);
    expect((await run(get())).status).toBe(404);
    expect(await (await run(get())).json()).toEqual({ question: TUTOR_RECOGNITION_QUESTION });
    expect(deps.hasTutorExchange).toHaveBeenCalledWith(learnerDid, threadId);
    expect(deps.submit).not.toHaveBeenCalled();
});

test('rejects caller-chosen badge parameters and requires the learner to pass the skill check', async () => {
    const { deps, run } = setup();
    expect((await run(post({ threadId, answer: '12', approved: true }))).status).toBe(400);
    deps.hasTutorExchange.mockResolvedValueOnce(false);
    expect((await run(post({ threadId, answer: '12' }))).status).toBe(404);
    expect(await (await run(post({ threadId, answer: '40' }))).json()).toEqual({
        status: 'try_again',
    });
    expect(deps.resolveRecipient).not.toHaveBeenCalled();
    expect(deps.submit).not.toHaveBeenCalled();
});

test('confirms only pending review after the enrolled recipient is resolved on the network', async () => {
    const { deps, pilot, run } = setup();
    deps.resolveRecipient.mockResolvedValueOnce('different-profile');
    expect((await run(post({ threadId, answer: '12' }))).status).toBe(404);
    expect(deps.submit).not.toHaveBeenCalled();

    const response = await run(post({ threadId, answer: '12' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'awaiting_review' });
    expect(deps.submit).toHaveBeenCalledTimes(1);
    expect(deps.submit).toHaveBeenCalledWith(pilot);
});
