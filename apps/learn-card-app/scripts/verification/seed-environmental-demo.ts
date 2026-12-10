/*
 * Seed the managed local preview only (ports 3000/4000/4100/5100):
 * bun --conditions=development apps/learn-card-app/scripts/verification/seed-environmental-demo.ts
 * Sign in at /developer/sign-in using the owner-only handoff path printed on success.
 * Each run creates separate fictional accounts and leaves existing preview data untouched.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { prepareFixtureById } from '@learncard/credential-library';

import { APP_ROOT, stackEndpoints } from './constants';
import { getVerificationProfile } from './sdk';

const stack = stackEndpoints({
    app: 3000,
    brain: 4000,
    cloud: 4100,
    api: 5100,
    neo4j: 7687,
    mongo: 27017,
    partner: 5200,
});
const tmp = join(homedir(), 'tmp');
await mkdir(tmp, { recursive: true, mode: 0o700 });
const directory = await mkdtemp(join(tmp, 'environmental-demo.'));
const handoffPath = join(directory, 'handoff.json');
const suffix = randomBytes(6).toString('hex');
const actor = (name: string, role: string) => ({
    displayName: name,
    profileId: `environmental-${role}-${suffix}`,
    seed: randomBytes(32).toString('hex'),
});
const learner = actor('Maya Chen', 'learner');
const endorser = actor('Jordan Rivera', 'endorser');
const issuer = actor('North Valley College', 'issuer');
// Save the keys before any network mutation, so a partially completed run is recoverable.
await writeFile(handoffPath, JSON.stringify({ learner, endorser, issuer }, null, 2), {
    mode: 0o600,
});
const learnerLc = await getVerificationProfile(
    stack,
    learner.profileId,
    learner.displayName,
    learner.seed
);
await getVerificationProfile(stack, endorser.profileId, endorser.displayName, endorser.seed);
const issuerLc = await getVerificationProfile(
    stack,
    issuer.profileId,
    issuer.displayName,
    issuer.seed
);
const issuerDid = issuerLc.id.did();
const learnerDid = learnerLc.id.did();
const validFrom = '2026-05-18T12:00:00.000Z';
const issuerProfile = { id: issuerDid, type: ['Profile'], name: issuer.displayName };
type Draft = Parameters<typeof issuerLc.invoke.issueCredential>[0];
const sign = async (draft: Draft) => {
    const credential = await issuerLc.invoke.issueCredential(draft);
    const result = await issuerLc.invoke.verifyCredential(credential);
    if (result.errors?.length || !result.checks?.includes('proof')) {
        throw new Error('Demo credential proof verification failed');
    }
    return credential;
};
const item = async (
    name: string,
    description: string,
    achievementType: string,
    evidence?: { id?: string; type: string[]; name: string; description: string }[]
) => {
    const base = prepareFixtureById('obv3/minimal-badge', {
        issuerDid,
        subjectDid: learnerDid,
        validFrom,
    });
    return sign({
        ...base,
        issuer: issuerProfile,
        name,
        description,
        credentialSubject: {
            id: learnerDid,
            type: ['AchievementSubject'],
            achievement: {
                id: `urn:uuid:${randomUUID()}`,
                type: ['Achievement'],
                achievementType,
                name,
                description,
                criteria: {
                    narrative: 'Complete the required work and demonstrate the learning outcomes.',
                },
            },
            ...(achievementType === 'Course'
                ? { result: [{ type: ['Result'], status: 'Completed' }] }
                : {}),
        },
        ...(evidence ? { evidence } : {}),
    } as Draft);
};
const children = await Promise.all([
    item('Field Sampling Practicum', 'Supervised field sampling and observation.', 'Fieldwork', [
        {
            type: ['Evidence'],
            name: 'Field observation checklist',
            description:
                'The lab instructor documented Maya’s sampling technique during three supervised field sessions.',
        },
    ]),
    item(
        'Introduction to Environmental Science',
        'Completed an introductory course in environmental science.',
        'Course'
    ),
    item(
        'Watershed Monitoring Capstone',
        'Applied field observations to a watershed monitoring project.',
        'Project',
        [
            {
                id: `${stack.app}/assets/environmental-demo/watershed-final-report.txt`,
                type: ['Evidence'],
                name: 'Final report',
                description:
                    'Maya summarized the sampling methods, observations, and findings from the watershed monitoring project.',
            },
            {
                type: ['Evidence'],
                name: 'Faculty evaluation',
                description:
                    'The faculty advisor assessed Maya’s interpretation of the data and communication of the project findings.',
            },
        ]
    ),
]);
const base = prepareFixtureById('clr/minimal', { issuerDid, subjectDid: learnerDid, validFrom });
const record = await sign({
    ...base,
    issuer: issuerProfile,
    name: 'Environmental Science Certificate',
    description: 'A record of coursework and applied field experience in environmental science.',
    credentialSubject: { id: learnerDid, type: ['ClrSubject'], verifiableCredential: children },
} as Draft);
// Use real artwork bundled with this checkout, embedded so it stays available offline.
const artwork = await readFile(join(APP_ROOT, 'src/assets/images/badge.png'));
const badgeBase = prepareFixtureById('obv3/minimal-badge', {
    issuerDid,
    subjectDid: learnerDid,
    validFrom,
});
const badgeImage = { id: `data:image/png;base64,${artwork.toString('base64')}`, type: 'Image' };
const badge = await sign({
    ...badgeBase,
    issuer: issuerProfile,
    name: 'Environmental Stewardship',
    image: badgeImage,
    credentialSubject: {
        id: learnerDid,
        type: ['AchievementSubject'],
        achievement: {
            id: `urn:uuid:${randomUUID()}`,
            type: ['Achievement'],
            name: 'Environmental Stewardship',
            description: 'Recognizes thoughtful stewardship of local natural resources.',
            criteria: {
                narrative: 'Demonstrate environmental stewardship in a community project.',
            },
            image: badgeImage,
        },
    },
} as Draft);
const save = async (credential: typeof record, title: string, category: string) => {
    const uri = await learnerLc.store.LearnCloud.uploadEncrypted!(credential);
    const saved = await learnerLc.index.LearnCloud.add({ id: randomUUID(), uri, title, category });
    if (!saved) throw new Error(`Could not index ${title}`);
    return uri;
};
const recordUri = await save(record, 'Environmental Science Certificate', 'Learning History');
const badgeUri = await save(badge, 'Environmental Stewardship', 'Achievement');
await writeFile(
    handoffPath,
    JSON.stringify({ learner, endorser, issuer, recordUri, badgeUri }, null, 2),
    { mode: 0o600 }
);
console.log(`Five credential proofs verified; private handoff: ${handoffPath}`);
