import { VC, VCValidator } from '@learncard/types';
import { useQueryClient } from '@tanstack/react-query';
import {
    useWallet,
    CredentialCategory,
    invalidateCredentialIndexQueries,
    enqueuePendingContractSyncSafely,
    switchedProfileStore,
    invalidateVisibleCredentialCounts,
} from 'learn-card-base';
import { getDefaultCategoryForCredential } from 'learn-card-base/helpers/credentialHelpers';
import { openBadgeV2Plugin } from '@learncard/open-badge-v2-plugin';

import { extractCredentialsFromText } from './extractCredentialsFromText';
import { withInternalCategoryHidden } from 'learn-card-base/helpers/credentialCollection';

export interface FileInfo {
    name?: string;
    size?: number;
    type?: string;
}

// Metadata persisted with the credential in the LearnCloud index.
export interface StoredVC {
    id: string;
    uri: string;
    category: CredentialCategory;
    fileName?: string;
    fileSize?: number;
    fileType?: string;
    uploadType?: string;
}

export interface UploadResult {
    success: boolean;
    credentialUri?: string;
    storedVC?: StoredVC;
    category?: CredentialCategory;
    fileInfo?: FileInfo;
    error?: string;
    invalidFile?: boolean;
}

export interface UploadOptions {
    fileInfo?: FileInfo;
    id?: string;
    uploadType?: string;
}

export interface AggregateUploadResult {
    /** True when at least one credential was added. */
    success: boolean;
    /** Per-credential outcomes, in extraction order (successes and failures). */
    results: UploadResult[];
    addedCount: number;
    failedCount: number;
    /** Flattened failure + extraction messages for display. */
    errors: string[];
}

export const useUploadVcFromText = () => {
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();
    // Direct index writes must refresh the cached list walk and the Passport/Home counts;
    // both stay fresh for minutes (LC-2412).
    const invalidateCredentialList = () => {
        const profileDid = switchedProfileStore.get.switchedDid() ?? '';
        void invalidateVisibleCredentialCounts(queryClient, profileDid);
        return queryClient.invalidateQueries({ queryKey: ['useGetCredentialList', profileDid] });
    };

    // Raw imports bypass the add mutations, so refresh the index-backed aggregates (skills, IDs, counts).
    // Callers fire and forget: the import is done once the index write lands, not after refetches.
    const refreshCredentialIndex = () =>
        invalidateCredentialIndexQueries(queryClient, switchedProfileStore.get.switchedDid());

    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
    const isOpenBadgeV2 = (obj: any) => {
        const ctx = obj?.['@context'];
        if (typeof ctx === 'string' && ctx.includes('openbadges/v2')) return true;
        return false;
    };

    // Validate a single, already-parsed credential object directly. Does NOT re-extract —
    // callers that hold an object (extracted from a VP, or a bare VC) must use this so a
    // nested `verifiableCredential` field can't cause the object's children to be validated
    // in place of the object itself.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
    const validateCredentialObject = (parsed: any): string[] | undefined => {
        if (isOpenBadgeV2(parsed)) return undefined;

        try {
            const vcValidation = VCValidator.safeParse(parsed);
            if (vcValidation.error) {
                const flattened = vcValidation.error.flatten();
                const fieldErrors = Object.entries(flattened.fieldErrors).flatMap(([field, errs]) =>
                    (errs || []).map(error => `${field}: ${error}`)
                );
                const formErrors = flattened.formErrors || [];
                const allErrors = [...fieldErrors, ...formErrors].filter(Boolean) as string[];
                return allErrors.length ? allErrors : ['Invalid credential.'];
            }
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
        } catch (error: any) {
            return [error.message];
        }

        return undefined;
    };

    // Validate raw text/paste input for the live paste-box feedback. Extracts candidates
    // (unwrapping a VP) and treats the input as valid when at least one candidate validates.
    const validateTextVC = (vcText: string) => {
        if (!vcText) return undefined;

        const rawCredential = typeof vcText === 'string' ? vcText : JSON.stringify(vcText);

        // Resilient extraction first — handles VPs, wrapped VCs, and JSON-in-text.
        const { credentials, errors: extractionErrors } = extractCredentialsFromText(rawCredential);
        if (credentials.length === 0) {
            return extractionErrors.length ? extractionErrors : ['Could not parse credential.'];
        }

        // A VP (or any multi-credential input) is valid as long as one candidate validates.
        for (const parsed of credentials) {
            if (!validateCredentialObject(parsed)) return undefined;
        }

        // None validated — surface the first candidate's errors for a useful message.
        return validateCredentialObject(credentials[0]) ?? ['Invalid credential.'];
    };

    const uploadSingleCredential = async (
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
        parsed: any,
        options: UploadOptions = {},
        outcomeRecipients?: string[],
        outcomeProfileDid?: string
    ): Promise<UploadResult> => {
        const { fileInfo, id, uploadType } = options;
        const wallet = await initWallet();
        if (outcomeProfileDid && wallet.id.did() !== outcomeProfileDid) {
            return { success: false, error: 'The active account changed. Please try again.' };
        }

        if (isOpenBadgeV2(parsed)) {
            try {
                const walletWithObv2 = await wallet.addPlugin(openBadgeV2Plugin(wallet));
                const newVC = await walletWithObv2.invoke.wrapOpenBadgeV2(parsed);
                const credURI = await walletWithObv2?.store?.LearnCloud?.uploadEncrypted?.(
                    newVC,
                    outcomeRecipients ? { recipients: outcomeRecipients } : undefined
                );
                const categoryObvV2 = getDefaultCategoryForCredential(newVC);

                const name =
                    fileInfo?.name ||
                    parsed?.name ||
                    parsed?.badge?.name ||
                    'Open Badge V2 Credential';
                if (!credURI) {
                    return {
                        success: false,
                        error: 'Failed to upload credential: no URI returned.',
                        fileInfo: fileInfo || {},
                    };
                }
                // Referral selections live in the consent terms, never the category-sync index.
                if (outcomeRecipients) {
                    return { success: true, credentialUri: credURI, category: categoryObvV2 };
                }
                const record = withInternalCategoryHidden({
                    id: id || crypto.randomUUID(),
                    uri: credURI,
                    category: categoryObvV2,
                    fileName: name,
                    fileSize: fileInfo?.size,
                    fileType: fileInfo?.type,
                    uploadType,
                });
                const storedVC = await walletWithObv2.index.LearnCloud.add(record);
                if (!storedVC) {
                    return {
                        success: false,
                        error: 'Failed to add credential to index.',
                        category: categoryObvV2,
                        fileInfo: fileInfo || {},
                    };
                }
                // Persist the handoff before any network delivery; the account-scoped worker owns it.
                await enqueuePendingContractSyncSafely({
                    kind: 'credential',
                    profileDid: wallet.id.did(),
                    record: { id: record.id, uri: record.uri, category: record.category },
                    category: categoryObvV2,
                });
                return {
                    success: true,
                    credentialUri: credURI,
                    storedVC: record,
                    category: categoryObvV2,
                    fileInfo: fileInfo || {},
                };
                // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
            } catch (err: any) {
                return {
                    success: false,
                    error: `Failed to add Open Badge V2 credential: ${err.message}`,
                    fileInfo: fileInfo || {},
                };
            }
        }

        try {
            const errors = validateCredentialObject(parsed);
            if (errors) {
                return {
                    success: false,
                    error: Array.isArray(errors) ? errors.join('; ') : errors,
                    invalidFile: true,
                };
            }

            const category = getDefaultCategoryForCredential(parsed) as CredentialCategory;

            try {
                const credentialUri = await wallet?.store?.LearnCloud?.uploadEncrypted?.(
                    parsed,
                    outcomeRecipients ? { recipients: outcomeRecipients } : undefined
                );

                if (credentialUri) {
                    if (outcomeRecipients) {
                        return { success: true, credentialUri, category };
                    }
                    try {
                        const name =
                            fileInfo?.name ||
                            parsed?.name ||
                            parsed?.credentialSubject?.achievement?.name ||
                            'JSON Credential';

                        const record = withInternalCategoryHidden({
                            id: id || crypto.randomUUID(),
                            uri: credentialUri,
                            category,
                            fileName: name,
                            fileSize: fileInfo?.size,
                            fileType: fileInfo?.type,
                            uploadType,
                        });
                        const storedVC = await wallet.index.LearnCloud.add(record);
                        if (!storedVC) {
                            return {
                                success: false,
                                error: 'Failed to add credential to index.',
                                category,
                                fileInfo: fileInfo || {},
                            };
                        }
                        // Persist the handoff before any network delivery; the account-scoped worker owns it.
                        await enqueuePendingContractSyncSafely({
                            kind: 'credential',
                            profileDid: wallet.id.did(),
                            record: { id: record.id, uri: record.uri, category: record.category },
                            category,
                        });

                        return {
                            success: true,
                            credentialUri,
                            storedVC: record,
                            category,
                            fileInfo: fileInfo || {},
                        };
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
                    } catch (error: any) {
                        return {
                            success: false,
                            error: `Failed to add credential to index: ${error.message}`,
                            category,
                            fileInfo: fileInfo || {},
                        };
                    }
                }

                return {
                    success: false,
                    error: 'Failed to upload credential: no URI returned.',
                    category,
                    fileInfo: fileInfo || {},
                };
                // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
            } catch (error: any) {
                return {
                    success: false,
                    error: `Failed to upload credential: ${error.message}`,
                    category,
                    fileInfo: fileInfo || {},
                };
            }
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
        } catch (error: any) {
            return {
                success: false,
                error: `Invalid credential format: ${error.message}`,
                fileInfo: fileInfo || {},
            };
        }
    };

    const uploadVcFromText = async (
        input: string | File,
        options: UploadOptions = {}
    ): Promise<AggregateUploadResult> => {
        const text = input instanceof File ? await input.text() : input;

        const { credentials, errors: extractionErrors } = extractCredentialsFromText(text);

        if (credentials.length === 0) {
            return {
                success: false,
                results: [],
                addedCount: 0,
                failedCount: 0,
                errors: extractionErrors.length ? extractionErrors : ['No credentials found.'],
            };
        }

        const results: UploadResult[] = [];
        for (const credential of credentials) {
            // Sequential to avoid racing wallet index writes.
            // eslint-disable-next-line no-await-in-loop
            results.push(await uploadSingleCredential(credential, options));
        }

        const addedCount = results.filter(r => r.success).length;
        if (addedCount > 0) {
            void invalidateCredentialList();
            void refreshCredentialIndex();
        }
        const failedCount = results.length - addedCount;
        const errors = [
            ...extractionErrors,
            ...(results
                .filter(r => !r.success)
                .map(r => (Array.isArray(r.error) ? r.error.join('; ') : r.error))
                .filter(Boolean) as string[]),
        ];

        return { success: addedCount > 0, results, addedCount, failedCount, errors };
    };

    const uploadVcFromTextAndAddToWallet = async (input: VC | string) => {
        const wallet = await initWallet();

        try {
            // Handle both raw VCs and JSON strings
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
            let rawCredential: any;
            if (typeof input === 'string') {
                try {
                    rawCredential = JSON.parse(input);
                } catch {
                    // not valid JSON string
                }
            } else if (typeof input === 'object') {
                rawCredential = input; // already parsed
            }

            const errors = validateCredentialObject(rawCredential);
            if (errors) {
                return {
                    success: false,
                    error: errors,
                };
            }

            const category = getDefaultCategoryForCredential(rawCredential) as CredentialCategory;

            let credentialUri, storedVC;

            try {
                // Upload the credential to LearnCloud
                credentialUri = await wallet?.store?.LearnCloud?.uploadEncrypted?.(rawCredential);

                if (credentialUri) {
                    // Add to index if credentialUri was successfully obtained
                    try {
                        const record = withInternalCategoryHidden({
                            id: crypto.randomUUID(),
                            uri: credentialUri,
                            category,
                        });
                        storedVC = await wallet.index.LearnCloud.add(record);
                        if (!storedVC) {
                            return {
                                success: false,
                                error: 'Failed to add credential to index.',
                                category,
                            };
                        }
                        // Persist the handoff before any network delivery; the account-scoped worker owns it.
                        await enqueuePendingContractSyncSafely({
                            kind: 'credential',
                            profileDid: wallet.id.did(),
                            record: { id: record.id, uri: record.uri, category: record.category },
                            category,
                        });
                        void invalidateCredentialList();
                        void refreshCredentialIndex();

                        return {
                            success: true,
                            credentialUri,
                            storedVC: record,
                            category,
                        };
                    } catch (error) {
                        return {
                            success: false,
                            error: `Failed to add credential to index: ${error?.message}`,
                            category,
                        };
                    }
                }
                // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
            } catch (error: any) {
                return {
                    success: false,
                    error: `Failed to upload credential: ${error?.message}`,
                    category,
                };
            }
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
        } catch (error: any) {
            return {
                success: false,
                error: `Invalid credential format: ${error?.message}`,
            };
        }
    };
    /** Encrypt a single outcome for a reviewed referral audience without category-wide sync. */
    const uploadReferralOutcome = async (
        file: File,
        recipients: string[],
        profileDid: string
    ): Promise<UploadResult> => {
        // Leave room for DAG-JWE/base64 overhead within readable delivery's 2 MiB ciphertext cap.
        if (file.size > 1024 * 1024) {
            return {
                success: false,
                invalidFile: true,
                error: 'Choose a JSON credential up to 1 MB.',
            };
        }
        if (!recipients.length) return { success: false, error: 'Referral audience unavailable.' };
        const { credentials, errors } = extractCredentialsFromText(await file.text());
        if (credentials.length !== 1 || errors.length) {
            return {
                success: false,
                invalidFile: true,
                error: 'Choose a file containing one credential.',
            };
        }
        return uploadSingleCredential(credentials[0], {}, recipients, profileDid);
    };

    return {
        uploadVcFromText,
        validateTextVC,
        uploadVcFromTextAndAddToWallet,
        uploadReferralOutcome,
    };
};
