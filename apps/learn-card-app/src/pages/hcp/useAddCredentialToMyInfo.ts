import type { UnsignedVC, VC } from '@learncard/types';
import { ToastTypeEnum, useConfirmation, useToast } from 'learn-card-base';
import { useEffect } from 'react';
import { activeHcpProfileDid } from 'learn-card-base/hcp/forgetHcpCredentials';
import { useActiveProfileDid } from 'learn-card-base/hcp/usePendingHcpForget';
import {
    holdCredentialForMyInfo,
    releaseCredentialForMyInfo,
    releaseCredentialsForMyInfo,
    useHcpCredentialChange,
} from 'learn-card-base/hcp/useHcpCredentials';

import * as m from '../../paraglide/messages.js';

/** A signed credential with its wallet URI; unsigned previews can't be added. */
export const canAddToMyInfo = (credential: VC | UnsignedVC | undefined, uri?: string): boolean =>
    Boolean(uri && credential && 'proof' in credential && credential.proof);

/**
 * LC-2419 "Add to My info" from a credential's detail. The device decides what the
 * credential becomes (only its source key goes to the brain to check whether it is
 * already added); the credential itself is sent once the person adds it, and the brain
 * verifies it. Health information asks the person first. The mutations carry only the
 * URI and the profile that confirmed them (paused ones are persisted, and may resume after a
 * profile switch); the credential on screen is held in memory for that profile, and released
 * when the flow ends, the screen goes away, or the profile switches.
 */
export const useAddCredentialToMyInfo = () => {
    const change = useHcpCredentialChange();
    const confirm = useConfirmation();
    const { presentToast } = useToast();
    const profileDid = useActiveProfileDid();

    useEffect(() => () => releaseCredentialsForMyInfo(profileDid), [profileDid]);

    const fail = (text: string) =>
        presentToast(text, { type: ToastTypeEnum.Error, hasDismissButton: true });

    return async (credential: VC, uri: string): Promise<void> => {
        const owner = activeHcpProfileDid();
        holdCredentialForMyInfo(owner, uri, credential as unknown as Record<string, unknown>);
        const done = () => releaseCredentialForMyInfo(owner, uri);
        try {
            const checked = await change.mutateAsync({ kind: 'check', uri, profileDid: owner });
            const result = checked.kind === 'check' ? checked.result : undefined;
            if (!result || result.kind === 'cant-add') {
                done();
                return fail(m['hcp.credentials.cantAdd']());
            }
            if (result.kind === 'added') {
                done();
                return presentToast(m['hcp.credentials.alreadyAdded'](), {
                    type: ToastTypeEnum.Success,
                });
            }

            const add = async (confirmSensitive: boolean) => {
                try {
                    const added = await change.mutateAsync({
                        kind: 'add',
                        uri,
                        confirmSensitive,
                        profileDid: owner,
                    });
                    const already = added.kind === 'add' && added.result.status === 'already-added';
                    presentToast(
                        already
                            ? m['hcp.credentials.alreadyAdded']()
                            : m['hcp.credentials.added'](),
                        { type: ToastTypeEnum.Success }
                    );
                } catch {
                    fail(m['hcp.credentials.addFailed']());
                } finally {
                    done();
                }
            };

            if (result.sensitive)
                return void (await confirm({
                    text: m['hcp.credentials.confirmHealth'](),
                    // The Add keeps this credential's owner: if the profile changed while the
                    // dialog was open it is rejected, and nothing is sent.
                    onConfirm: () => void add(true),
                    onCancel: done,
                }));
            await add(false);
        } catch {
            done();
            fail(m['hcp.credentials.addFailed']());
        }
    };
};
