import type { VC } from '@learncard/types';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import { resolveCredentialForClaim } from 'learn-card-base/helpers/ingestManagedCredential';
import { stringify } from 'learn-card-base/helpers/jsonHelpers';
import {
    digestClrEndorsementValue,
    hexClrEndorsementDigest,
} from '../../clr-renderer/clrChildEndorsementTarget';

/** Save a private copy before accepting the delivery. Reopening a claim reuses that copy. */
export const indexClrChildEndorsement = async ({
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
}): Promise<string> => {
    const { credential: delivered } = await resolveCredentialForClaim(wallet, deliveryUri);
    const signedContent = stringify(endorsement);
    if (stringify(delivered) !== signedContent) throw new Error('Endorsement delivery changed');

    const digest = hexClrEndorsementDigest(
        await digestClrEndorsementValue('claimed-endorsement', signedContent)
    );
    const id = `urn:learncard:clr-endorsement:sha256:${digest}`;
    const index = wallet.index.LearnCloud;
    if ((await index.get({ id })).length) return id;

    const uri = await wallet.store.LearnCloud.uploadEncrypted!(endorsement);
    const indexed = await index.add({
        id,
        uri,
        type: endorsement.type,
        endorsedId: targetId,
        subjectId: targetId,
        originalCredentialId: targetId,
        credentialId: targetId,
        issuedOn: endorsement.validFrom ?? endorsement.issuanceDate,
        category: 'Endorsement',
        title: endorsement.name,
        sharedUri,
        relationship,
        visibility: 'private',
    });
    if (!indexed) throw new Error('Endorsement was not indexed');
    return id;
};
