import type { VC } from '@learncard/types';
import { getCredentialSubjectAchievement } from 'learn-card-base/helpers/credentialHelpers';

// The student persona seed preserves this achievement ID when it issues a new copy.
const capstoneAchievementId = 'urn:uuid:c03a96dd-79b0-408d-9a8b-472466f19719';

export const getStagingCapstoneOpenButtonAttributes = (
    credential: VC,
    { instanceId, title, issuerName }: { instanceId: string; title?: string; issuerName?: string }
) => {
    if (getCredentialSubjectAchievement(credential)?.id !== capstoneAchievementId || !title) {
        return undefined;
    }

    return {
        id: `wallet-open-capstone-project-${instanceId}`,
        'aria-label': issuerName ? `Open ${title}, ${issuerName}` : `Open ${title}`,
    };
};
