import React, { useState, useEffect } from 'react';
import { useSignInAdapter } from 'learn-card-base';
import {
    getLogger,
    useDeleteMyClassLinkData,
    useAuthSessionProvider,
    useDeleteServerAccount,
    useResumeAccountDeletion,
    getContactEmail,
} from 'learn-card-base';
const log = getLogger('delete-user-confirmation-prompt');

import useFirebase from '../../hooks/useFirebase';
import { useAppAuth } from '../../providers/AuthCoordinatorProvider';
import { getAccountDeletionJournal } from './accountDeletionJournal';
import { deleteAccount } from './deleteAccount';
import { useWallet } from 'learn-card-base';
import { useCurrentUser, useModal } from 'learn-card-base';
import { useBrandingConfig } from 'learn-card-base/config/TenantConfigProvider';

import { getAuthToken } from 'learn-card-base/helpers/authHelpers';

import { IonCol, IonRow } from '@ionic/react';
import WarningIcon from '../svgs/WarningIcon';
import confirmationStore from 'learn-card-base/stores/confirmationStore';
import deletingAccountStore from 'learn-card-base/stores/deletingAccountStore';
import DeleteAccountModal from './DeleteAccountModal';

import { AddressBookContact } from '../../pages/addressBook/addressBookHelpers';
import * as m from '../../paraglide/messages.js';
import { TransP } from '../../i18n/TransP';

const DeleteUserConfirmationPrompt: React.FC<{
    handleCloseModal: () => void;
    handleLogout: (e: React.MouseEvent<HTMLButtonElement, MouseEvent>) => void;
    showFixedFooter?: boolean;
    showCloseButton?: boolean;
}> = ({ handleCloseModal, handleLogout, showCloseButton = true, showFixedFooter = false }) => {
    const adapter = useSignInAdapter();
    const { removeAllVCsFromWallet, initWallet } = useWallet();
    const { deleteFirebaseUser } = useFirebase();
    const { mutateAsync: deleteMyClassLinkData } = useDeleteMyClassLinkData();
    const { mutateAsync: resumeAccountDeletion } = useResumeAccountDeletion();
    const { mutateAsync: deleteServerAccount } = useDeleteServerAccount();
    const { authProvider, forgetDevice } = useAppAuth();
    const liveSessionProvider = useAuthSessionProvider();
    const currentUser = useCurrentUser();
    const { newModal } = useModal();
    const authToken = getAuthToken();
    const currentFirebaseUser = adapter.getCurrentUser();
    const brandingConfig = useBrandingConfig();

    // Synthetic ClassLink placeholder emails are never shown; accounts with no real
    // email or phone confirm by typing a fixed word instead of an empty string.
    const [phrase, setPhrase] = useState<string>(
        () =>
            getContactEmail(currentFirebaseUser?.email) ||
            currentFirebaseUser?.phone ||
            getContactEmail(currentUser?.email) ||
            m['profile.delete.fallbackPhrase']()
    );

    const [confirmationPhrase, setConfirmationPhrase] = useState<string>();
    const [lcNetworkProfile, setLcNetworkProfile] = useState<AddressBookContact | null | undefined>(
        null
    );
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [cleanupPending, setCleanupPending] = useState(false);
    const [error, setError] = useState<'recent-login' | 'failed' | null>(null);

    useEffect(() => {
        if (authToken === 'dummy') return;
        let active = true;
        void getAccountDeletionJournal()
            .then(journal => journal.read())
            .then(pending => {
                if (active && pending) setCleanupPending(true);
            })
            .catch(error => log.error('account.deletion.read_pending', error));
        return () => {
            active = false;
        };
    }, [authToken, currentUser?.uid]);

    useEffect(() => {
        const getLCNeworkProfile = async () => {
            try {
                const wallet = await initWallet();
                const profile = await wallet?.invoke?.getProfile();
                if (profile) {
                    setLcNetworkProfile(profile);
                }
            } catch (err) {
                log.info('getLCNeworkProfile::err', err);
            }
        };

        getLCNeworkProfile();
    }, []);

    const canDelete = phrase === confirmationPhrase && !isLoading;

    const handleLCNetworkProfileDelete = async () => {
        const wallet = await initWallet();

        if (lcNetworkProfile && lcNetworkProfile?.profileId) {
            const deletedProfile = await wallet.invoke.deleteProfile();
            log.info('deletedProfile::res', deletedProfile);
        }
    };

    const handleDeleteAccount = async (e: React.MouseEvent<HTMLButtonElement, MouseEvent>) => {
        e.preventDefault();
        deletingAccountStore.set.deletingAccount(true);
        setError(null);
        setIsLoading(true);
        if (canDelete) {
            if (authToken === 'dummy') {
                await removeAllVCsFromWallet();
                await handleLCNetworkProfileDelete();
                newModal(<DeleteAccountModal />, { sectionClassName: 'max-w-[350px]!' });
                handleLogout(e);
                confirmationStore.set.showConfirmation(true);
                setIsLoading(false);
            } else {
                const userDeleted = await deleteAccount({
                    authProvider: liveSessionProvider ?? authProvider,
                    getJournal: getAccountDeletionJournal,
                    getCurrentUserCreatedAt: () => adapter.getCurrentUser()?.createdAt,
                    getCurrentUid: () => adapter.getCurrentUser()?.id,
                    deleteServerAccount,
                    resumeAccountDeletion,
                    deleteFirebaseUser,
                    deleteMyClassLinkData,
                    log,
                });

                if (userDeleted.success) {
                    setCleanupPending(false);
                    // The server already deleted the account. A local cleanup failure must
                    // not leave a stale device signer active or strand the modal.
                    try {
                        await removeAllVCsFromWallet();
                    } catch (error) {
                        log.error('account.deletion.wallet_cleanup', error);
                    }
                    try {
                        await handleLCNetworkProfileDelete();
                    } catch (error) {
                        log.error('account.deletion.profile_cleanup', error);
                    }
                    // The key share belongs to the deleted account: a later sign-in on this
                    // device must not rebuild it.
                    await forgetDevice().catch(error =>
                        log.error('account.deletion.forget_device', error)
                    );
                    newModal(<DeleteAccountModal />, { sectionClassName: 'max-w-[350px]!' });
                    handleLogout(e);
                    confirmationStore.set.showConfirmation(true);
                    setIsLoading(false);
                } else {
                    setCleanupPending(Boolean(userDeleted.cleanupPending));
                    setError(
                        userDeleted.message === 'auth/requires-recent-login'
                            ? 'recent-login'
                            : 'failed'
                    );
                    setIsLoading(false);
                    deletingAccountStore.set.deletingAccount(false);
                }
            }
        }
    };

    const handleReAuthenticateRedirect = (e: React.MouseEvent<HTMLButtonElement, MouseEvent>) => {
        e.preventDefault();
        handleCloseModal();
        handleLogout(e);
    };

    return (
        <div>
            <IonRow className="flex flex-col items-center justify-center bg-white text-black w-full pt-6">
                <IonRow className="flex flex-col items-center justify-center bg-white text-black delete-user-icon-wrap">
                    <span aria-hidden="true">
                        <WarningIcon className="h-[48px] w-[48px]" />
                    </span>
                </IonRow>
                <IonRow className="flex flex-col items-center justify-center bg-white text-black">
                    <h1 className="ion-text-center mt-2 font-bold text-2xl tracking-wider bg-white">
                        {m['profile.delete.title']()}
                    </h1>
                </IonRow>
            </IonRow>
            <IonRow className="flex flex-col items-center justify-center bg-white text-black">
                <p className="ion-text-center mt-2 font-normal text-sm tracking-wider bg-white px-2 delete-user-prompt-text max-w-[400px]">
                    <TransP
                        m={m['profile.delete.warning']}
                        values={{ brand: brandingConfig?.name }}
                        components={[<b key="w" />]}
                    />
                </p>
                <h2
                    id="delete-account-confirmation-label"
                    className="ion-text-center text-lg font-semibold text-2x mt-4"
                >
                    {m['profile.delete.confirmByTyping']()}
                </h2>
                <p
                    id="delete-account-confirmation-description"
                    className="ion-text-center text-base font-bold"
                >
                    <span className="text-red-700">{phrase} </span>
                    <br />
                    {m['profile.delete.below']()}
                </p>
            </IonRow>
            <IonRow className="flex flex-col items-center justify-center w-full ion-padding mt-3">
                <input
                    id="delete-account-confirmation"
                    autoCapitalize="on"
                    className={`w-full bg-grayscale-100 text-grayscale-900 placeholder:text-grayscale-400 rounded-[15px] px-4 py-3 font-medium tracking-widest text-base max-w-[400px] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:border-transparent ${
                        error ? 'login-input-email-error' : ''
                    }`}
                    placeholder={phrase}
                    onChange={event => setConfirmationPhrase(event.target.value)}
                    value={confirmationPhrase ?? ''}
                    type="text"
                    autoComplete="off"
                    aria-invalid={Boolean(error)}
                    aria-labelledby="delete-account-confirmation-label"
                    aria-describedby={
                        error
                            ? 'delete-account-confirmation-description delete-account-error'
                            : 'delete-account-confirmation-description'
                    }
                />
                {(error || cleanupPending) && (
                    <p
                        id="delete-account-error"
                        role="alert"
                        className="text-center login-input-error-msg"
                    >
                        {error === 'recent-login' ? (
                            <>
                                {m['profile.delete.recentLoginRequired']()}{' '}
                                <button
                                    type="button"
                                    onClick={handleReAuthenticateRedirect}
                                    className="text-mv_blue-700 font-bold mt-2"
                                >
                                    {m['profile.delete.reauthenticateHere']()}
                                </button>
                            </>
                        ) : cleanupPending ? (
                            m['profile.delete.cleanupPending']()
                        ) : (
                            m['error.generic']()
                        )}
                    </p>
                )}
            </IonRow>
            <IonRow className="w-full bg-white">
                <IonCol
                    size="12"
                    className="w-full flex items-center justify-center flex-col pt-2 pb-4"
                >
                    <button
                        type="button"
                        disabled={!canDelete}
                        onClick={handleDeleteAccount}
                        aria-busy={isLoading}
                        className={`text-white w-[90%] font-bold text-lg mb-4 rounded-full max-w-[400px] p-3 ${
                            canDelete ? 'bg-red-700' : 'bg-grayscale-400'
                        }`}
                    >
                        {isLoading
                            ? m['profile.delete.loading']()
                            : cleanupPending
                              ? m['common.tryAgain']()
                              : m['profile.delete.deleteForever']()}
                    </button>
                </IonCol>
            </IonRow>
        </div>
    );
};

export default DeleteUserConfirmationPrompt;
