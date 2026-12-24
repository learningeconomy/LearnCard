import React from 'react';

import ProfilePicture, {
    UserProfilePicture,
} from 'learn-card-base/components/profilePicture/ProfilePicture';

import {
    getCredentialSubject,
    getIssuerDid,
    getIssuerName,
    getProfileIdFromLCNDidWeb,
    getAppSlugFromDidWeb,
    getIssuerImage,
    getCredentialSubjectName,
    getSubjectImage,
    getAchievementTypeDisplayText,
    getImageUrlFromCredential,
    getCredentialSubjectAchievement,
    getUrlFromImage,
    getCredentialName,
    isClrCredential as checkIsClrCredential,
    getClrLinkedCredentialCounts,
    getCredentialSubjectAchievementData,
} from 'learn-card-base/helpers/credentialHelpers';
import { isAppDidWeb } from '@learncard/helpers';

import useCurrentUser from './useGetCurrentUser';
import useGetCurrentLCNUser from './useGetCurrentLCNUser';
import {
    useGetDid,
    useGetProfile,
    useGetAppStoreListingBySlug,
} from 'learn-card-base/react-query/queries/queries';

import { UnsignedAchievementCredential, UnsignedVC } from '@learncard/types';
import {
    getIDCardDisplayInputsFromVC,
    ID_CARD_DISPLAY_TYPES,
} from 'learn-card-base/helpers/credentials/ids';
import { ellipsisMiddle } from 'learn-card-base/helpers/stringHelpers';
import { getDefaultDisplayType } from 'learn-card-base/helpers/display.helpers';
import { parseLcTags } from 'learn-card-base/helpers/displayTags.helpers';

import useCredentialEndorsements from './useCredentialEndorsements';

/**
 * useGetVCInfo Hook
 * ----------------------------------------
 * Centralizes all logic for reading, normalizing, and formatting VC data for display.
 * - Resolves issuer & subject names, images, and profiles
 * - Handles ID card overrides
 * - Extracts metadata (achievement, attachments, criteria, etc.)
 * - Normalizes UI display settings for cards and modals
 */
export const useGetVCInfo = (
    vc: UnsignedVC | UnsignedAchievementCredential,
    categoryType?: string,
    /**
     * Either a verified subject profile DID (a verified invitation can bind a key-addressed
     * subject to a network profile), or options.
     *
     * `walletQueries: false` holds every lookup that builds a wallet (the viewer's DID, issuer,
     * subject, and app profiles, endorsements). Pages that render before sign-in settles pass it
     * until then, so the card shows the credential's own fields without starting wallet init.
     */
    verifiedSubjectOrOptions?: string | { walletQueries?: boolean }
) => {
    const verifiedSubjectProfileDid =
        typeof verifiedSubjectOrOptions === 'string' ? verifiedSubjectOrOptions : undefined;
    const walletQueries =
        typeof verifiedSubjectOrOptions === 'object'
            ? (verifiedSubjectOrOptions.walletQueries ?? true)
            : true;
    type CredentialResultDisplay = {
        name: string;
        value: string;
        resultType?: string;
        description?: string;
    };

    // --- Current user context ---
    const currentUser = useCurrentUser();
    const { currentLCNUser } = useGetCurrentLCNUser();
    const { data: currentUserDidKey } = useGetDid('key', walletQueries);

    // --- Basic VC fields ---
    const credentialSubject = getCredentialSubject(vc);
    const issuerDid = getIssuerDid(vc);
    const issuerAppSlug = getAppSlugFromDidWeb(issuerDid);
    const issuerIsApp = isAppDidWeb(issuerDid);

    // --- Initial values ---
    let issuerName = getIssuerName(vc);
    let issuerProfileImageElement: React.ReactNode;
    let issueeDid = credentialSubject?.id ?? '';
    let issueeName = getCredentialSubjectName(vc);
    let subjectProfileImageElement: React.ReactNode;
    let issuerLink: string | undefined;

    // --- Profile lookups ---
    const issuerProfileId = getProfileIdFromLCNDidWeb(issuerDid);
    const { data: issuerProfile, isLoading: issuerProfileLoading } = useGetProfile(
        issuerProfileId!,
        walletQueries && Boolean(issuerProfileId)
    );

    const { data: issuerAppListing, isLoading: issuerAppLoading } = useGetAppStoreListingBySlug(
        issuerAppSlug,
        walletQueries && Boolean(issuerAppSlug)
    );

    // A verified invitation can bind a key-addressed subject to a network profile.
    // Keep the original subject for ownership checks and signed credential display.
    const issueeProfileId = getProfileIdFromLCNDidWeb(
        issueeDid.startsWith('did:key:') && verifiedSubjectProfileDid
            ? verifiedSubjectProfileDid
            : issueeDid
    );
    const { data: issueeProfile, isLoading: issueeProfileLoading } = useGetProfile(
        issueeProfileId!,
        walletQueries && Boolean(issueeProfileId)
    );

    // ========================================================================
    // ISSUER INFO
    // ========================================================================
    const isCurrentUserIssuer =
        issuerDid === currentUserDidKey || issuerDid === currentLCNUser?.did;
    if (issuerAppSlug) {
        const vcIssuerName = getIssuerName(vc);
        const vcIssuerImage = getIssuerImage(vc);
        const hasExplicitName = vcIssuerName && !vcIssuerName.startsWith('did:');

        issuerName = hasExplicitName
            ? vcIssuerName
            : issuerAppListing?.display_name ||
              (issuerAppLoading ? 'Loading app...' : issuerAppSlug);

        issuerLink = issuerAppListing?.listing_id
            ? `/app/${issuerAppListing.listing_id}`
            : undefined;

        issuerProfileImageElement = vcIssuerImage ? (
            <UserProfilePicture
                user={{ name: issuerName, image: vcIssuerImage }}
                customImageClass="w-full h-full object-cover"
                customContainerClass="flex items-center justify-center h-full text-white font-medium text-lg"
            />
        ) : issuerAppListing?.icon_url ? (
            <UserProfilePicture
                user={{ name: issuerName, image: issuerAppListing.icon_url }}
                customImageClass="w-full h-full object-cover"
                customContainerClass="flex items-center justify-center h-full text-white font-medium text-lg"
            />
        ) : undefined;
    } else if (issuerProfileId) {
        // Issuer has LCN profile
        issuerName =
            issuerProfile?.displayName || (issuerProfileLoading ? 'Loading...' : issuerDid);

        issuerProfileImageElement = issuerProfile ? (
            <UserProfilePicture
                user={issuerProfile}
                customImageClass="w-full h-full object-cover"
                customContainerClass="flex items-center justify-center h-full text-white font-medium text-lg"
            />
        ) : undefined;
    } else if (isCurrentUserIssuer) {
        // Issuer is current user
        issuerName = currentUser?.name;
    } else {
        // Fallback (non-LCN issuer)
        issuerName = getIssuerName(vc) || issuerDid;
        const issuerImage = getIssuerImage(vc);
        issuerProfileImageElement = issuerImage ? (
            <UserProfilePicture
                user={{ id: issuerDid, name: issuerName, image: issuerImage }}
                customImageClass="w-full h-full object-cover"
                customContainerClass="flex items-center justify-center h-full text-white font-medium text-lg"
            />
        ) : undefined;
    }

    // ========================================================================
    // SUBJECT INFO
    // ========================================================================
    const isCurrentUserSubject =
        issueeDid === currentUserDidKey || issueeDid === currentLCNUser?.did;
    if (issueeProfileId) {
        issueeName =
            issueeProfile?.displayName || (issueeProfileLoading ? 'Loading...' : issueeDid);

        // If subject is current LCN user, override with known display name
        if (issueeDid === currentLCNUser?.did) {
            issueeName = currentLCNUser?.displayName || currentUser?.name || issueeDid;
        }

        subjectProfileImageElement = issueeProfile ? (
            <UserProfilePicture
                user={issueeProfile}
                customImageClass="w-full h-full object-cover"
                customContainerClass="flex items-center justify-center h-full text-white font-medium text-4xl"
            />
        ) : undefined;
    } else if (isCurrentUserSubject) {
        // Subject is current user
        issueeName = currentUser?.name || issueeDid;
    } else if (credentialSubject?.identifier) {
        // Identifier fallback
        if (!Array.isArray(credentialSubject.identifier)) {
            if (
                credentialSubject.identifier.identityHash &&
                credentialSubject.identifier.identityType === 'name' &&
                !credentialSubject.identifier.hashed
            ) {
                issueeName = credentialSubject.identifier.identityHash;
            }
        } else {
            const nameIdentifier = credentialSubject.identifier.find(
                i => i.identityHash && i.identityType === 'name' && !i.hashed
            );
            if (nameIdentifier) issueeName = nameIdentifier.identityHash;
        }
    }

    // If subject is not current user, fallback again for image if not already resolved
    if (
        currentUser &&
        issueeDid !== currentUserDidKey &&
        issueeDid !== currentLCNUser?.did &&
        !issueeProfile
    ) {
        issueeName = getCredentialSubjectName(vc)!;
        const subjectImage = getSubjectImage(vc);

        subjectProfileImageElement = subjectImage ? (
            <UserProfilePicture
                user={{ profileId: issueeDid, name: issueeName, image: subjectImage }}
                customImageClass="w-full h-full object-cover"
                customContainerClass="flex items-center justify-center h-full text-white font-medium text-4xl"
            />
        ) : undefined;
    }
    const lcTagHints = parseLcTags(getCredentialSubjectAchievement(vc)?.tag);

    // ========================================================================
    // ID CARD OVERRIDES
    // ========================================================================
    const mappedInputs = getIDCardDisplayInputsFromVC(vc);
    let {
        idDisplayType,
        issueeName: idIssueeName = '',
        issueeThumbnail: idIssueeThumbnail = '',
        idIssuerName,
        issuerThumbnail: idIssuerThumbnail,
        credentialSubject: idCredentialSubject = {},
    } = mappedInputs;

    const issuerThumbStyles = {
        customImageClass: 'w-full h-full object-cover',
        customContainerClass:
            'flex items-center justify-center h-full text-white font-medium text-lg',
    };
    const issueeThumbStyles = {
        customImageClass: 'w-full h-full object-cover',
        customContainerClass:
            'flex items-center justify-center h-full text-white font-medium text-4xl',
    };

    let idIssuerThumbnailSrc = vc?.boostID?.issuerThumbnail ?? lcTagHints.idIssuerThumbnail;
    let showIdIssuerThumbnail =
        vc?.boostID?.showIssuerThumbnail ?? Boolean(lcTagHints.idIssuerThumbnail);
    let idSubjectDID: string = '';

    if (mappedInputs) {
        if (idIssuerName) issuerName = idIssuerName;
        if (idIssuerThumbnail) {
            issuerProfileImageElement = (
                <ProfilePicture
                    overrideSrc
                    overrideSrcURL={idIssuerThumbnail}
                    {...issuerThumbStyles}
                />
            );
            idIssuerThumbnailSrc = idIssuerThumbnail;
            if (idIssuerThumbnail) showIdIssuerThumbnail = true;
        }
        if (idIssueeThumbnail) {
            subjectProfileImageElement = (
                <ProfilePicture
                    overrideSrc
                    overrideSrcURL={idIssueeThumbnail}
                    {...issueeThumbStyles}
                />
            );
        }
        if (idIssueeName) issueeName = idIssueeName;
        if (idCredentialSubject && idDisplayType === ID_CARD_DISPLAY_TYPES.PermanentResidentCard) {
            idSubjectDID = ellipsisMiddle(idCredentialSubject?.id, 8, 6);
        }
    }

    // ========================================================================
    // VC METADATA
    // ========================================================================
    const title = getCredentialName(vc);
    const badgeThumbnail = getImageUrlFromCredential(vc, categoryType);

    // Extra structured data
    const address = vc?.address?.streetAddress ?? '';
    const attachments = vc?.attachments ?? [];
    const skills = vc?.skills ?? [];
    const evidence = vc?.evidence ?? [];
    const source = credentialSubject?.source ?? {};
    const { description, criteria, alignment } = getCredentialSubjectAchievementData(vc);

    // CLR child AchievementCredentials can define resultDescription entries on
    // credentialSubject.achievement and result entries on credentialSubject.result.
    // Normalize both structures into arrays so rendering logic can stay consistent.
    const achievementResultDescriptions = credentialSubject?.achievement?.resultDescription;
    const resultDescriptions: any[] = [];

    if (Array.isArray(achievementResultDescriptions)) {
        resultDescriptions.push(...achievementResultDescriptions);
    } else if (achievementResultDescriptions) {
        resultDescriptions.push(achievementResultDescriptions);
    }

    const resultDescriptionMap = new Map(
        resultDescriptions
            .filter(resultDescription => resultDescription?.id)
            .map(resultDescription => [resultDescription.id, resultDescription])
    );

    const rawResults: any[] = [];

    if (Array.isArray(credentialSubject?.result)) {
        rawResults.push(...credentialSubject.result);
    } else if (credentialSubject?.result) {
        rawResults.push(credentialSubject.result);
    }

    const results: CredentialResultDisplay[] = rawResults
        .map((result, index) => {
            // CLR resultDescription may be either an id reference string or
            // an inline object. Resolve by id first, then fall back to inline.
            let resultDescriptionId: string | undefined;
            if (typeof result?.resultDescription === 'string') {
                resultDescriptionId = result.resultDescription;
            } else if (typeof result?.resultDescription === 'object') {
                resultDescriptionId = result.resultDescription?.id;
            }

            let linkedResultDescription;
            if (resultDescriptionId) {
                linkedResultDescription = resultDescriptionMap.get(resultDescriptionId);
            }

            let inlineResultDescription;
            if (typeof result?.resultDescription === 'object') {
                inlineResultDescription = result.resultDescription;
            }

            let name = linkedResultDescription?.name;
            if (!name) {
                name = inlineResultDescription?.name;
            }
            if (!name) {
                name = `Result ${index + 1}`;
            }

            let resultType = linkedResultDescription?.resultType;
            if (!resultType) {
                resultType = inlineResultDescription?.resultType;
            }

            let description = linkedResultDescription?.description;
            if (!description) {
                description = inlineResultDescription?.description;
            }

            let value = '';
            if (result?.value !== undefined && result?.value !== null) {
                value = String(result.value);
            } else if (result?.resultValue !== undefined && result?.resultValue !== null) {
                value = String(result.resultValue);
            }

            return { name, value, resultType, description };
        })
        .filter(result => Boolean(result.name) || Boolean(result.value));

    // CLR child credentials may include creditsEarned alongside result values.
    const creditsEarned = credentialSubject?.creditsEarned;

    // Achievement type resolution
    let achievementType = '';
    if (vc?.boostCredential?.credentialSubject?.achievement?.achievementType) {
        achievementType = vc.boostCredential.credentialSubject.achievement.achievementType;
    } else if (vc?.credentialSubject?.achievement?.achievementType) {
        achievementType = vc.credentialSubject.achievement.achievementType;
    }
    const formattedAchievementType = getAchievementTypeDisplayText(
        achievementType,
        categoryType as any
    );

    // ========================================================================
    // DISPLAY METADATA
    // ========================================================================
    // Standard OBv3 credentials carry LearnCard display hints in achievement tags.

    const displayType =
        vc?.display?.displayType ??
        getDefaultDisplayType(categoryType ?? '', achievementType, lcTagHints.displayType);
    const previewType = vc?.display?.previewType;

    const subtype = lcTagHints.subtype;

    // ID card-specific display settings
    const idBackgroundImage = vc?.boostID?.backgroundImage ?? lcTagHints.idBackgroundImage;
    const idDimBackgroundImage = vc?.boostID?.dimBackgroundImage ?? lcTagHints.idDimBackgroundImage;
    const idFontColor = vc?.boostID?.fontColor;
    const idAccentColor = vc?.boostID?.accentColor;
    const achievementImage = getUrlFromImage(getCredentialSubjectAchievement(vc)?.image);
    const idDisplayBackgroundImage = idBackgroundImage ?? achievementImage;
    const idDisplayDimBackgroundImage = Boolean(
        idBackgroundImage ? idDimBackgroundImage : achievementImage
    );

    // Generic display settings
    const backgroundImage = vc?.display?.backgroundImage ?? lcTagHints.backgroundImage;
    const backgroundColor = vc?.display?.backgroundColor ?? lcTagHints.backgroundColor;
    const accentColor = vc?.display?.accentColor ?? lcTagHints.accentColor;

    // ========================================================================
    // CLR
    // ========================================================================
    const isClrCredential = checkIsClrCredential(vc);
    const linkedCredentialCount = isClrCredential ? getClrLinkedCredentialCounts(vc) : 0;

    // Endorsements are keyed to the displayed credential so a reused modal cannot retain
    // results from the previously opened credential.
    const endorsements = useCredentialEndorsements(vc, walletQueries);
    const endorsementComment = vc?.credentialSubject?.endorsementComment ?? '';

    // ========================================================================
    // Final normalized VC data
    // ========================================================================

    return {
        // issuer
        issuerName,
        issuerProfileImageElement,
        issuerProfile,
        issuerDid,
        issuerLink,
        issuerIsApp,
        issuerAppListing,
        isCurrentUserIssuer,

        // subject
        issueeName,
        subjectProfileImageElement,
        issueeProfile,
        issueeDid,
        isCurrentUserSubject,

        // ID overrides
        idDisplayType,
        idIssuerName,
        idIssuerThumbnailSrc,
        showIdIssuerThumbnail,
        idSubjectDID,
        mappedInputs,

        // VC metadata
        title,
        description,
        criteria,
        alignment,
        evidence,
        attachments,
        skills,
        results,
        creditsEarned,
        achievementType,
        subtype,
        accentColor,
        formattedAchievementType: subtype || formattedAchievementType,
        badgeThumbnail,
        isClrCredential,
        linkedCredentialCount,
        address,
        source,

        // Endorsements
        endorsements,
        endorsementComment,

        // Display settings
        displayType,
        previewType,
        idBackgroundImage,
        idDimBackgroundImage,
        idFontColor,
        idAccentColor,
        idDisplayBackgroundImage,
        idDisplayDimBackgroundImage,
        backgroundImage,
        backgroundColor,

        // Loading state
        loading: issueeProfileLoading || issuerProfileLoading,
    };
};
