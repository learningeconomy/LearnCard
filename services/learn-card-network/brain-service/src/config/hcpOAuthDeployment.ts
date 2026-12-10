/**
 * LC-2464: the HCP OAuth AS is off unless `HCP_OAUTH_DEPLOYMENT` names a deployment here.
 * Only the official deploy sets it (deploy.yml, via the service matrix), so dev, Docker and
 * self-hosted runs of the same stage never pick up LEF's issuer or KMS key. serverless.yml
 * `custom.hcpAuthDomains` maps the hosts under the same key.
 */
export const HCP_OAUTH_DEPLOYMENTS: Record<
    string,
    { readonly stageKey: string; readonly config: Readonly<Record<string, string>> }
> = {
    // Official LearnCard staging: brain stage `dev`, default tenant.
    'learncard-staging': {
        stageKey: 'dev',
        config: {
            HCP_OAUTH_KMS_KEY_ID: 'alias/lcn-brain-service-dev-hcp-oauth-signing',
            HCP_OAUTH_TENANTS: JSON.stringify([
                {
                    host: 'auth.staging.network.learncard.com',
                    issuer: 'https://auth.staging.network.learncard.com',
                    consentOrigin: 'https://staging.learncard.ai',
                },
            ]),
        },
    },
};

/** Layer the named deployment onto its stage. Unset is a no-op; an unknown name throws. */
export const withHcpOAuthDeployment = <Stages extends Record<string, Record<string, string>>>(
    stages: Stages,
    deployment: string | undefined
): Stages => {
    if (!deployment) return stages;
    const entry = HCP_OAUTH_DEPLOYMENTS[deployment];
    if (!entry)
        throw new Error(
            `Unknown HCP_OAUTH_DEPLOYMENT "${deployment}" (known: ${Object.keys(
                HCP_OAUTH_DEPLOYMENTS
            ).join(', ')})`
        );
    return { ...stages, [entry.stageKey]: { ...stages[entry.stageKey], ...entry.config } };
};
