import { useMutation } from '@tanstack/react-query';
import type { ContactMethodType } from '@learncard/types';
import { useWallet, useToast, ToastTypeEnum } from 'learn-card-base';
import { useIonAlert } from '@ionic/react';
import { getCurrentUserPrivateKey } from 'learn-card-base/helpers/privateKeyHelpers';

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
export const useDeleteServerAccount = () => {
    const { initWallet } = useWallet();

    return useMutation<
        { success: boolean; firebaseUserDeleted?: boolean },
        Error,
        { authToken: string; providerType: 'firebase' | 'keycloak' | 'supertokens' | 'oidc' }
    >({
        mutationFn: async ({ authToken, providerType }) => {
            const wallet = await initWallet();
            if (!wallet?.invoke?.deleteUserKey) throw new Error('Wallet unavailable');
            // The DID challenge rides on the request's DID-Auth VP; the body field is unused.
            return wallet.invoke.deleteUserKey(authToken, providerType, 'account-deletion');
        },
    });
};

export const useDeleteMyClassLinkData = () => {
    const { initWallet } = useWallet();

    return useMutation<{ deleted: number }, Error, void>({
        mutationFn: async () => {
            const wallet = await initWallet();
            const result = await wallet?.invoke?.deleteMyClassLinkData();
            return result ?? { deleted: 0 };
        },
    });
};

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
