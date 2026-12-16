import {
    LEARNCARD_NETWORK_STAGING_URL,
    LEARNCARD_NETWORK_URL,
} from 'learn-card-base/constants/Networks';

export type ReferralStage = 'local' | 'staging' | 'production';

export const matchesReferralEnvironment = (stage: ReferralStage, networkUrl: string): boolean => {
    const network = networkUrl.replace(/\/$/, '');
    if (stage === 'staging') return network === LEARNCARD_NETWORK_STAGING_URL;
    if (stage === 'production') return network === LEARNCARD_NETWORK_URL;

    try {
        const { protocol, hostname, username, password } = new URL(network);
        return (
            ['http:', 'https:'].includes(protocol) &&
            ['localhost', '127.0.0.1', '[::1]'].includes(hostname) &&
            !username &&
            !password
        );
    } catch {
        return false;
    }
};
