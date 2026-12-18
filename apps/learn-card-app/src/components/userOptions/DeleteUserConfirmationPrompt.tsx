import React, { useState, useEffect, useId } from 'react';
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
import { getAccountDeletionJournal, getAccountDeletionSession } from './accountDeletionJournal';
import { deleteAccount } from './deleteAccount';
import { useWallet } from 'learn-card-base';
import { useCurrentUser, useModal } from 'learn-card-base';
import { useBrandingConfig } from 'learn-card-base/config/TenantConfigProvider';

import { getAuthToken } from 'learn-card-base/helpers/authHelpers';

import WarningIcon from '../svgs/WarningIcon';
import confirmationStore from 'learn-card-base/stores/confirmationStore';
import deletingAccountStore from 'learn-card-base/stores/deletingAccountStore';
import DeleteAccountModal from './DeleteAccountModal';

import * as m from '../../paraglide/messages.js';
import { TransP } from '../../i18n/TransP';

const DeleteUserConfirmationPrompt: React.FC<{
    handleCloseModal: () => void;
    handleLogout: (e: React.MouseEvent<HTMLButtonElement, MouseEvent>) => void;
    showFixedFooter?: boolean;
    showCloseButton?: boolean;
}> = ({ handleCloseModal, handleLogout, showCloseButton = true }) => {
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
    const [{ phrase, confirmationKind }] = useState(() => {
        const authEmail = getContactEmail(currentFirebaseUser?.email);
        if (authEmail) return { phrase: authEmail, confirmationKind: 'email' } as const;
        const phone = currentFirebaseUser?.phone;
        if (phone) return { phrase: phone, confirmationKind: 'phone' } as const;
        const profileEmail = getContactEmail(currentUser?.email);
        if (profileEmail) return { phrase: profileEmail, confirmationKind: 'email' } as const;
        return { phrase: m['profile.delete.fallbackPhrase'](), confirmationKind: 'word' } as const;
    });

    const [confirmationPhrase, setConfirmationPhrase] = useState<string>();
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
            .catch(cause => log.error('account.deletion.read_pending', cause));
        return () => {
            active = false;
        };
    }, [authToken, currentUser?.uid]);

    const fieldId = useId();
    const descriptionId = `${fieldId}-description`;
    const errorId = `${fieldId}-error`;
    const hasAlert = Boolean(error || cleanupPending);
    const canDelete = phrase === confirmationPhrase && !isLoading;

    const handleDeleteAccount = async (e: React.MouseEvent<HTMLButtonElement, MouseEvent>) => {
        e.preventDefault();
        deletingAccountStore.set.deletingAccount(true);
        setError(null);
        setIsLoading(true);
        if (canDelete) {
            if (authToken === 'dummy') {
                await removeAllVCsFromWallet();
                const wallet = await initWallet();
                if (await wallet.invoke.getProfile()) await wallet.invoke.deleteProfile();
                newModal(<DeleteAccountModal />, { sectionClassName: 'max-w-[350px]!' });
                handleLogout(e);
                confirmationStore.set.showConfirmation(true);
                setIsLoading(false);
            } else {
                let deletionSession!: Awaited<ReturnType<typeof getAccountDeletionSession>>;
                const userDeleted = await deleteAccount({
                    authProvider: liveSessionProvider ?? authProvider,
                    getJournal: async () => {
                        deletionSession = await getAccountDeletionSession();
                        return deletionSession.journal;
                    },
                    getCurrentUserCreatedAt: () => adapter.getCurrentUser()?.createdAt,
                    getCurrentUid: () => adapter.getCurrentUser()?.id,
                    deleteServerAccount,
                    resumeAccountDeletion,
                    deleteFirebaseUser,
                    deleteMyClassLinkData,
                    removeAllCredentials: async () => {
                        await deletionSession.assertCurrent();
                        const wallet = await initWallet(deletionSession.seed);
                        await deletionSession.assertCurrent();
                        return removeAllVCsFromWallet(wallet);
                    },
                    deleteNetworkProfile: () => deletionSession.deleteNetworkProfile(),
                    log,
                });

                if (userDeleted.success) {
                    // The completed journal belongs to the original signer only. Do not
                    // forget or log out a replacement account if the session changed.
                    try {
                        await deletionSession.assertCurrent();
                    } catch (cause) {
                        log.error('account.deletion.session_changed', cause);
                        setCleanupPending(false);
                        setError('failed');
                        setIsLoading(false);
                        deletingAccountStore.set.deletingAccount(false);
                        return;
                    }
                    setCleanupPending(false);
                    // The key share belongs to the deleted account: a later sign-in on this
                    // device must not rebuild it.
                    await forgetDevice().catch(cause =>
                        log.error('account.deletion.forget_device', cause)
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
        <div className="mx-auto w-full max-w-lg space-y-6 p-5 text-start font-poppins sm:p-8">
            <div>
                <span
                    aria-hidden="true"
                    className="mb-3 inline-flex size-14 items-center justify-center rounded-full bg-red-50 text-red-700"
                >
                    <WarningIcon className="size-8" />
                </span>
                <h2 className="text-[26px] leading-tight font-bold text-grayscale-900">
                    {m['profile.delete.title']()}
                </h2>
                <p className="mt-2 text-base leading-relaxed text-grayscale-900">
                    <TransP
                        m={m['profile.delete.warning']}
                        values={{ brand: brandingConfig?.name }}
                    />
                </p>
            </div>
            <div>
                <label
                    htmlFor={fieldId}
                    className="block text-base font-semibold text-grayscale-900"
                >
                    {confirmationKind === 'email'
                        ? m['profile.delete.confirmEmail']()
                        : confirmationKind === 'phone'
                          ? m['profile.delete.confirmPhone']()
                          : m['profile.delete.confirmWord']()}
                </label>
                <p
                    id={descriptionId}
                    className="mt-1 mb-3 text-sm leading-relaxed text-grayscale-700 wrap-anywhere"
                >
                    <TransP
                        m={m['profile.delete.typeToConfirm']}
                        values={{ phrase }}
                        components={[<bdi key="phrase" />]}
                    />
                </p>
                <input
                    id={fieldId}
                    autoCapitalize="on"
                    className="w-full min-w-0 min-h-12 rounded-xl border border-grayscale-200 bg-white px-4 py-3 text-base text-grayscale-900 ring-1 ring-grayscale-200 ring-inset placeholder:text-grayscale-500 placeholder-shown:bg-grayscale-100 focus-visible:outline-2 focus-visible:outline-emerald-701"
                    placeholder={
                        confirmationKind === 'email'
                            ? m['profile.emailAddress']()
                            : confirmationKind === 'phone'
                              ? m['profile.phoneNumber']()
                              : m['profile.delete.confirmationWord']()
                    }
                    onChange={event => setConfirmationPhrase(event.target.value)}
                    value={confirmationPhrase ?? ''}
                    type="text"
                    autoComplete="off"
                    aria-describedby={hasAlert ? `${descriptionId} ${errorId}` : descriptionId}
                />
                {hasAlert && (
                    <div
                        id={errorId}
                        role="alert"
                        className="mt-3 rounded-xl bg-red-50 p-3 text-sm leading-relaxed text-red-700"
                    >
                        {error === 'recent-login' ? (
                            <>
                                <p>{m['profile.delete.recentLoginRequired']()}</p>
                                <button
                                    type="button"
                                    onClick={handleReAuthenticateRedirect}
                                    className="min-h-11 rounded-sm text-start font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-red-700"
                                >
                                    {m['profile.delete.reauthenticateHere']()}
                                </button>
                            </>
                        ) : cleanupPending ? (
                            m['profile.delete.cleanupPending']()
                        ) : (
                            m['error.generic']()
                        )}
                    </div>
                )}
            </div>
            <div className="grid auto-cols-fr grid-flow-col gap-2.5">
                {showCloseButton && (
                    <button
                        type="button"
                        onClick={handleCloseModal}
                        className="min-h-12 min-w-0 rounded-full border border-grayscale-300 px-3 py-3 text-sm font-bold text-grayscale-900 ring-1 ring-grayscale-200 ring-inset wrap-anywhere transition-colors sm:text-base hover:bg-grayscale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-grayscale-900"
                    >
                        {m['common.cancel']()}
                    </button>
                )}
                <button
                    type="button"
                    disabled={!canDelete}
                    onClick={handleDeleteAccount}
                    aria-busy={isLoading}
                    className="inline-flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-full bg-red-700 px-3 py-3 text-sm font-bold text-white wrap-anywhere transition-colors sm:text-base enabled:hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:cursor-not-allowed disabled:bg-grayscale-300 disabled:text-grayscale-800"
                >
                    {isLoading && (
                        <span
                            aria-hidden="true"
                            className="size-4 shrink-0 rounded-full border-2 border-grayscale-300 border-t-grayscale-700 motion-safe:animate-spin"
                        />
                    )}
                    {isLoading
                        ? m['profile.delete.deleting']()
                        : cleanupPending
                          ? m['common.tryAgain']()
                          : m['profile.delete.action']()}
                </button>
                <span role="status" className="sr-only">
                    {isLoading ? m['profile.delete.deleting']() : null}
                </span>
            </div>
        </div>
    );
};

export default DeleteUserConfirmationPrompt;
