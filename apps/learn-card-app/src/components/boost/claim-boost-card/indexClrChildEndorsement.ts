import type { VC } from '@learncard/types';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import { resolveCredentialForClaim } from 'learn-card-base/helpers/ingestManagedCredential';
import { stringify } from 'learn-card-base/helpers/jsonHelpers';
import {
    digestClrEndorsementValue,
    hexClrEndorsementDigest,
} from '../../clr-renderer/clrChildEndorsementTarget';

export type StagedClrChildEndorsement = { id: string; promote: () => Promise<void> };

/** Stage a private copy that cannot be found by the endorsement list until it is promoted. */
export const stageClrChildEndorsement = async ({
    wallet,
    deliveryUri,
    endorsement,
    targetId,
    sharedUri,
    relationship,
}: {
    wallet: BespokeLearnCard;
    deliveryUri: string;
    endorsement: VC;
    targetId: string;
    sharedUri?: string;
    relationship?: { type: string; label: string };
}): Promise<StagedClrChildEndorsement> => {
    const { credential: delivered } = await resolveCredentialForClaim(wallet, deliveryUri);
    const signedContent = stringify(endorsement);
    if (stringify(delivered) !== signedContent) throw new Error('Endorsement delivery changed');

    const digest = hexClrEndorsementDigest(
        await digestClrEndorsementValue('claimed-endorsement', signedContent)
    );
    const id = `urn:learncard:clr-endorsement:sha256:${digest}`;
    const index = wallet.index.LearnCloud;
    if (!(await index.get({ id })).length) {
        const uri = await wallet.store.LearnCloud.uploadEncrypted!(endorsement);
        const indexed = await index.add({
            id,
            uri,
            category: 'Pending CLR Endorsement',
            hidden: true,
            visibility: 'private',
        });
        if (!indexed) throw new Error('Endorsement could not be staged');
    }

    return {
        id,
        promote: async () => {
            const promoted = await index.update(id, {
                type: endorsement.type,
                endorsedId: targetId,
                subjectId: targetId,
                originalCredentialId: targetId,
                credentialId: targetId,
                issuedOn: endorsement.validFrom ?? endorsement.issuanceDate,
                category: 'Endorsement',
                hidden: false,
                title: endorsement.name,
                sharedUri,
                relationship,
            });
            if (!promoted) throw new Error('Endorsement could not be added to the record');
        },
    };
};
