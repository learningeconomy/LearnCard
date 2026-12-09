import React from 'react';
import { useParams, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getLogger } from 'learn-card-base';
const log = getLogger('connect-page');

import MainHeader from '../../components/main-header/MainHeader';

import * as m from '../../paraglide/messages.js';
import { useWallet, usePathQuery, useIsLoggedIn, switchedProfileStore } from 'learn-card-base';
import currentUserStore from 'learn-card-base/stores/currentUserStore';
import { getAnonymousNetworkClient } from 'learn-card-base/helpers/anonymousNetworkClient';
import { useAuthSettled } from '../../providers/useAuthSettled';

import type { NetworkContact } from '../addressBook/addressBookHelpers';
import AddContactView, { AddContactViewMode } from '../addressBook/addContactView/AddContactView';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import { AppSpinner } from 'learn-card-base/ui/feedback/AppSpinner';

/** The network profile id in a `/connect?did=did:web:…:users:<id>` link, if there is one. */
const profileIdFromDid = (did: string | null): string | undefined => {
    if (!did?.includes('did:web')) return undefined;
    return did.match(/(users:)(.*)/)?.[2] || undefined;
};

const PROFILE_QUERY = 'connectPageProfile';
const ANONYMOUS = 'anonymous';

/**
 * Who is reading the profile. The API filters a signed-in read by the viewer's relationships and
 * blocks, so every signed-in identity (including a switched-to managed profile) gets its own key.
 */
const useViewerKey = (): string => {
    const isLoggedIn = useIsLoggedIn();
    const authSettled = useAuthSettled();
    const uid = currentUserStore.use.currentUser()?.uid ?? '';
    const switchedDid = switchedProfileStore.use.switchedDid() ?? '';
    return authSettled && isLoggedIn ? `signed-in:${uid}:${switchedDid}` : ANONYMOUS;
};

/**
 * Renders before sign-in settles (routing/authGate). Until then, and for signed-out visitors, the
 * profile is read through the no-auth client: nothing here builds a wallet or writes to the network
 * before we know who is signed in. Once a signed-in user is known, the profile is re-read through
 * their wallet (connections can see more), and AddContactView shows the actions for them.
 */
const ConnectPage: React.FC = () => {
    const authSettled = useAuthSettled();
    const viewer = useViewerKey();
    const { initWallet } = useWallet();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const query = usePathQuery();
    const { profileId: profileIdParam } = useParams() as { profileId?: string };

    const profileId = profileIdParam || profileIdFromDid(query.get('did'));

    // Another signed-in identity's copy may hold contacts this viewer can't see: drop it.
    React.useEffect(() => {
        queryClient.removeQueries({
            queryKey: [PROFILE_QUERY],
            predicate: ({ queryKey }) => queryKey[2] !== ANONYMOUS && queryKey[2] !== viewer,
        });
    }, [queryClient, viewer]);

    const signedIn = viewer !== ANONYMOUS;
    const {
        data: cachedProfile,
        isPending,
        isPlaceholderData,
        isFetchedAfterMount,
    } = useQuery<NetworkContact | null>({
        queryKey: [PROFILE_QUERY, profileId, viewer],
        queryFn: async () => {
            try {
                const result =
                    viewer === ANONYMOUS
                        ? await getAnonymousNetworkClient().profile.getOtherProfile.query({
                              profileId: profileId!,
                          })
                        : await (await initWallet()).invoke.getProfile(profileId);
                // Private or missing profiles can come back as an empty object-like payload.
                // Treat anything without a profileId as "not found".
                return result?.profileId ? result : null;
            } catch (error) {
                log.info('connect::getProfile::err', error);
                return null;
            }
        },
        enabled: Boolean(profileId),
        // A signed-in read reflects this viewer's relationships and blocks, which can change between
        // visits: always re-check it rather than trusting a copy from an earlier one.
        staleTime: signedIn ? 0 : undefined,
        refetchOnMount: signedIn ? 'always' : undefined,
        // Keep the public profile of this same person on screen while the signed-in copy loads.
        // Never carry a profile across targets (its Request connection would go to the old
        // person) or across signed-in viewers (it was filtered for someone else).
        placeholderData: (previous, previousQuery) =>
            previousQuery?.queryKey[1] === profileId && previousQuery?.queryKey[2] === ANONYMOUS
                ? previous
                : undefined,
    });

    // A signed-in copy from an earlier visit may be for someone who has since blocked or dropped
    // this viewer, so it isn't shown (or acted on) until this visit's read is back, offline too.
    const awaitingCheck = signedIn && !isPlaceholderData && !isFetchedAfterMount;
    const profile = awaitingCheck ? undefined : cachedProfile;
    // A profile only connections can see isn't found anonymously: keep loading until the signed-in
    // read (if any) is back rather than flashing "not found".
    const loading =
        Boolean(profileId) &&
        (isPending || awaitingCheck || (!profile && (!authSettled || isPlaceholderData)));
    // Actions act on the displayed profile, so they wait for this viewer's own read.
    const actionsPending = !authSettled || isPlaceholderData;

    return (
        <AppPage className="bg-white">
            <MainHeader customClassName="bg-white" />
            <AppContent fullscreen>
                {loading && (
                    <section className="relative loading-spinner-container flex flex-col items-center justify-center h-[80%] w-full ">
                        <AppSpinner color="black" />
                        <p className="mt-2 font-bold text-lg">{m['common.loading']()}</p>
                    </section>
                )}
                {!loading && !profile && (
                    <section className="flex flex-col h-full pt-[10px] px-[20px] text-center justify-center items-center">
                        <h1 className="text-center text-xl font-bold text-grayscale-800">Eeek!</h1>
                        <strong className="text-center font-medium text-grayscale-600">
                            Unable to find user
                        </strong>
                    </section>
                )}
                {!loading && profile && (
                    <AddContactView
                        // A request sent to one contact must not show as pending on the next.
                        key={`${viewer}:${profileId}`}
                        user={profile}
                        handleCancel={() => navigate('/')}
                        customContainerClass="mb-20"
                        mode={AddContactViewMode.requestConnection}
                        actionsPending={actionsPending}
                    />
                )}
            </AppContent>
        </AppPage>
    );
};

export default ConnectPage;
