import type { VC, VP } from '@learncard/types';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import {
    getClrChildEndorsementTarget,
    isClrChildEndorsementTargetId,
    type ClrChildEndorsementTarget,
} from '../../clr-renderer/clrChildEndorsementTarget';

export const CLR_CHILD_INVITATION_CONTEXT = {
    lcClrChildTarget: 'https://learncard.com/ns/clr-child-target',
    lcClrParentTitle: 'https://learncard.com/ns/clr-parent-title',
};

type ChildInvitation = VP & { lcClrChildTarget?: unknown; lcClrParentTitle?: unknown };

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
    return { ...target, parentTitle: invitation.lcClrParentTitle?.trim() || undefined };
};
