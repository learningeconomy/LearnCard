import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { VC } from '@learncard/types';
import type { ClrTranscriptDisplayModel } from 'learn-card-base/helpers/credentials/clr/renderer';
import {
    boundedVerification,
    createClrVerificationSnapshot,
    createUnavailableClrVerificationSnapshot,
    createVerificationBudget,
    hasSignedClrCredentials,
    verifyClrCredentialTree,
} from 'learn-card-base/helpers/credentials/clr/verification';
import type { ClrVerificationSnapshot } from 'learn-card-base/helpers/credentials/clr/verification.types';
import { createClrCertificationCheck, getClrCredentialVerifier } from './verifyClrCredential';

export interface ClrVerificationSession {
    getSnapshot: () => ClrVerificationSnapshot;
    subscribe: (listener: () => void) => () => void;
    update: (snapshot: ClrVerificationSnapshot) => void;
}

const createSession = (initial: ClrVerificationSnapshot): ClrVerificationSession => {
    let snapshot = initial;
    const listeners = new Set<() => void>();
    return {
        getSnapshot: () => snapshot,
        subscribe: listener => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        update: next => {
            snapshot = next;
            listeners.forEach(listener => listener());
        },
    };
};

export const useClrVerification = (
    model: ClrTranscriptDisplayModel,
    supplied?: ClrVerificationSnapshot,
    sharedSession?: ClrVerificationSession,
    certifiedWrapper?: VC
) => {
    const localSession = useMemo(
        () =>
            createSession(
                supplied ?? createClrVerificationSnapshot(model.canonical, !!certifiedWrapper)
            ),
        [model.canonical, certifiedWrapper]
    );
    const session = sharedSession ?? localSession;
    const snapshot = useSyncExternalStore(
        session.subscribe,
        session.getSnapshot,
        session.getSnapshot
    );
    const [pass, setPass] = useState(0);
    const retry = useCallback(() => setPass(value => value + 1), []);

    useEffect(() => {
        if (sharedSession) return;
        if (supplied) {
            localSession.update(supplied);
            return;
        }
        let current = true;
        const budget = createVerificationBudget();
        const initial = createClrVerificationSnapshot(model.canonical, !!certifiedWrapper);
        localSession.update(initial);
        if (!certifiedWrapper && !hasSignedClrCredentials(initial)) {
            localSession.update({ ...initial, complete: true });
            return () => {
                current = false;
                budget.cancel();
            };
        }
        // The verifier uses only public issuer keys, not the learner's account.
        void boundedVerification(getClrCredentialVerifier(), budget)
            .then(verify => {
                if (!current) return;
                return verifyClrCredentialTree(
                    model.canonical,
                    verify,
                    budget,
                    next => {
                        if (current) localSession.update(next);
                    },
                    certifiedWrapper && createClrCertificationCheck(certifiedWrapper)
                );
            })
            .catch(() => {
                if (current)
                    localSession.update(
                        createUnavailableClrVerificationSnapshot(
                            model.canonical,
                            !!certifiedWrapper
                        )
                    );
            });
        return () => {
            current = false;
            budget.cancel();
        };
    }, [model.canonical, supplied, sharedSession, localSession, pass, certifiedWrapper]);

    return { snapshot: sharedSession ? snapshot : (supplied ?? snapshot), retry, session };
};
