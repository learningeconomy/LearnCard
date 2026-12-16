import { randomUUID } from 'node:crypto';

import { getBoostById } from '@accesslayer/boost/read';
import {
    listOwnedPersonalRecognitionTemplates,
    saveOwnedPersonalRecognitionTemplate,
} from '@accesslayer/recognition/personal-template';
import { getBoostUri } from '@helpers/boost.helpers';
import { neogma } from '@instance';

import { getUser } from './helpers/getClient';

describe('personal recognition template persistence', () => {
    it('keeps a save replay private to the stable profile and outside the Boost graph', async () => {
        const first = await getUser('a'.repeat(64));
        const second = await getUser('b'.repeat(64));
        const initialHandle = 'template-owner';
        const renamedHandle = 'template-owner-renamed';
        const secondHandle = 'template-other';
        const owner = { profileId: initialHandle, did: first.learnCard.id.did() };
        const secondDid = second.learnCard.id.did();
        await first.clients.fullAuth.profile.createProfile({ profileId: initialHandle });
        await second.clients.fullAuth.profile.createProfile({ profileId: secondHandle });

        const templateId = randomUUID();
        const template = {
            name: 'Bread Mentor',
            description: 'For teaching a friend to bake.',
            criteria: 'Explain when dough has finished proofing.',
        };
        await expect(
            saveOwnedPersonalRecognitionTemplate({ ...owner, did: secondDid }, templateId, template)
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(
            saveOwnedPersonalRecognitionTemplate(owner, templateId, template)
        ).resolves.toEqual({
            templateId,
            template,
        });
        await expect(
            saveOwnedPersonalRecognitionTemplate(owner, templateId, {
                ...template,
                name: 'A different design',
            })
        ).resolves.toEqual({ templateId, template });
        await expect(getBoostById(templateId)).resolves.toBeNull();
        await expect(
            second.clients.fullAuth.boost.getBoost({
                uri: getBoostUri(templateId, 'localhost%3A3000'),
            })
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });

        await first.clients.fullAuth.profile.updateProfile({ profileId: renamedHandle });
        await second.clients.fullAuth.profile.updateProfile({ profileId: initialHandle });
        await expect(
            listOwnedPersonalRecognitionTemplates(
                { ...owner, did: secondDid },
                {
                    templateId,
                    limit: 1,
                }
            )
        ).resolves.toEqual([]);
        await expect(
            listOwnedPersonalRecognitionTemplates(
                { ...owner, profileId: renamedHandle },
                {
                    query: 'bread mentor',
                    limit: 1,
                }
            )
        ).resolves.toEqual([{ templateId, template }]);

        await first.clients.fullAuth.profile.deleteProfile();
        const stored = await neogma.queryRunner.run(
            'MATCH (t:PersonalRecognitionTemplate {id: $templateId}) RETURN t',
            { templateId }
        );
        expect(stored.records).toHaveLength(0);
    });
});
