import { randomBytes, randomUUID } from 'node:crypto';

import { getBoostById } from '@accesslayer/boost/read';
import { deleteProfile } from '@accesslayer/profile/delete';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import {
    listOwnedPersonalRecognitionTemplates,
    saveOwnedPersonalRecognitionTemplate,
} from '@accesslayer/recognition/personal-template';
import { getBoostUri } from '@helpers/boost.helpers';
import { neogma } from '@instance';
import { modelSchemaInitialization } from '@models';

import { getUser } from './helpers/getClient';

describe('personal recognition template persistence', () => {
    it('keeps concurrent saves private to the stable profile and outside the Boost graph', async () => {
        await modelSchemaInitialization;
        const constraint = await neogma.queryRunner.run(
            'SHOW CONSTRAINTS YIELD name WHERE name = $name RETURN name',
            { name: 'personal_recognition_template_id_unique' }
        );
        expect(constraint.records).toHaveLength(1);

        const first = await getUser(randomBytes(32).toString('hex'));
        const second = await getUser(randomBytes(32).toString('hex'));
        const fixtureId = randomUUID().slice(0, 8);
        const initialHandle = `template-owner-${fixtureId}`;
        const renamedHandle = `${initialHandle}-renamed`;
        const secondHandle = `template-other-${fixtureId}`;
        const owner = { profileId: initialHandle, did: first.learnCard.id.did() };
        const secondDid = second.learnCard.id.did();
        await first.clients.fullAuth.profile.createProfile({ profileId: initialHandle });
        await second.clients.fullAuth.profile.createProfile({ profileId: secondHandle });
        const originalOwner = await getProfileByProfileId(initialHandle);
        if (!originalOwner) throw new Error('Expected a saved template owner profile');

        const templateId = randomUUID();
        const template = {
            name: 'Bread Mentor',
            description: 'For teaching a friend to bake.',
            criteria: 'Explain when dough has finished proofing.',
        };
        await expect(
            saveOwnedPersonalRecognitionTemplate({ ...owner, did: secondDid }, templateId, template)
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
        const receipt = { templateId, template };
        await expect(
            Promise.all([
                saveOwnedPersonalRecognitionTemplate(owner, templateId, template),
                saveOwnedPersonalRecognitionTemplate(owner, templateId, template),
            ])
        ).resolves.toEqual([receipt, receipt]);
        await expect(
            listOwnedPersonalRecognitionTemplates(owner, { templateId, limit: 2 })
        ).resolves.toEqual([receipt]);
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
        const newHandleOwner = { profileId: initialHandle, did: secondDid };
        await expect(
            listOwnedPersonalRecognitionTemplates(newHandleOwner, {
                templateId,
                limit: 1,
            })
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

        const otherReceipt = await saveOwnedPersonalRecognitionTemplate(
            newHandleOwner,
            randomUUID(),
            template
        );
        // A request can still have the old handle after another owner claims it.
        await deleteProfile(originalOwner);
        await expect(getProfileByProfileId(renamedHandle)).resolves.toBeNull();
        await expect(getProfileByProfileId(initialHandle)).resolves.toMatchObject({
            did: secondDid,
        });
        await expect(
            listOwnedPersonalRecognitionTemplates(newHandleOwner, { limit: 1 })
        ).resolves.toEqual([otherReceipt]);
        const stored = await neogma.queryRunner.run(
            'MATCH (t:PersonalRecognitionTemplate {id: $templateId}) RETURN t',
            { templateId }
        );
        expect(stored.records).toHaveLength(0);
    });
});
