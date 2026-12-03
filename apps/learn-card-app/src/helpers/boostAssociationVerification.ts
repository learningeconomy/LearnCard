import {
    MISSING_BOOST_ID_WARNING,
    VC,
    VerificationItem,
    VerificationStatus,
    VerificationStatusEnum,
} from '@learncard/types';

export const isMissingBoostAssociation = (
    verification: VerificationItem,
    verificationCredential?: VC
): boolean =>
    verification.status === VerificationStatusEnum.Error &&
    verification.message === MISSING_BOOST_ID_WARNING &&
    Array.isArray(verificationCredential?.type) &&
    verificationCredential.type.includes('BoostCredential') &&
    !verificationCredential.type.includes('CertifiedBoostCredential') &&
    !('boostId' in verificationCredential) &&
    !('boostCredential' in verificationCredential);

export type SharedBoostVerificationStatus = VerificationStatus | 'Not verified';

export const getSharedBoostVerificationStatus = (
    items: VerificationItem[],
    verificationCredential?: VC
): SharedBoostVerificationStatus => {
    let status: SharedBoostVerificationStatus =
        verificationCredential && items.length === 0
            ? 'Not verified'
            : VerificationStatusEnum.Success;

    for (const item of items) {
        if (item.status === VerificationStatusEnum.Failed) return item.status;
        if (item.status !== VerificationStatusEnum.Error) continue;
        if (!isMissingBoostAssociation(item, verificationCredential)) {
            status = item.status;
        } else if (status === VerificationStatusEnum.Success) {
            status = 'Not verified';
        }
    }

    return status;
};
