import type { UnsignedVC, VC } from '@learncard/types';
import { ToastTypeEnum, useConfirmation, useToast } from 'learn-card-base';
import { useHcpCredentialChange } from 'learn-card-base/hcp/useHcpCredentials';

import * as m from '../../paraglide/messages.js';

/** A signed credential with its wallet URI; unsigned previews can't be added. */
export const canAddToMyInfo = (credential: VC | UnsignedVC | undefined, uri?: string): boolean =>
    Boolean(uri && credential && 'proof' in credential && credential.proof);

/**
 * LC-2419 "Add to My info" from a credential's detail. The device decides what the
 * credential becomes (only its source key goes to the brain to check whether it is
 * already added); the credential itself is sent once the person adds it, and the brain
 * verifies it. Health information asks the person first.
 */
export const useAddCredentialToMyInfo = () => {
    const change = useHcpCredentialChange();
    const confirm = useConfirmation();
    const { presentToast } = useToast();

    const fail = (text: string) =>
        presentToast(text, { type: ToastTypeEnum.Error, hasDismissButton: true });

    return async (credential: VC, uri: string): Promise<void> => {
        const held = credential as unknown as Record<string, unknown>;
        try {
            const checked = await change.mutateAsync({ kind: 'check', credential: held });
            const result = checked.kind === 'check' ? checked.result : undefined;
            if (!result || result.kind === 'cant-add') return fail(m['hcp.credentials.cantAdd']());
            if (result.kind === 'added')
                return presentToast(m['hcp.credentials.alreadyAdded'](), {
                    type: ToastTypeEnum.Success,
                });

            const add = async (confirmSensitive: boolean) => {
                try {
                    const done = await change.mutateAsync({
                        kind: 'add',
                        uri,
                        credential: held,
                        confirmSensitive,
                    });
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

            if (result.sensitive)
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
