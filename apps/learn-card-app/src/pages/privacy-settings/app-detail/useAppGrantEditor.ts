import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ConsentFlowTerms } from '@learncard/types';
import { ToastTypeEnum, useToast, useUpdateTerms, useWallet } from 'learn-card-base';
import {
    allowHcpFromTerms,
    categoriesTheAppCannotUse,
    setHcpGrantDuration,
} from 'learn-card-base/hcp/allowFromTerms';
import type { GrantDuration } from 'learn-card-base/hcp/grantDuration';

import * as m from '../../../paraglide/messages.js';
import useGuardianGate from '../../../hooks/useGuardianGate';
import type { ConsentedContract } from '../../../components/data-sharing/ConsentedContractRow';
import { chosenHcpCategories, isOAuthClientContract } from '../../consentFlow/hcpTerms';
import { areaTitlesFor, newlyLiveSynced } from './appDetailModel';
import {
    AudienceReviewCancelled,
    useAudienceReviewOncePerVisit,
} from './useAudienceReviewOncePerVisit';

/** A live grant the app holds under its contract: which one, and to which agent. */
export type HeldGrant = { grantId: string; clientId: string };

/** One edit, applied to whatever the terms are when its turn to save comes. */
export type TermsChange = (terms: ConsentFlowTerms) => ConsentFlowTerms;

export type GrantEditor = {
    /** The terms on screen: the saved ones with every change still saving applied. */
    terms: ConsentFlowTerms;
    saving: boolean;
    /**
     * Saves right away (there is no Save button). Changes save one at a time, each on top
     * of the last one saved, so a setter held from an earlier render (the AI sessions
     * modal keeps the ones from when it opened) never undoes another change. A change
     * that fails is reverted with an error; the ones after it still save. Resolves true
     * when the change saved.
     */
    save: (change: TermsChange) => Promise<boolean>;
    /**
     * LC-2462: how long the app's live grants last, from now, in turn with the term
     * changes. An OAuth app's sign-in grant changes in place (its tokens name it); any
     * other agent's grant is re-issued for that long. Resolves true when all of them took.
     */
    setDuration: (duration: GrantDuration, held: readonly HeldGrant[]) => Promise<boolean>;
};

/**
 * LC-2462: every change on the app detail page saves on change. Mirrors the post-consent
 * save in ConsentFlowPrivacyAndData: guardian gate, then the terms, then the HCP grant.
 * A terms change leaves the duration as it is; setDuration changes it.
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
    // Changes not settled yet, oldest first. Each leaves the queue when its save settles.
    const [queued, setQueued] = useState<TermsChange[]>([]);
    // The terms as the last save left them; each queued change builds on them. The record
    // can lag behind a save (its refetch reaches the page later), so it only replaces them
    // when it changes while nothing is saving.
    const saved = useRef(record.terms);
    const tail = useRef<Promise<void>>(Promise.resolve());
    const inFlight = useRef(0);
    useEffect(() => {
        if (inFlight.current === 0) saved.current = record.terms;
    }, [record.terms]);
    const terms = queued.reduce((current, change) => change(current), record.terms);

    const saveOne = async (change: TermsChange): Promise<boolean> => {
        const before = saved.current;
        const next = change(before);
        let ran = false;
        let wrote = false;
        let reconnect: string[] = [];
        // Resolves to the terms as written, which the next change builds on: live sync fills
        // in the shared URIs only when a category turns live, so building on the input
        // would drop them.
        const submit = async (submitted: ConsentFlowTerms): Promise<ConsentFlowTerms> => {
            let written = submitted;
            await updateTerms({
                // No expiresAt or oneTime: the brain keeps the grant's current duration.
                terms: submitted,
                shareAllCategories: newlyLiveSynced(before, submitted),
                beforeSubmit: () => guardedAction(() => {}),
                onSubmitted: persisted => {
                    written = persisted;
                },
            });
            return written;
        };
        try {
            await guardedAction(async () => {
                ran = true;
                saved.current = await submit(next);
                wrote = true;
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
                        saved.current = await submit(reverted);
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
            if (!ran) return false;
            if (reconnect.length > 0) {
                presentToast(
                    m['consentFlow.privacyData.hcpReconnect']({
                        app,
                        categories: areaTitlesFor(reconnect).join(', '),
                    }),
                    { type: ToastTypeEnum.Error, hasDismissButton: true }
                );
                return false;
            }
            presentToast(m['appDetail.updated']({ app }), { type: ToastTypeEnum.Success });
            return true;
        } catch (error) {
            // The terms saved but the grant step after them failed: put the terms back so
            // they and the HCP grant agree, and the person can try the change again.
            if (wrote) {
                saved.current = before;
                await submit(before).catch(() => undefined);
            }
            // Cancelling the recipient review is a choice, not a failure: just revert.
            if (error instanceof AudienceReviewCancelled) return false;
            presentToast(m['error.generic'](), {
                type: ToastTypeEnum.Error,
                hasDismissButton: true,
            });
            return false;
        }
    };

    const save = (change: TermsChange): Promise<boolean> => {
        inFlight.current += 1;
        setQueued(current => [...current, change]);
        const run = tail.current
            .then(() => saveOne(change))
            .finally(() => {
                inFlight.current -= 1;
                // The saved terms are refetched before updateTerms resolves, so the record
                // now shows this change; on failure it still shows what was there.
                setQueued(current => current.slice(1));
            });
        tail.current = run.then(
            () => undefined,
            () => undefined
        );
        return run;
    };

    const setDuration = (duration: GrantDuration, held: readonly HeldGrant[]): Promise<boolean> => {
        const run = tail.current.then(async () => {
            try {
                let ran = false;
                await guardedAction(async () => {
                    ran = true;
                    const wallet = await initWallet();
                    if (isOAuthClientContract(details)) {
                        for (const { grantId } of held)
                            await setHcpGrantDuration(wallet, { grantId, duration });
                        return;
                    }
                    // A pick, not a re-issue: the grant then lasts the pick from now. It names
                    // the grant it replaces, so one stopped while this waited stays stopped.
                    const byClient = new Map(held.map(grant => [grant.clientId, grant.grantId]));
                    for (const [client, replaces] of byClient) {
                        await allowHcpFromTerms(wallet, {
                            contractUri: details.uri,
                            client,
                            duration,
                            replaces,
                        });
                    }
                });
                if (!ran) return false;
                presentToast(m['appDetail.updated']({ app }), { type: ToastTypeEnum.Success });
                return true;
            } catch {
                presentToast(m['error.generic'](), {
                    type: ToastTypeEnum.Error,
                    hasDismissButton: true,
                });
                return false;
            } finally {
                // Some agents may have been re-issued before a failure: show what holds now.
                void queryClient.invalidateQueries({ queryKey: ['hcp'] });
            }
        });
        tail.current = run.then(() => undefined);
        return run;
    };

    return { terms, saving: queued.length > 0, save, setDuration };
};
