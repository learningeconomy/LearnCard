import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getEndorsementRequestDigest } from '@learncard/helpers';
import * as Notifications from '@helpers/notifications.helpers';
import { neogma } from '@instance';
import { getUser } from './helpers/getClient';
import { testVc } from './helpers/send';
import { addNotificationToQueueSpy } from './helpers/spies';

const from = `sender-${randomBytes(4).toString('hex')}`;
const to = `learner-${randomBytes(4).toString('hex')}`;
let sender: Awaited<ReturnType<typeof getUser>>;
let recipient: typeof sender;

beforeAll(async () => {
    vi.spyOn(Notifications, 'addNotificationToQueue').mockImplementation(addNotificationToQueueSpy);
    sender = await getUser(randomBytes(32).toString('hex'));
    recipient = await getUser(randomBytes(32).toString('hex'));
    await sender.clients.fullAuth.profile.createProfile({ profileId: from });
    await recipient.clients.fullAuth.profile.createProfile({ profileId: to });
});

afterAll(async () => {
    vi.restoreAllMocks();
    await neogma.queryRunner.run(
        `MATCH (p:Profile) WHERE p.profileId IN $ids
         OPTIONAL MATCH (p)-[:CREDENTIAL_SENT]->(c:Credential) DETACH DELETE p, c`,
        { ids: [from, to] }
    );
});

describe('sent endorsement request lookup', () => {
    it('scopes pending and accepted receipts to the sender and recipient beyond 25 deliveries', async () => {
        const client = sender.clients.fullAuth.credential;
        const sharedUri = 'uri=shared%3Atest&seed=test-seed&pin=1234&credentialId=badge';
        const endorsementRequestId = getEndorsementRequestDigest(sharedUri)!;
        const metadata = { type: 'endorsement', sharedUri };
        const uri = await client.sendCredential({ profileId: to, credential: testVc, metadata });
        await neogma.queryRunner.run(
            `MATCH (sender:Profile {profileId: $from})
             UNWIND range(1, 30) AS n
             CREATE (sender)-[:CREDENTIAL_SENT {to: $to, date: $now}]->(:Credential {id: randomUUID()})`,
            { from, to, now: new Date().toISOString() }
        );

        const lookup = { to, endorsementRequestId };
        expect(await client.sentCredentials({ to })).toHaveLength(25);
        expect(await client.sentCredentials(lookup)).toMatchObject([{ uri, metadata }]);
        expect(await recipient.clients.fullAuth.credential.sentCredentials(lookup)).toEqual([]);
        expect(await client.sentCredentials({ ...lookup, to: from })).toEqual([]);
        await expect(client.sentCredentials({ endorsementRequestId })).rejects.toMatchObject({
            code: 'BAD_REQUEST',
        });

        await recipient.clients.fullAuth.credential.acceptCredential({ uri });
        expect(await client.sentCredentials(lookup)).toMatchObject([
            { uri, received: expect.any(String) },
        ]);
    });

    it('matches pre-upgrade deliveries without mixing targets on a reused presentation', async () => {
        const sharedUri = 'pin=1234&seed=legacy-seed&uri=shared%3Atest';
        await neogma.queryRunner.run(
            `MATCH (sender:Profile {profileId: $from})
             CREATE (sender)-[s:CREDENTIAL_SENT {to: $to, date: $now}]->(:Credential {id: $id})
             SET s.\`metadata.type\` = 'endorsement', s.\`metadata.sharedUri\` = $sharedUri,
                 s.\`metadata.credentialId\` = 'badge'`,
            { from, to, now: new Date().toISOString(), id: randomUUID(), sharedUri }
        );
        const lookup = (id: string) =>
            sender.clients.fullAuth.credential.sentCredentials({
                to,
                endorsementRequestId: getEndorsementRequestDigest(
                    `uri=shared%3Atest&seed=legacy-seed&pin=1234&credentialId=${id}`
                ),
            });
        expect(await lookup('badge')).toMatchObject([{ metadata: { sharedUri } }]);
        expect(await lookup('other')).toEqual([]);
    });
});
