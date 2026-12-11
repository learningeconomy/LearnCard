import React, { useEffect } from 'react';

import { useModal, ModalTypes, useGetProfile, useIsLoggedIn } from 'learn-card-base';
import { calculateAge } from 'learn-card-base/helpers/dateHelpers';
import { walletStore } from 'learn-card-base/stores/walletStore';

import EUParentalConsentModalContent from 'apps/learn-card-app/src/components/onboarding/onboardingNetworkForm/components/EUParentalConsentModalContent';
import { requiresEUParentalConsent } from 'apps/learn-card-app/src/components/onboarding/onboardingNetworkForm/helpers/gdpr';

export const useEUParentalConsentModal = (onDismiss?: () => void) => {
    const { data: cachedProfile, isLoading: cachedLoading, isError: cachedError } = useGetProfile();
    const profileId = cachedProfile?.profileId;
    // The fresh read by profile ID calls initWallet(). The own profile can come from the persisted
    // cache while the account is still restoring, so wait for the restored wallet before reading.
    const walletReady = Boolean(walletStore.use.wallet());
    const freshEnabled = Boolean(profileId) && walletReady;
    const {
        data: freshProfile,
        isLoading: freshLoading,
        isError: freshError,
        refetch: refetchFresh,
    } = useGetProfile(profileId, freshEnabled);

    const profile = freshProfile ?? cachedProfile;
    // Treat an errored profile fetch as "still resolving" so a transient failure
    // can't be read as a settled state and surface the consent modal prematurely.
    // Until the wallet is back, the cached profile alone doesn't settle it either.
    const isLoading =
        cachedLoading || freshLoading || cachedError || freshError || (!!profileId && !walletReady);

    const isLoggedIn = useIsLoggedIn();

    const { newModal, closeModal } = useModal({
        desktop: ModalTypes.FullScreen,
        mobile: ModalTypes.FullScreen,
    });

    useEffect(() => {
        if (freshEnabled) refetchFresh();
    }, [profileId, freshEnabled]);

    const presentEUParentalConsentModal = () => {
        newModal(
            <EUParentalConsentModalContent
                name={profile?.displayName}
                dob={profile?.dob}
                country={profile?.country}
                onClose={() => {
                    closeModal();
                    onDismiss?.();
                }}
            />,
            {
                sectionClassName:
                    'bg-transparent! border-none! shadow-none! rounded-none! mx-auto!',
            },
            {
                desktop: ModalTypes.FullScreen,
                mobile: ModalTypes.FullScreen,
            }
        );
    };

    const handlePresentEUParentalConsentModal = async () => {
        if (!isLoading && isLoggedIn && profile) {
            const age = profile?.dob ? calculateAge(profile.dob) : Number.NaN;
            const needsConsent = Boolean(
                profile?.country &&
                !Number.isNaN(age) &&
                requiresEUParentalConsent(profile.country, age)
            );
            const isExplicitlyUnapproved = profile?.approved === false;

            if (isExplicitlyUnapproved && needsConsent) {
                presentEUParentalConsentModal();
                return { prompted: true } as const;
            }
        }

        return { prompted: false } as const;
    };

    return {
        handlePresentEUParentalConsentModal,
        dismissEUParentalConsentModal: closeModal,
    };
};

export default useEUParentalConsentModal;
