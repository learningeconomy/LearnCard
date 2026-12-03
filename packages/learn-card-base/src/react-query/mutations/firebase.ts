import { getClient } from '@learncard/lca-api-client';
import { useMutation } from '@tanstack/react-query';
import type { ContactMethodType } from '@learncard/types';
import { useWallet, useToast, ToastTypeEnum } from 'learn-card-base';
import { useIonAlert } from '@ionic/react';
import {
    getCurrentUserPrivateKey,
    requireCurrentUserPrivateKey,
} from 'learn-card-base/helpers/privateKeyHelpers';
import { getSigningLearnCard } from 'learn-card-base/helpers/walletHelpers';
import { networkStore } from 'learn-card-base/stores/NetworkStore';
import { switchedProfileStore } from 'learn-card-base/stores/walletStore';

import { getLogger } from '../../logging/logger';
const log = getLogger('firebase');

export const useSendLoginVerificationCode = (opts?: { showAlert?: boolean }) => {
    const { initWallet } = useWallet();
    const showAlert = opts?.showAlert ?? true;

    const { presentToast } = useToast();
    const [presentAlert] = useIonAlert();

    return useMutation<
        { success: boolean; message?: string },
        Error,
        { email: string; locale?: string }
    >({
        mutationFn: async ({ email, locale }: { email: string; locale?: string }) => {
            try {
                const wallet = await initWallet('aaa');
                const data = await wallet?.invoke?.sendLoginVerificationCode(email, locale);

                return data;
            } catch (error) {
                return Promise.reject(new Error(error as string));
            }
        },
        onSuccess: data => {
            if (!data?.success) {
                if (!showAlert) return;
                presentAlert({
                    header: 'Error',
                    message: data?.message || 'Failed to send login verification code',
                    buttons: [
                        {
                            text: 'Dismiss',
                            role: 'cancel',
                        },
                    ],
                });
                return;
            }

            presentToast('A login verification code has been sent to your email.', {
                type: ToastTypeEnum.Success,
                hasDismissButton: true,
            });
        },
    });
};

/**
 * Delete the signed-in account on lca-api (`keys.deleteUserKey`): its key record, ClassLink
 * data and Firebase user. Rejects with the server's tRPC error (`NOT_FOUND` when the account
 * has no key record, `PRECONDITION_FAILED` when the sign-in is not recent).
 */
export const useDeleteServerAccount = () =>
    useMutation<
        { success: boolean; firebaseUserDeleted?: boolean; classLinkCleanupPending?: boolean },
        Error,
        { authToken: string; providerType: 'firebase' | 'keycloak' | 'supertokens' | 'oidc' }
    >({
        mutationFn: async ({ authToken, providerType }) => {
            if (switchedProfileStore.get.isSwitchedProfile()) {
                throw new Error('Account deletion requires the primary profile');
            }

            // Enrollment stores the account's did:key. The network wallet can sign as a
            // profile did:web, which cannot prove ownership of the account key record.
            const signer = await getSigningLearnCard(await requireCurrentUserPrivateKey());
            const tenantId = networkStore.get.tenantId();
            const client = await getClient(
                networkStore.get.apiEndpoint(),
                async challenge => {
                    const jwt = await signer.invoke.getDidAuthVp({ proofFormat: 'jwt', challenge });
                    if (typeof jwt !== 'string') throw new Error('Failed to sign account deletion');
                    return jwt;
                },
                tenantId ? { 'X-Tenant-Id': tenantId } : undefined
            );

            return client.keys.deleteUserKey.mutate({
                authToken,
                providerType,
                challenge: 'account-deletion', // The server checks the signed challenge in the VP.
            });
        },
    });

export const useDeleteMyClassLinkData = () =>
    useMutation<{ deleted: number }, Error, void>({
        mutationFn: async () => {
            if (switchedProfileStore.get.isSwitchedProfile()) {
                throw new Error('Account cleanup requires the primary profile');
            }
            // Use the enrolled account DID, not a profile DID, and never report a missing
            // signer or failed request as a completed cleanup.
            const signer = await getSigningLearnCard(await requireCurrentUserPrivateKey());
            const tenantId = networkStore.get.tenantId();
            const client = await getClient(
                networkStore.get.apiEndpoint(),
                async challenge => {
                    const jwt = await signer.invoke.getDidAuthVp({ proofFormat: 'jwt', challenge });
                    if (typeof jwt !== 'string') throw new Error('Failed to sign account cleanup');
                    return jwt;
                },
                tenantId ? { 'X-Tenant-Id': tenantId } : undefined
            );
            return client.classlink.deleteMyData.mutate();
        },
    });

export const useVerifyContactMethodWithProofOfLogin = () => {
    const { initWallet } = useWallet();
    const [presentAlert] = useIonAlert();
    const { mutateAsync: getProofOfLoginVp } = useGetProofOfLoginVp();

    return useMutation<
        { success: boolean; error?: string; contactMethod?: ContactMethodType },
        Error,
        { token: string }
    >({
        mutationFn: async ({ token }: { token: string }) => {
            try {
                const proofRes = await getProofOfLoginVp({ token });

                if (!proofRes?.success || !proofRes?.vp) {
                    return {
                        success: false,
                        error: proofRes?.error || 'Failed to get Proof of Login VP',
                    };
                }

                const wallet = await initWallet();
                const result = await wallet?.invoke?.verifyContactMethodWithCredential(proofRes.vp);

                return {
                    success: true,
                    contactMethod: result.contactMethod,
                    message: result.message,
                };
            } catch (error) {
                return Promise.reject(new Error(error as string));
            }
        },
        onSuccess: data => {
            if (!data?.success) {
                log.warn(
                    'useVerifyContactMethodWithProofOfLogin: Failed to verify contact method with Proof of Login',
                    data?.error
                );
            }
        },
    });
};

export const useGetProofOfLoginVp = (opts?: { showAlert?: boolean }) => {
    const { initWallet } = useWallet();
    const [presentAlert] = useIonAlert();
    const showAlert = opts?.showAlert ?? false;

    return useMutation<{ success: boolean; vp?: string; error?: string }, Error, { token: string }>(
        {
            mutationFn: async ({ token }: { token: string }) => {
                try {
                    // The server route ignores the caller's DID. Reuse the active
                    // wallet when signed in; only build the dummy wallet pre-login.
                    const wallet = (await getCurrentUserPrivateKey())
                        ? await initWallet()
                        : await initWallet('aaa');
                    const data = await wallet?.invoke?.getProofOfLoginVp(token);

                    return data;
                } catch (error) {
                    return Promise.reject(new Error(error as string));
                }
            },
            onSuccess: data => {
                if (!data?.success) {
                    if (showAlert) {
                        presentAlert({
                            header: 'Error',
                            message: data?.error || 'Failed to get Proof of Login VP',
                            buttons: [
                                {
                                    text: 'Dismiss',
                                    role: 'cancel',
                                },
                            ],
                        });
                    } else {
                        log.warn(
                            'useGetProofOfLoginVp: Failed to get Proof of Login VP',
                            data?.error
                        );
                    }
                    return;
                }
            },
        }
    );
};

export const useVerifyLoginVerificationCode = (opts?: { showAlert?: boolean }) => {
    const { initWallet } = useWallet();
    const [presentAlert] = useIonAlert();
    const showAlert = opts?.showAlert ?? true;

    return useMutation<
        { success: boolean; token?: string; error?: string },
        Error,
        { email: string; code: string }
    >({
        mutationFn: async ({ email, code }: { email: string; code: string }) => {
            try {
                const wallet = await initWallet('aaa');
                const data = await wallet?.invoke?.verifyLoginCode(email, code);

                return data;
            } catch (error) {
                return Promise.reject(new Error(error as string));
            }
        },
        onSuccess: data => {
            if (!data?.success) {
                log.error(data);
                // Rate limit errors are shown inline in EmailForm, not as popup
                const isRateLimitError = data?.error?.includes('Too many attempts');
                if (showAlert && !isRateLimitError) {
                    presentAlert({
                        header: 'Error',
                        message: data?.error || 'Failed to verify login verification code',
                        buttons: [
                            {
                                text: 'Dismiss',
                                role: 'cancel',
                            },
                        ],
                    });
                }
            }
        },
    });
};

export const useVerifyNetworkHandoffToken = () => {
    const { initWallet } = useWallet();
    const [presentAlert] = useIonAlert();

    return useMutation<
        {
            success: boolean;
            token?: string;
            message?: string;
            validatedNetworkHandoffToken?: string;
        },
        Error,
        { token: string }
    >({
        mutationFn: async ({ token }: { token: string }) => {
            try {
                const wallet = await initWallet('aaa');
                const data = await wallet?.invoke?.verifyNetworkHandoffToken(token);

                const result = await wallet?.invoke?.verifyPresentation(token, {
                    proofFormat: 'jwt',
                });
                let validatedNetworkHandoffToken: string | undefined = undefined;

                if (
                    result.warnings.length === 0 &&
                    result.errors.length === 0 &&
                    result.checks.includes('JWS')
                ) {
                    validatedNetworkHandoffToken = token;
                }

                return {
                    ...data,
                    validatedNetworkHandoffToken,
                };
            } catch (error) {
                return Promise.reject(new Error(error as string));
            }
        },
        onSuccess: data => {
            if (!data?.success) {
                presentAlert({
                    header: 'Error',
                    message: data?.message || 'Failed to verify network handoff token',
                    buttons: [
                        {
                            text: 'Dismiss',
                            role: 'cancel',
                        },
                    ],
                });
                return;
            }
        },
    });
};

export const useClassLinkAuthorizeUrl = () => {
    const { initWallet } = useWallet();

    return useMutation<
        { url: string },
        Error,
        { redirectUri: string; codeChallenge: string; state: string; nonce: string }
    >({
        mutationFn: async args => {
            // Errors propagate unwrapped so callers keep the tRPC `data.code`.
            const wallet = await initWallet('aaa');
            return wallet.invoke.classlinkGetAuthorizeUrl(args);
        },
    });
};

export const useClassLinkConnect = () => {
    const { initWallet } = useWallet();

    return useMutation<
        { isStudent: boolean; schoolName?: string },
        Error,
        { code: string; codeVerifier: string; redirectUri: string; nonce: string }
    >({
        mutationFn: async args => {
            // Errors propagate unwrapped so callers keep the tRPC `data.code`.
            const wallet = await initWallet();
            return wallet.invoke.classlinkConnect(args);
        },
    });
};

export const useClassLinkExchangeCode = () => {
    const { initWallet } = useWallet();

    return useMutation<
        { token: string; displayName?: string },
        Error,
        { code: string; codeVerifier: string; redirectUri: string; nonce: string }
    >({
        mutationFn: async args => {
            // Errors propagate unwrapped so callers keep the tRPC `data.code`.
            const wallet = await initWallet('aaa');
            return wallet.invoke.classlinkExchangeCode(args);
        },
    });
};
