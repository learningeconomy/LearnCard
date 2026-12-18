import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { Profile } from '@models';
import { neogma } from '@instance';
import { createProfileManager } from '@accesslayer/profile-manager/create';
import { createManagesRelationship } from '@accesslayer/profile-manager/relationships/create';

import { getUser } from './helpers/getClient';

/**
 * LC-2461: a child can't allow an app without a parent. Granting is refused on the
 * server for a profile whose parental approval is pending and for a guardian-managed child
 * with no guardian approval on the request, whatever the app showed.
 */
const PURPOSE = 'https://purpose.example/tutoring';
const HCP_LABELS = ['HcpV1Grant', 'HcpV1Event'];

let child: Awaited<ReturnType<typeof getUser>>;
let agent: Awaited<ReturnType<typeof getUser>>;

const allow = () =>
    child.clients.fullAuth.hcp.v1.grants.create({
        client: { id: agent.learnCard.id.did(), name: 'Tutor Agent' },
        access: [
            {
                actions: ['read'],
                categories: ['education_learner_profile'],
                purposes: [{ code: PURPOSE, description: 'Tutoring' }],
            },
        ],
    });

const grantCount = async (): Promise<number> =>
    (await child.clients.fullAuth.hcp.v1.grants.list({ status: 'active' })).length;

describe('HCP grants need a parent for a child (LC-2461)', () => {
    beforeAll(async () => {
        child = await getUser('c'.repeat(64));
        agent = await getUser('b'.repeat(64));
    });

    beforeEach(async () => {
        await neogma.queryRunner.run(
            'MATCH (n) WHERE any(label IN labels(n) WHERE label IN $labels) DETACH DELETE n',
            { labels: HCP_LABELS }
        );
        await neogma.queryRunner.run('MATCH (m:ProfileManager) DETACH DELETE m');
        await Profile.delete({ detach: true, where: {} });
        await child.clients.fullAuth.profile.createProfile({ profileId: 'hcp-child' });
        await agent.clients.fullAuth.profile.createProfile({ profileId: 'hcp-guardian' });
    });

    it('refuses a profile whose parental approval is pending, and allows it once approved', async () => {
        await Profile.update({ approved: false }, { where: { profileId: 'hcp-child' } });

        await expect(allow()).rejects.toMatchObject({
            code: 'FORBIDDEN',
            hcp: { type: 'scope-denied' },
        });
        expect(await grantCount()).toBe(0);

        await Profile.update({ approved: true }, { where: { profileId: 'hcp-child' } });
        await expect(allow()).resolves.toMatchObject({ status: 'active' });
        expect(await grantCount()).toBe(1);
    });

    it('refuses a guardian-managed child whose request carries no guardian approval', async () => {
        const manager = await createProfileManager({
            displayName: 'Guardian',
            managerType: 'guardian',
        });
        await createManagesRelationship(manager.id, 'hcp-child');
        await manager.relateTo({ alias: 'administratedBy', where: { profileId: 'hcp-guardian' } });

        await expect(allow()).rejects.toMatchObject({
            code: 'FORBIDDEN',
            hcp: { type: 'scope-denied' },
        });
        expect(await grantCount()).toBe(0);
    });

    it('does not get in the way of a profile with no parental restriction', async () => {
        await expect(allow()).resolves.toMatchObject({ status: 'active' });
    });
});
