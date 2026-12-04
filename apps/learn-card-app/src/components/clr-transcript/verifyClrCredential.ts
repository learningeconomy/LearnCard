import type { VC } from '@learncard/types';
import type {
    ClrCertificationCheck,
    ClrCredentialVerifier,
} from 'learn-card-base/helpers/credentials/clr/verification.types';
import { getBespokeLearnCard } from 'learn-card-base/helpers/walletHelpers';

export const getClrCredentialVerifier = async (): Promise<ClrCredentialVerifier> => {
    // The base verifier checks only this signed credential. VerifyBoost aggregates
    // inner credentials and registry policy, neither of which is proof evidence.
    const wallet = await getBespokeLearnCard('a', undefined, { offline: true });
    return credential => wallet.invoke.verifyCredential(credential as VC, {}, false);
};

export const createClrCertificationCheck = (credential: VC): ClrCertificationCheck => ({
    credential,
    checkAuthenticity: async envelope => {
        const wallet = await getBespokeLearnCard('a');
        const result = await wallet.invoke.checkBoostAuthenticity(envelope as VC);
        return result?.state ?? 'unavailable';
    },
});
