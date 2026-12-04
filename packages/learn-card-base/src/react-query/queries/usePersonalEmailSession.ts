import { useAuthSessionProvider } from '../../providers/useAuthSessionProvider';

/** Read a token from the current device at mutation time, including after a token refresh. */
export const usePersonalEmailSession = () => {
    const auth = useAuthSessionProvider();
    return async () => {
        const provider = auth?.getProviderType();
        if (!auth || (provider !== 'firebase' && provider !== 'keycloak')) return undefined;
        try {
            return { provider, idToken: await auth.getIdToken() } as const;
        } catch {
            return undefined;
        }
    };
};
