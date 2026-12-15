import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ConsentFlowTerms } from '@learncard/types';
import { ToastTypeEnum, useToast, useUpdateTerms, useWallet } from 'learn-card-base';
import { allowHcpFromTerms, categoriesTheAppCannotUse } from 'learn-card-base/hcp/allowFromTerms';

import * as m from '../../../paraglide/messages.js';
import useGuardianGate from '../../../hooks/useGuardianGate';
import type { ConsentedContract } from '../../../components/data-sharing/ConsentedContractRow';
import { chosenHcpCategories, isOAuthClientContract } from '../../consentFlow/hcpTerms';
import { areaTitlesFor, newlyLiveSynced } from './appDetailModel';
import {
    AudienceReviewCancelled,
    useAudienceReviewOncePerVisit,
} from './useAudienceReviewOncePerVisit';

export type GrantEditor = {
    /** The terms on screen: the saved ones, or a change that is saving. */
    terms: ConsentFlowTerms;
    saving: boolean;
    /** Saves right away (there is no Save button). Reverts and shows an error on failure. */
    save: (next: ConsentFlowTerms) => Promise<void>;
};

/**
 * LC-2462: every change on the app detail page saves on change. Mirrors the post-consent
 * save in ConsentFlowPrivacyAndData: guardian gate, then the terms, then the HCP grant.
 * Duration is left as it is: changing it belongs to the LC-2462 time limit picker.
 */
export const useAppGrantEditor = (record: ConsentedContract): GrantEditor => {
    const details = record.contract;
    const app = details.name;
    const { presentToast } = useToast();
    const { guardedAction } = useGuardianGate();
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();
    const reviewAudience = useAudienceReviewOncePerVisit();
    const { mutateAsync: updateTerms } = useUpdateTerms(
        record.uri,
        details.owner?.did ?? '',
        details.uri,
        { reviewAudience }
    );
    const [pending, setPending] = useState<ConsentFlowTerms | null>(null);
    const [saving, setSaving] = useState(false);
    const terms = pending ?? record.terms;

    const save = async (next: ConsentFlowTerms) => {
        const before = terms;
        setPending(next);
        setSaving(true);
        let ran = false;
        let saved = false;
        let reconnect: string[] = [];
        const submit = (submitted: ConsentFlowTerms) =>
            updateTerms({
                // No expiresAt or oneTime: the brain keeps the grant's current duration.
                terms: submitted,
                shareAllCategories: newlyLiveSynced(before, submitted),
                beforeSubmit: () => guardedAction(() => {}),
            });
        try {
            await guardedAction(async () => {
                ran = true;
                await submit(next);
                saved = true;
                const was = chosenHcpCategories(before, details.contract);
                const chosen = chosenHcpCategories(next, details.contract);
                const added = chosen.filter(category => !was.includes(category));
                if (added.length === 0) return;
                const wallet = await initWallet();
                if (isOAuthClientContract(details)) {
                    // LC-2461: an OAuth app keeps the grant from its sign-in. An area it
                    // can't use stays off, and the person is told to sign in to it again.
                    reconnect = await categoriesTheAppCannotUse(wallet, {
                        contractUri: details.uri,
                        categories: added,
                    });
                    if (reconnect.length > 0) {
                        const kept = chosen.filter(category => !reconnect.includes(category));
                        const reverted = { ...next, hcp: { categories: kept } };
                        await submit(reverted);
                    }
                } else {
                    // Only agents the person already connected: editing terms here must
                    // not reach the contract's other agents.
                    await allowHcpFromTerms(wallet, {
                        contractUri: details.uri,
                        existingOnly: true,
                    });
                    void queryClient.invalidateQueries({ queryKey: ['hcp'] });
                }
            });
            if (!ran) return;
            if (reconnect.length > 0) {
                presentToast(
                    m['consentFlow.privacyData.hcpReconnect']({
                        app,
                        categories: areaTitlesFor(reconnect).join(', '),
                    }),
                    { type: ToastTypeEnum.Error, hasDismissButton: true }
                );
                return;
            }
            presentToast(m['appDetail.updated']({ app }), { type: ToastTypeEnum.Success });
        } catch (error) {
            // The terms saved but the grant step after them failed: put the terms back so
            // they and the HCP grant agree, and the person can try the change again.
            if (saved) await submit(before).catch(() => undefined);
            // Cancelling the recipient review is a choice, not a failure: just revert.
            if (error instanceof AudienceReviewCancelled) return;
            presentToast(m['error.generic'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
        } finally {
            // The saved terms are refetched before updateTerms resolves, so the record
            // now shows what was saved; on failure it still shows what was there.
            setPending(null);
            setSaving(false);
        }
    };

    return { terms, saving, save };
};
