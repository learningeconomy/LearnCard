import type { UnsignedVC, VC } from '@learncard/types';
import { ToastTypeEnum, useConfirmation, useToast } from 'learn-card-base';
import { useHcpCredentialChange } from 'learn-card-base/hcp/useHcpCredentials';

import * as m from '../../paraglide/messages.js';

/** A signed credential with its wallet URI; unsigned previews can't be added. */
export const canAddToMyInfo = (credential: VC | UnsignedVC | undefined, uri?: string): boolean =>
    Boolean(uri && credential && 'proof' in credential && credential.proof);

/**
 * LC-2419 "Add to My info" from a credential's detail. The brain says what the
 * credential becomes and verifies it; health information asks the person first.
 */
export const useAddCredentialToMyInfo = () => {
    const change = useHcpCredentialChange();
    const confirm = useConfirmation();
    const { presentToast } = useToast();

    const fail = (text: string) =>
        presentToast(text, { type: ToastTypeEnum.Error, hasDismissButton: true });

    return async (credential: VC, uri: string): Promise<void> => {
        const held = { uri, credential: credential as unknown as Record<string, unknown> };
        try {
            const preview = await change.mutateAsync({ kind: 'preview', held });
            const item = preview.kind === 'preview' ? preview.item : undefined;
            if (!item || item.state === 'skipped') return fail(m['hcp.credentials.cantAdd']());
            if (item.state === 'added')
                return presentToast(m['hcp.credentials.alreadyAdded'](), {
                    type: ToastTypeEnum.Success,
                });

            const add = async (confirmSensitive: boolean) => {
                try {
                    const done = await change.mutateAsync({ kind: 'add', held, confirmSensitive });
                    const already = done.kind === 'add' && done.result.status === 'already-added';
                    presentToast(
                        already
                            ? m['hcp.credentials.alreadyAdded']()
                            : m['hcp.credentials.added'](),
                        { type: ToastTypeEnum.Success }
                    );
                } catch {
                    fail(m['hcp.credentials.addFailed']());
                }
            };

            if (item.sensitive)
                return void (await confirm({
                    text: m['hcp.credentials.confirmHealth'](),
                    onConfirm: () => void add(true),
                }));
            await add(false);
        } catch {
            fail(m['hcp.credentials.addFailed']());
        }
    };
};
