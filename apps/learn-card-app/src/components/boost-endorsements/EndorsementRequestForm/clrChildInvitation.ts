import type { VC, VP } from '@learncard/types';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import { isClrKeyDid, isClrProfileController } from '../../clr-renderer/clrLearnerIdentity';
import {
    getClrChildEndorsementTarget,
    isClrChildEndorsementTargetId,
    type ClrChildEndorsementTarget,
} from '../../clr-renderer/clrChildEndorsementTarget';

export const CLR_CHILD_INVITATION_CONTEXT = {
    lcClrChildTarget: 'https://learncard.com/ns/clr-child-target',
    lcClrParentTitle: 'https://learncard.com/ns/clr-parent-title',
    lcClrLearnerProfile: 'https://learncard.com/ns/clr-learner-profile',
};

type ChildInvitation = VP & {
    lcClrChildTarget?: unknown;
    lcClrParentTitle?: unknown;
    lcClrLearnerProfile?: unknown;
};

export const verifyClrChildInvitation = async (
    wallet: BespokeLearnCard,
    presentation: VP,
    expectedId: unknown
): Promise<(ClrChildEndorsementTarget & { parentTitle?: string }) | undefined> => {
    const invitation = presentation as ChildInvitation;
    const credentials = invitation?.verifiableCredential;
    if (
        !isClrChildEndorsementTargetId(expectedId) ||
        invitation.lcClrChildTarget !== expectedId ||
        (invitation.lcClrParentTitle !== undefined &&
            typeof invitation.lcClrParentTitle !== 'string') ||
        typeof invitation.holder !== 'string' ||
        !invitation.proof ||
        !Array.isArray(credentials) ||
        credentials.length !== 1
    )
        return undefined;

    const target = await getClrChildEndorsementTarget(credentials[0], invitation.holder);
    if (!target || target.id !== expectedId || !(credentials[0] as VC).proof) return undefined;
    const [vpCheck, vcCheck] = await Promise.all([
        wallet.invoke.verifyPresentation(presentation, { proofPurpose: 'authentication' }),
        wallet.invoke.verifyCredential(target.credential, {}),
    ]);
    if (
        vpCheck.errors?.length ||
        !vpCheck.checks?.includes('proof') ||
        vcCheck.errors?.length ||
        !vcCheck.checks?.includes('proof')
    )
        return undefined;
    const profile = invitation.lcClrLearnerProfile;
    if (isClrKeyDid(target.learnerDid)) {
        if (
            typeof profile !== 'string' ||
            !(await isClrProfileController(wallet.invoke, profile, target.learnerDid))
        )
            return undefined;
    } else if (profile !== undefined) {
        return undefined;
    }
    return {
        ...target,
        learnerDid: typeof profile === 'string' ? profile : target.learnerDid,
        parentTitle: invitation.lcClrParentTitle?.trim() || undefined,
    };
};
