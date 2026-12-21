import type { PersonalEmailSessionProof } from '@learncard/lca-api-plugin';
import { useAuthSessionProvider } from '../../providers/useAuthSessionProvider';

type SessionProvider = {
    getProviderType: () => string;
    getIdToken: () => Promise<string>;
};

const signInRequired = () =>
    Object.assign(new Error('Sign in again to change your email.'), {
        data: { code: 'FORBIDDEN', reason: 'recent_sign_in_required' },
    });

/** A missing current session is a local refusal, not an unprovable SDK mutation. */
export const requirePersonalEmailSession = async (
    auth: SessionProvider | null | undefined
): Promise<PersonalEmailSessionProof> => {
    const provider = auth?.getProviderType();
    if (!auth || (provider !== 'firebase' && provider !== 'keycloak')) throw signInRequired();
    try {
        const idToken = await auth.getIdToken();
        if (!idToken) throw signInRequired();
        return { provider, idToken };
    } catch {
        throw signInRequired();
    }
};

/** Read a token from the current device at mutation time, including after a token refresh. */
export const usePersonalEmailSession = () => {
    const auth = useAuthSessionProvider();
    return () => requirePersonalEmailSession(auth);
};
