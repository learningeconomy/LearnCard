import type { VC } from '@learncard/types';
import type { ClrCredentialVerifier } from 'learn-card-base/helpers/credentials/clr/verification.types';
import { getBespokeLearnCard } from 'learn-card-base/helpers/walletHelpers';

export const verifyClrCertification: ClrCredentialVerifier = async credential => {
    // VerifyBoost merges the enclosed credential's checks into the wrapper result.
    // The base verifier checks the unchanged signed wrapper, including its own status.
    const wallet = await getBespokeLearnCard('a', undefined, { offline: true });
    return wallet.invoke.verifyCredential(credential as VC, {}, false);
};
