import { environment } from '@environment';
import { recordInboxRefreshClaimUrl } from '@accesslayer/inbox-credential/refresh';
import { randomUUID } from 'node:crypto';
import {
    assertInboxRefreshEnabled,
    prepareInboxRefresh,
    getInboxRefreshReceipt,
    finalizeInboxRefresh,
    getInboxRefreshIssueKey,
    resumeInboxRefreshDelivery,
} from './inbox-refresh.helpers';
import { TRPCError } from '@trpc/server';
import {
    InboxDeliveryCheckpointError,
    InboxIssuancePreflightError,
} from './inbox-issuance-error.helpers';
import {
    VC,
    UnsignedVC,
    LCNNotificationTypeEnumValidator,
    LCNInboxStatusEnumValidator,
    VP,
    ContactMethodQueryType,
    InboxCredentialType,
    IssueInboxCredentialType,
    IssueInboxSigningAuthority,
} from '@learncard/types';

import { ProfileType, SigningAuthorityForUserType } from 'types/profile';
import type { IssuedCredential } from 'types/credential';
import { setCredentialSubjectIds } from '@helpers/credentialSubject.helpers';
import { getBitstringStatusListEntries } from '@learncard/helpers';
import { createInboxCredential } from '@accesslayer/inbox-credential/create';
import { Context } from '@routes';
import { getAppDidWeb } from '@helpers/did.helpers';
import {
    createDeliveredRelationship,
    createEmailSentRelationship,
} from '@accesslayer/inbox-credential/relationships/create';
import {
    getContactMethodByValue,
    getContactMethodsForProfile,
} from '@accesslayer/contact-method/read';
import { createContactMethod } from '@accesslayer/contact-method/create';
import { getProfileByVerifiedContactMethod } from '@accesslayer/contact-method/relationships/read';
import { getProfileByContactMethod } from '@accesslayer/contact-method/read';
import { doesProfileManageProfile } from '@accesslayer/profile-manager/relationships/read';
import { getProfilesThatManageAProfile } from '@accesslayer/profile/relationships/read';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import { isRelationshipBlocked } from '@helpers/connection.helpers';
import type { PersonalEmailInboxBinding } from 'types/inbox-batch';
import { getProfileForInboxCredential } from '@accesslayer/inbox-credential/read';
import { sendCredential } from '@helpers/credential.helpers';
import { prepareCredentialFromBoost, getBoostUri, sendBoost } from '@helpers/boost.helpers';
import { getBoostByUri } from '@accesslayer/boost/read';
import { issueCredentialWithSigningAuthority } from '@helpers/signingAuthority.helpers';
import { getSigningAuthorityForUserByName } from '@accesslayer/signing-authority/relationships/read';
import { generateInboxClaimToken, generateClaimUrl } from '@helpers/contact-method.helpers';
import { getDeliveryService } from '@services/delivery/delivery.factory';
import {
    generateGuardianCredentialApprovalToken,
    generateGuardianCredentialApprovalUrl,
} from '@helpers/guardian-approval.helpers';
import { addNotificationToQueue } from '@helpers/notifications.helpers';
import { getNotificationMessage } from '@helpers/notificationMessages';
import { resolveRecipientLocale } from '@helpers/getRecipientLocale.helpers';
import { logCredentialDelivered } from '@helpers/activity.helpers';
import { getLearnCard, getEmptyLearnCard } from '@helpers/learnCard.helpers';
import { getPrimarySigningAuthorityForUser } from '@accesslayer/signing-authority/relationships/read';
import { getRegistryService } from '@services/registry/registry.factory';

export const verifyCredentialCanBeSigned = async (credential: UnsignedVC): Promise<boolean> => {
    try {
        const learnCard = await getLearnCard(undefined, true);
        const testCredential = { ...credential, issuer: learnCard.id.did() };
        await learnCard.invoke.issueCredential(testCredential);
    } catch (error) {
        console.error('[verifyCredentialCanBeSigned] Pre-flight signing failed:', error);
        return false;
    }
    return true;
};

export const claimIntoInbox = async (
    issuerProfile: ProfileType,
    signingAuthorityForUser: SigningAuthorityForUserType,
    recipient: ContactMethodQueryType,
    credential: VC | UnsignedVC | VP,
    configuration: IssueInboxCredentialType['configuration'] & {
        integrationId?: string;
        activityId?: string;
    } = {},
    ctx: Context,
    listingSlug?: string
): Promise<{
    status: 'PENDING' | 'ISSUED' | 'EXPIRED' | 'CLAIMED' | 'DELIVERED'; // DELIVERED & CLAIMED are deprecated, use ISSUED
    inboxCredential: InboxCredentialType;
    recipientDid?: string;
}> => {
    const { webhookUrl, expiresInDays, integrationId, activityId } = configuration;

    const isSigned = !!credential?.proof;

    if (!isSigned && !signingAuthorityForUser) {
        throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Unsigned credentials require a signing authority',
        });
    }

    // Check if recipient already exists with verified email
    const existingProfile = await getProfileByVerifiedContactMethod(
        recipient.type,
        recipient.value
    );

    if (existingProfile) {
        let issued: IssuedCredential;
        if (isSigned) {
            const signedCredential = credential as VC;
            const learnCard = await getEmptyLearnCard();
            issued = {
                kind: 'issued-credential',
                credential: await learnCard.invoke.createDagJwe(signedCredential, [
                    existingProfile.did,
                    issuerProfile.did,
                ]),
                statusEntries: getBitstringStatusListEntries(signedCredential),
            };
        } else {
            const unsignedCredential = credential as UnsignedVC;
            setCredentialSubjectIds(unsignedCredential, existingProfile.did);
            // Listings sign as the app, but the issuing profile must remain a reader.
            const ownerDidOverride = listingSlug
                ? getAppDidWeb(ctx.domain, listingSlug)
                : undefined;
            issued = await issueCredentialWithSigningAuthority(
                { type: 'profile', profile: issuerProfile },
                unsignedCredential,
                signingAuthorityForUser,
                ctx.domain,
                undefined,
                ownerDidOverride,
                undefined,
                [issuerProfile.did]
            );
        }
        await sendCredential(
            issuerProfile,
            existingProfile,
            issued,
            ctx.domain,
            undefined,
            activityId,
            integrationId
        );
        const finalizedInboxCredential = await createInboxCredential({
            // Delivered audit rows never retain a credential payload.
            credential: '',
            isSigned: true,
            delivered: true,
            isAccepted: true,
            recipient,
            issuerProfile,
            webhookUrl,
            integrationId,
            activityId,
            expiresInDays,
        });
        return {
            status: LCNInboxStatusEnumValidator.enum.ISSUED,
            inboxCredential: finalizedInboxCredential,
            recipientDid: existingProfile.did,
        };
    } else {
        // Store in inbox for claiming
        const inboxCredential = await createInboxCredential({
            credential: JSON.stringify(credential),
            isSigned,
            isAccepted: true,
            recipient,
            issuerProfile,
            webhookUrl,
            integrationId,
            activityId,
            signingAuthority: {
                endpoint: signingAuthorityForUser.signingAuthority.endpoint,
                name: signingAuthorityForUser.relationship.name,
                ...(listingSlug ? { listingSlug } : {}),
            },
            expiresInDays,
        });

        return {
            status: LCNInboxStatusEnumValidator.enum.PENDING,
            inboxCredential: inboxCredential,
        };
    }
};

/**
 * Whether a credential is taken as already signed, and so delivered as it is without the signing
 * authority. Exported so that a check made before `issueToInbox` cannot disagree with it.
 */
export const isSignedInboxCredential = (credential: VC | UnsignedVC | VP): boolean =>
    !!credential?.proof;

const personalEmailUnavailable = () =>
    new InboxIssuancePreflightError({
        code: 'FORBIDDEN',
        message: 'The confirmed badge destination is unavailable.',
    });

const readPersonalEmailInboxRecipient = async (
    sender: ProfileType,
    binding: PersonalEmailInboxBinding
): Promise<ProfileType | null> => {
    const target = await getProfileByVerifiedContactMethod('email', binding.recipientEmail);
    if (binding.recipient.type === 'verifiedWallet' && target?.did !== binding.recipient.did) {
        throw personalEmailUnavailable();
    }
    if (
        target &&
        (target.did === sender.did ||
            target.isServiceProfile ||
            (target.type !== undefined && target.type !== 'person') ||
            (await isRelationshipBlocked(sender, target)))
    ) {
        throw personalEmailUnavailable();
    }
    return target;
};

export const createPersonalEmailInboxBinding = async (
    sender: ProfileType,
    recipientEmail: string
): Promise<PersonalEmailInboxBinding> => {
    const binding = { senderDid: sender.did, recipientEmail: recipientEmail.trim().toLowerCase() };
    const target = await readPersonalEmailInboxRecipient(sender, {
        ...binding,
        recipient: { type: 'claimEmail' },
    });
    return {
        ...binding,
        recipient: target ? { type: 'verifiedWallet', did: target.did } : { type: 'claimEmail' },
    };
};

export const issueToInbox = async (
    issuerProfile: ProfileType,
    recipient: ContactMethodQueryType,
    credential: VC | UnsignedVC | VP,
    configuration: IssueInboxCredentialType['configuration'] & {
        boostUri?: string;
        activityId?: string;
        integrationId?: string;
        guardianEmail?: string;
        refresh?: boolean;
        idempotencyKey?: string;
        refreshRequestDigest?: string;
        refreshRequestDigestCandidates?: string[];
    } = {},
    ctx: Context,
    /** Queue ownership checkpoint immediately before delivery or inbox persistence. */
    beforeDelivery?: () => Promise<void>,
    personalEmailBinding?: PersonalEmailInboxBinding
): Promise<{
    refresh?: import('@learncard/types').InboxCredentialRefreshReceipt;
    status: 'PENDING' | 'ISSUED' | 'EXPIRED' | 'DELIVERED' | 'CLAIMED'; // DELIVERED & CLAIMED are deprecated, use ISSUED
    inboxCredential: InboxCredentialType;
    claimUrl?: string;
    recipientDid?: string;
    guardianStatus?: 'AWAITING_GUARDIAN' | 'GUARDIAN_APPROVED' | 'GUARDIAN_REJECTED';
}> => {
    const {
        signingAuthority: _signingAuthority,
        webhookUrl,
        expiresInDays,
        delivery,
        boostUri,
        activityId,
        integrationId,
        guardianEmail,
    } = configuration;
    if (configuration.refresh) {
        await assertInboxRefreshEnabled(ctx.user?.scope);
        if (
            credential.proof ||
            credential.type.includes('VerifiablePresentation') ||
            Array.isArray(credential.credentialSubject)
        ) {
            throw new TRPCError({
                code: 'BAD_REQUEST',
                message:
                    'Inbox refresh requires an unsigned credential with a single subject and a signing authority.',
            });
        }
    }
    if (
        personalEmailBinding &&
        (issuerProfile.did !== personalEmailBinding.senderDid ||
            recipient.type !== 'email' ||
            recipient.value !== personalEmailBinding.recipientEmail)
    ) {
        throw personalEmailUnavailable();
    }
    const readBoundRecipient = async (binding: PersonalEmailInboxBinding) => {
        const currentIssuer = await getProfileByProfileId(issuerProfile.profileId);
        if (!currentIssuer || currentIssuer.did !== binding.senderDid) {
            throw personalEmailUnavailable();
        }
        return readPersonalEmailInboxRecipient(currentIssuer, binding);
    };
    const isSigned = isSignedInboxCredential(credential);
    let signingAuthority: IssueInboxSigningAuthority | undefined = _signingAuthority;
    let deliveryCheckpointReached = beforeDelivery === undefined;
    const checkpointDelivery = async (): Promise<void> => {
        await beforeDelivery?.();
        deliveryCheckpointReached = true;
    };
    const assertDeliveryCheckpoint = (result: InboxDeliveryCheckpointError['result']): void => {
        if (!deliveryCheckpointReached) throw new InboxDeliveryCheckpointError(result);
    };

    if (recipient.type === 'phone') {
        const isTrusted = await getRegistryService().isTrusted(issuerProfile.did);
        if (!isTrusted) {
            throw new InboxIssuancePreflightError({
                code: 'FORBIDDEN',
                message:
                    'Sending credentials via phone is a feature reserved for members of the LearnCard Trusted Registry. Email delivery is available for all issuers. To verify your issuer, visit: https://docs.learncard.com/how-to-guides/verify-my-issuer',
            });
        }
    }

    // Validate that unsigned credentials have signing authority
    if (!isSigned && !signingAuthority) {
        /**  If credential is unsigned & no signing authority provided in configuration
         * Then, try to retrieve the primary signing authority for user.
         * This is the 'default' path so users can send credentials quickly with our API
         **/
        const primary = await getPrimarySigningAuthorityForUser(issuerProfile);

        if (primary) {
            signingAuthority = {
                endpoint: primary.signingAuthority.endpoint,
                name: primary.relationship.name,
            };

            /**  If the user is relying on a primary signing authority, we should verify that the credential they submitted can be issued.
             * This check doesn't happen if the user submits a custom signing authority through configuration. We assume, in that case,
             * the user has verified that the credential can be issued. Our API cannot replicate the logic of their unknown, external service.
             * By providing this parameter, the developer explicitly takes responsibility for the signing process. We trust them and proceed.
             **/
            if (!(await verifyCredentialCanBeSigned(credential as UnsignedVC))) {
                throw new InboxIssuancePreflightError({
                    code: 'BAD_REQUEST',
                    message:
                        'Credential failed to pass a pre-flight issuance test. Please verify that the credential is well-formed and can be issued.',
                });
            }
        } else {
            throw new InboxIssuancePreflightError({
                code: 'BAD_REQUEST',
                message: 'Unsigned credentials require a signing authority',
            });
        }
    }

    if (
        configuration.refresh &&
        (!signingAuthority ||
            !(await getSigningAuthorityForUserByName(
                issuerProfile,
                signingAuthority.endpoint,
                signingAuthority.name
            )))
    ) {
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Signing authority not found for issuer',
        });
    }

    let existingProfile = personalEmailBinding
        ? await readBoundRecipient(personalEmailBinding)
        : await getProfileByVerifiedContactMethod(recipient.type, recipient.value);

    // Check if the recipient is a managed child (has a guardian via MANAGES relationship).
    // Managed children need guardian approval for all inbox credentials, even without explicit guardianEmail.
    // Service profiles (orgs) are managed for admin purposes, not guardianship.
    let recipientManagers =
        existingProfile && !existingProfile.isServiceProfile
            ? await getProfilesThatManageAProfile(existingProfile.profileId)
            : [];
    const recipientIsManaged = recipientManagers.length > 0;

    if (
        existingProfile &&
        !guardianEmail &&
        !recipientIsManaged &&
        !configuration.refresh &&
        personalEmailBinding?.recipient.type !== 'claimEmail'
    ) {
        let issued: IssuedCredential;
        if (isSigned) {
            const signedCredential = credential as VC;
            const learnCard = await getEmptyLearnCard();
            issued = {
                kind: 'issued-credential',
                credential: await learnCard.invoke.createDagJwe(signedCredential, [
                    existingProfile.did,
                    issuerProfile.did,
                ]),
                statusEntries: getBitstringStatusListEntries(signedCredential),
            };
        } else {
            const signingAuthorityForUser = await getSigningAuthorityForUserByName(
                issuerProfile,
                signingAuthority!.endpoint,
                signingAuthority!.name
            );
            if (!signingAuthorityForUser) {
                throw new InboxIssuancePreflightError({
                    code: 'NOT_FOUND',
                    message: 'Signing authority not found for issuer',
                });
            }
            const unsignedCredential = credential as UnsignedVC;
            setCredentialSubjectIds(unsignedCredential, existingProfile.did);
            issued = await issueCredentialWithSigningAuthority(
                { type: 'profile', profile: issuerProfile },
                unsignedCredential,
                signingAuthorityForUser,
                ctx.domain
            );
        }
        const boost = boostUri ? await getBoostByUri(boostUri) : undefined;
        if (personalEmailBinding) {
            const currentRecipient = await readBoundRecipient(personalEmailBinding);
            if (
                !currentRecipient ||
                currentRecipient.profileId !== existingProfile.profileId ||
                (await getProfilesThatManageAProfile(currentRecipient.profileId)).length > 0
            ) {
                throw personalEmailUnavailable();
            }
        }
        await checkpointDelivery();
        if (boostUri && boost) {
            await sendBoost({
                from: { type: 'profile', profile: issuerProfile },
                to: existingProfile,
                boost,
                credential: issued,
                domain: ctx.domain,
                activityId,
                integrationId,
            });
        } else {
            await sendCredential(
                issuerProfile,
                existingProfile,
                issued,
                ctx.domain,
                undefined,
                activityId,
                integrationId
            );
        }
        // Record successful delivery without creating temporary service-readable escrow.
        const finalizedInboxCredential = await createInboxCredential({
            // Delivered audit rows never retain a credential payload.
            credential: '',
            isSigned: true,
            delivered: true,
            recipient,
            issuerProfile,
            webhookUrl,
            boostUri,
            activityId,
            integrationId,
            expiresInDays,
        });

        // Log credential activity for auto-delivery
        if (activityId) {
            await logCredentialDelivered({
                activityId,
                actorProfileId: issuerProfile.profileId,
                onBehalfOf: ctx.user?.onBehalfOf,
                recipientType: recipient.type as 'email' | 'phone',
                recipientIdentifier: recipient.value,
                recipientProfileId: existingProfile.profileId,
                boostUri,
                inboxCredentialId: finalizedInboxCredential.id,
                integrationId,
                source: 'send',
            });
        }

        await createDeliveredRelationship(
            issuerProfile.profileId,
            finalizedInboxCredential.id,
            existingProfile.did,
            'auto-delivery'
        );

        // Send webhook if configured
        if (webhookUrl) {
            const learnCard = await getLearnCard();
            await addNotificationToQueue({
                webhookUrl,
                type: LCNNotificationTypeEnumValidator.enum.ISSUANCE_DELIVERED,
                from: { did: learnCard.id.did() },
                to: issuerProfile,
                message: getNotificationMessage(
                    'issuanceDelivered',
                    resolveRecipientLocale(issuerProfile),
                    {
                        issuer: issuerProfile.displayName,
                        recipientType: recipient.type,
                        recipientValue: recipient.value,
                    }
                ),
                data: {
                    inbox: {
                        issuanceId: finalizedInboxCredential.id,
                        status: LCNInboxStatusEnumValidator.enum.ISSUED,
                        recipient: {
                            contactMethod: recipient,
                            learnCardId: existingProfile.did,
                        },
                        timestamp: new Date().toISOString(),
                    },
                },
            });
        }

        assertDeliveryCheckpoint({
            issuanceId: finalizedInboxCredential.id,
            status: LCNInboxStatusEnumValidator.enum.ISSUED,
            recipientDid: existingProfile.did,
        });
        return {
            status: LCNInboxStatusEnumValidator.enum.ISSUED,
            inboxCredential: finalizedInboxCredential,
            recipientDid: existingProfile.did,
        };
    } else {
        // Store in inbox for claiming. A verified-wallet approval must never become a bearer link.
        if (personalEmailBinding) {
            if (personalEmailBinding.recipient.type === 'verifiedWallet') {
                throw personalEmailUnavailable();
            }
            existingProfile = await readBoundRecipient(personalEmailBinding);
            recipientManagers = existingProfile
                ? await getProfilesThatManageAProfile(existingProfile.profileId)
                : [];
        }
        // Guardian gate if issuer specified guardianEmail OR recipient is a managed child.
        const needsGuardianGate = !!guardianEmail || recipientManagers.length > 0;
        const preparedRefresh = configuration.refresh
            ? await prepareInboxRefresh(credential, issuerProfile, ctx.domain)
            : undefined;
        if (preparedRefresh) credential = preparedRefresh.credential;
        await checkpointDelivery();
        const inboxCredential = await createInboxCredential({
            ...(preparedRefresh
                ? {
                      refresh: {
                          aggregate: preparedRefresh.aggregate,
                          issueKey: getInboxRefreshIssueKey(
                              issuerProfile.profileId,
                              configuration.idempotencyKey ?? randomUUID()
                          ),
                          requestDigest: configuration.refreshRequestDigest!,
                          requestDigestCandidates: configuration.refreshRequestDigestCandidates,
                      },
                  }
                : {}),
            credential: JSON.stringify(credential),
            isSigned,
            recipient,
            issuerProfile,
            webhookUrl,
            boostUri,
            activityId,
            integrationId,
            signingAuthority,
            expiresInDays,
            ...(guardianEmail ? { guardianEmail } : {}),
            ...(needsGuardianGate ? { guardianStatus: 'AWAITING_GUARDIAN' as const } : {}),
            // Nothing is signed until the recipient claims: the claim checks this grant again.
            ...(ctx.user?.delegate
                ? {
                      delegation: {
                          grantId: ctx.user.delegate.grantId,
                          delegateDid: ctx.user.delegate.actorDid,
                          ownerProfileId: ctx.user.delegate.ownerProfileId,
                      },
                  }
                : {}),
        });

        const refresh = inboxCredential.refreshId
            ? await getInboxRefreshReceipt(inboxCredential.refreshId, ctx.domain)
            : undefined;
        if (refresh && existingProfile && !needsGuardianGate) {
            await finalizeInboxRefresh({
                inboxId: inboxCredential.id,
                holderDid: existingProfile.did,
                holderProfile: existingProfile,
                domain: ctx.domain,
                accepted: false,
            });
            await resumeInboxRefreshDelivery(refresh.refreshId, ctx.domain);
            await createDeliveredRelationship(
                issuerProfile.profileId,
                inboxCredential.id,
                existingProfile.did,
                'auto-delivery'
            );
            if (activityId)
                await logCredentialDelivered({
                    activityId,
                    actorProfileId: issuerProfile.profileId,
                    onBehalfOf: ctx.user?.onBehalfOf,
                    recipientType: recipient.type,
                    recipientIdentifier: recipient.value,
                    recipientProfileId: existingProfile.profileId,
                    boostUri,
                    inboxCredentialId: inboxCredential.id,
                    integrationId,
                    source: 'send',
                });
            if (webhookUrl)
                await addNotificationToQueue({
                    webhookUrl,
                    type: LCNNotificationTypeEnumValidator.enum.ISSUANCE_DELIVERED,
                    from: { did: (await getLearnCard()).id.did() },
                    to: issuerProfile,
                    message: getNotificationMessage(
                        'issuanceDelivered',
                        resolveRecipientLocale(issuerProfile),
                        {
                            issuer: issuerProfile.displayName,
                            recipientType: recipient.type,
                            recipientValue: recipient.value,
                        }
                    ),
                    data: {
                        inbox: {
                            issuanceId: inboxCredential.id,
                            status: LCNInboxStatusEnumValidator.enum.ISSUED,
                            recipient: {
                                contactMethod: recipient,
                                learnCardId: existingProfile.did,
                            },
                            timestamp: new Date().toISOString(),
                        },
                    },
                });
            // Existing accounts receive the signed credential in their app inbox.
            // Send the email there too, without a claim token for an already-bound delivery.
            if (recipient.type === 'email' && !delivery?.suppress) {
                try {
                    const appUrl = environment.IS_OFFLINE
                        ? generateClaimUrl('')
                        : ctx.tenant?.emailBranding?.appUrl || generateClaimUrl('');
                    await getDeliveryService(recipient).send({
                        contactMethod: recipient,
                        templateId: 'universal-inbox-claim',
                        templateModel: {
                            claimUrl: new URL('/notifications', appUrl).href,
                            issuer: { name: issuerProfile.displayName },
                            credential: { name: credential.name },
                        },
                        branding: ctx.tenant?.emailBranding,
                        locale: resolveRecipientLocale(existingProfile),
                        messageStream: 'universal-inbox',
                    });
                } catch {
                    // The credential and in-app notification are already durable. An
                    // email transport failure must not turn that delivery into an error.
                    console.warn('Inbox refresh: initial email failed after auto-delivery.');
                }
            }
            return {
                status: 'ISSUED',
                inboxCredential: {
                    ...inboxCredential,
                    currentStatus: 'ISSUED',
                    credential: undefined,
                },
                recipientDid: existingProfile.did,
                refresh: { ...refresh, holderDid: existingProfile.did },
            };
        }

        // Generate claim token
        let recipientContactMethod = await getContactMethodByValue(recipient.type, recipient.value);
        if (!recipientContactMethod) {
            recipientContactMethod = await createContactMethod({
                type: recipient.type,
                value: recipient.value,
                isVerified: false,
            });
        }

        if (guardianEmail) {
            // Guardian gate: send TWO emails instead of the normal claim email
            // 1) Student: "Your guardian must approve before you can claim"
            const studentDeliveryService = getDeliveryService(recipient);
            await studentDeliveryService.send({
                contactMethod: recipient,
                templateId: 'credential-awaiting-guardian',
                templateModel: {
                    issuer: {
                        name: issuerProfile.displayName,
                        ...(delivery?.template?.model?.issuer ?? {}),
                    },
                    credential: {
                        name: (credential as any)?.name,
                        ...(delivery?.template?.model?.credential ?? {}),
                    },
                    recipient: {
                        ...(delivery?.template?.model?.recipient ?? {}),
                        ...(recipient.type === 'email' ? { email: recipient.value } : {}),
                    },
                },
                branding: ctx.tenant?.emailBranding,
                locale: resolveRecipientLocale(existingProfile),
                messageStream: 'universal-inbox',
            });

            // 2) Guardian: "Approval required — click to review and approve"
            const approvalToken = await generateGuardianCredentialApprovalToken(
                inboxCredential.id,
                guardianEmail
            );
            const approvalUrl = generateGuardianCredentialApprovalUrl(
                approvalToken,
                ctx.tenant?.emailBranding?.appUrl
            );

            const guardianDeliveryService = getDeliveryService({
                type: 'email',
                value: guardianEmail,
            });
            await guardianDeliveryService.send({
                contactMethod: { type: 'email', value: guardianEmail },
                templateId: 'guardian-credential-approval',
                templateModel: {
                    approvalUrl,
                    approvalToken,
                    issuer: {
                        name: issuerProfile.displayName,
                        ...(delivery?.template?.model?.issuer ?? {}),
                    },
                    credential: {
                        name: (credential as any)?.name,
                        ...(delivery?.template?.model?.credential ?? {}),
                    },
                    recipient: {
                        ...(delivery?.template?.model?.recipient ?? {}),
                        ...(recipient.type === 'email' ? { email: recipient.value } : {}),
                    },
                },
                branding: ctx.tenant?.emailBranding,
                // Guardian email may not have a profile yet; fall back to the child's locale.
                locale: resolveRecipientLocale(existingProfile),
                messageStream: 'universal-inbox',
            });

            // Check if guardian already has an account with MANAGES relationship
            // If so, also send an in-app notification for faster approval
            try {
                const guardianContactMethod = await getContactMethodByValue('email', guardianEmail);
                if (guardianContactMethod) {
                    const guardianProfile = await getProfileByContactMethod(
                        guardianContactMethod.id
                    );
                    if (guardianProfile) {
                        const childProfile = await getProfileForInboxCredential(inboxCredential.id);
                        if (childProfile) {
                            const manages = await doesProfileManageProfile(
                                guardianProfile.profileId,
                                childProfile.profileId
                            );
                            if (manages) {
                                // Parse credential name for the notification
                                let credentialName: string | undefined;
                                try {
                                    credentialName =
                                        (credential as any)?.name ??
                                        (credential as any)?.credentialSubject?.achievement?.name;
                                } catch {}

                                await addNotificationToQueue({
                                    type: LCNNotificationTypeEnumValidator.enum
                                        .GUARDIAN_APPROVAL_PENDING,
                                    to: guardianProfile,
                                    from: issuerProfile,
                                    message: getNotificationMessage(
                                        'guardianApprovalPending',
                                        resolveRecipientLocale(guardianProfile),
                                        {
                                            credentialName: credentialName ?? 'A credential',
                                            childName: childProfile.displayName ?? 'your student',
                                            issuer: issuerProfile.displayName,
                                        }
                                    ),
                                    data: {
                                        inboxCredentialId: inboxCredential.id,
                                        childProfileId: childProfile.profileId,
                                        childDisplayName: childProfile.displayName ?? '',
                                        credentialName: credentialName ?? '',
                                        issuerDisplayName: issuerProfile.displayName,
                                    },
                                });
                            }
                        }
                    }
                }
            } catch (err) {
                console.error('[issueToInbox] Failed to send guardian in-app notification:', err);
                // Non-critical — email path is always available as fallback
            }
        } else if (!guardianEmail && recipientIsManaged) {
            // Auto-detected managed child: look up guardian email(s) and send approval emails + in-app notifications
            try {
                const childProfile = await getProfileForInboxCredential(inboxCredential.id);

                let credentialName: string | undefined;
                try {
                    credentialName =
                        (credential as any)?.name ??
                        (credential as any)?.credentialSubject?.achievement?.name;
                } catch {}

                for (const guardianProfile of recipientManagers) {
                    // Look up guardian's verified email to send approval email
                    const guardianContactMethods = await getContactMethodsForProfile(
                        guardianProfile.did
                    );
                    const guardianVerifiedEmail = guardianContactMethods.find(
                        cm => cm.type === 'email' && cm.isVerified
                    );

                    if (guardianVerifiedEmail) {
                        // Send approval email to guardian (same flow as explicit guardianEmail)
                        const approvalToken = await generateGuardianCredentialApprovalToken(
                            inboxCredential.id,
                            guardianVerifiedEmail.value
                        );
                        const approvalUrl = generateGuardianCredentialApprovalUrl(
                            approvalToken,
                            ctx.tenant?.emailBranding?.appUrl
                        );

                        const guardianDeliveryService = getDeliveryService({
                            type: 'email',
                            value: guardianVerifiedEmail.value,
                        });
                        await guardianDeliveryService.send({
                            contactMethod: { type: 'email', value: guardianVerifiedEmail.value },
                            templateId: 'guardian-credential-approval',
                            templateModel: {
                                approvalUrl,
                                approvalToken,
                                issuer: {
                                    name: issuerProfile.displayName,
                                    ...(delivery?.template?.model?.issuer ?? {}),
                                },
                                credential: {
                                    name: (credential as any)?.name,
                                    ...(delivery?.template?.model?.credential ?? {}),
                                },
                                recipient: {
                                    ...(delivery?.template?.model?.recipient ?? {}),
                                    ...(recipient.type === 'email'
                                        ? { email: recipient.value }
                                        : {}),
                                },
                            },
                            branding: ctx.tenant?.emailBranding,
                            locale: resolveRecipientLocale(guardianProfile),
                            messageStream: 'universal-inbox',
                        });
                    }

                    // Also send in-app notification
                    await addNotificationToQueue({
                        type: LCNNotificationTypeEnumValidator.enum.GUARDIAN_APPROVAL_PENDING,
                        to: guardianProfile,
                        from: issuerProfile,
                        message: getNotificationMessage(
                            'guardianApprovalPending',
                            resolveRecipientLocale(guardianProfile),
                            {
                                credentialName: credentialName ?? 'A credential',
                                childName: childProfile?.displayName ?? 'your student',
                                issuer: issuerProfile.displayName,
                            }
                        ),
                        data: {
                            inboxCredentialId: inboxCredential.id,
                            childProfileId: childProfile?.profileId ?? '',
                            childDisplayName: childProfile?.displayName ?? '',
                            credentialName: credentialName ?? '',
                            issuerDisplayName: issuerProfile.displayName,
                        },
                    });
                }
            } catch (err) {
                console.error(
                    '[issueToInbox] Failed to send guardian notifications for managed child:',
                    err
                );
            }

            // Still send the normal claim email to the child so they know a credential arrived
            if (!delivery?.suppress) {
                const emailClaimToken = await generateInboxClaimToken(
                    recipientContactMethod.id,
                    expiresInDays ? 24 * expiresInDays : 24,
                    true
                );
                const emailClaimUrl = generateClaimUrl(emailClaimToken);
                await createEmailSentRelationship(
                    issuerProfile.did,
                    inboxCredential?.id,
                    recipient.value,
                    emailClaimToken
                );

                const deliveryService = getDeliveryService(recipient);
                const injectedTemplateFields = {
                    recipient: {
                        ...(delivery?.template?.model?.recipient ?? {}),
                        ...(recipientContactMethod
                            ? {
                                  ...(recipientContactMethod.type === 'email'
                                      ? {
                                            email: recipientContactMethod.value,
                                        }
                                      : {}),
                                  ...(recipientContactMethod.type === 'phone'
                                      ? {
                                            phone: recipientContactMethod.value,
                                        }
                                      : {}),
                              }
                            : {}),
                    },
                    issuer: {
                        name: issuerProfile.displayName,
                        ...(delivery?.template?.model?.issuer ?? {}),
                    },
                    credential: {
                        name: (credential as any)?.name,
                        ...(delivery?.template?.model?.credential ?? {}),
                    },
                };

                await deliveryService.send({
                    contactMethod: recipient,
                    templateId: delivery?.template?.id || 'universal-inbox-claim',
                    templateModel: {
                        claimUrl: emailClaimUrl,
                        emailClaimUrl,
                        claimToken: emailClaimToken,
                        ...injectedTemplateFields,
                    },
                    branding: ctx.tenant?.emailBranding,
                    locale: resolveRecipientLocale(existingProfile),
                    messageStream: 'universal-inbox',
                });
            }
        } else if (!delivery?.suppress) {
            const emailClaimToken = await generateInboxClaimToken(
                recipientContactMethod.id,
                expiresInDays ? 24 * expiresInDays : 24,
                true
            );
            const emailClaimUrl = generateClaimUrl(emailClaimToken);
            // Record email being sent
            await createEmailSentRelationship(
                issuerProfile.did,
                inboxCredential?.id,
                recipient.value,
                emailClaimToken
            );

            // Send claim email
            const deliveryService = getDeliveryService(recipient);
            // Only inject whitelisted template fields.
            const injectedTemplateFields = {
                recipient: {
                    ...(delivery?.template?.model?.recipient ?? {}),
                    ...(recipientContactMethod
                        ? {
                              ...(recipientContactMethod.type === 'email'
                                  ? {
                                        email: recipientContactMethod.value,
                                    }
                                  : {}),
                              ...(recipientContactMethod.type === 'phone'
                                  ? {
                                        phone: recipientContactMethod.value,
                                    }
                                  : {}),
                          }
                        : {}),
                },
                issuer: {
                    name: issuerProfile.displayName,
                    ...(delivery?.template?.model?.issuer ?? {}),
                },
                credential: {
                    name: (credential as any)?.name,
                    ...(delivery?.template?.model?.credential ?? {}),
                },
            };

            await deliveryService.send({
                contactMethod: recipient,
                templateId: delivery?.template?.id || 'universal-inbox-claim',
                templateModel: {
                    claimUrl: emailClaimUrl,
                    ...injectedTemplateFields,
                },
                branding: ctx.tenant?.emailBranding,
                locale: resolveRecipientLocale(existingProfile),
                messageStream: 'universal-inbox',
            });
        }

        // Send webhook if configured
        if (webhookUrl) {
            const learnCard = await getLearnCard();
            await addNotificationToQueue({
                webhookUrl,
                type: LCNNotificationTypeEnumValidator.enum.ISSUANCE_DELIVERED,
                from: { did: learnCard.id.did() },
                to: issuerProfile,
                message: getNotificationMessage(
                    'issuanceDelivered',
                    resolveRecipientLocale(issuerProfile),
                    {
                        issuer: issuerProfile.displayName,
                        recipientType: recipient.type,
                        recipientValue: recipient.value,
                    }
                ),
                data: {
                    inbox: {
                        issuanceId: inboxCredential.id,
                        status: LCNInboxStatusEnumValidator.enum.PENDING,
                        recipient: {
                            contactMethod: recipient,
                        },
                        timestamp: new Date().toISOString(),
                    },
                },
            });
        }

        const claimToken = await generateInboxClaimToken(
            recipientContactMethod.id,
            expiresInDays ? 24 * expiresInDays : 24,
            false
        );
        const claimUrl = refresh
            ? await recordInboxRefreshClaimUrl(inboxCredential.id, generateClaimUrl(claimToken))
            : generateClaimUrl(claimToken);

        assertDeliveryCheckpoint({
            issuanceId: inboxCredential.id,
            status: LCNInboxStatusEnumValidator.enum.PENDING,
            claimUrl,
            ...(guardianEmail ? { guardianStatus: 'AWAITING_GUARDIAN' as const } : {}),
        });
        return {
            status: LCNInboxStatusEnumValidator.enum.PENDING,
            inboxCredential,
            claimUrl,
            ...(refresh ? { refresh } : {}),
            ...(guardianEmail ? { guardianStatus: 'AWAITING_GUARDIAN' as const } : {}),
        };
    }
};

/**
 * Resolves an input into the credential that issueToInbox consumes. Keeping this outside either
 * route makes direct credentials and Boost templates behave identically for single and batch
 * issuance, including template rendering, Boost metadata, and standard client-facing errors.
 */
export const resolveInboxCredentialInput = async (
    input: IssueInboxCredentialType,
    ctx: Context
): Promise<{ credential: VC | UnsignedVC | VP; resolvedBoostUri?: string }> => {
    const { templateUri, configuration } = input;
    // A direct credential wins when both fields are present, matching the existing single-route
    // behavior. A template is only loaded when the caller supplied no credential.
    let credential = input.credential;
    let resolvedBoostUri: string | undefined;

    if (templateUri && !credential) {
        const boostInstance = await getBoostByUri(templateUri);

        if (!boostInstance) {
            throw new TRPCError({
                code: 'NOT_FOUND',
                message: `Boost not found: ${templateUri}`,
            });
        }

        if (!boostInstance.dataValues.boost) {
            throw new TRPCError({
                code: 'BAD_REQUEST',
                message: `Boost does not contain a credential template: ${templateUri}`,
            });
        }

        try {
            // Use shared helper to prepare credential with templateData rendering,
            // issuance date, boostId injection, and OBv3 alignments
            resolvedBoostUri = getBoostUri(boostInstance.id, ctx.domain);

            credential = await prepareCredentialFromBoost(
                boostInstance,
                resolvedBoostUri,
                ctx.domain,
                { templateData: configuration?.templateData as Record<string, unknown> }
            );
        } catch (e) {
            console.error('Failed to prepare boost credential', e);
            throw new TRPCError({
                code: 'BAD_REQUEST',
                message: `Failed to prepare boost credential template: ${templateUri}`,
            });
        }
    }

    if (!credential) {
        throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Either credential or templateUri must be provided',
        });
    }

    return { credential, resolvedBoostUri };
};
