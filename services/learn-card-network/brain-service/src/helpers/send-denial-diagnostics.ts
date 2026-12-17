import { environment } from '@environment';

/** Low-cardinality, allowlisted diagnostics for failed send authorization. */
export type SendDenialReason =
    | 'missing_bearer'
    | 'authentication_failed'
    | 'invalid_presentation'
    | 'invalid_challenge'
    | 'missing_profile'
    | 'missing_scope'
    | 'delegate_denied'
    | 'act_as_denied'
    | 'template_permission_denied'
    | 'template_draft'
    | 'context_error';

const safeIdentifier = (value: unknown): string | undefined =>
    typeof value === 'string' && /^[a-zA-Z0-9_.=-]{1,128}$/.test(value) ? value : undefined;

/** Never accepts a request, credential, raw error, or arbitrary metadata. */
export const logSendDenial = (params: {
    reason: SendDenialReason;
    status?: 400 | 401 | 403 | 404;
    requestId?: string;
    profileId?: string;
}): void => {
    const requestId = safeIdentifier(params.requestId);
    const profileId = safeIdentifier(params.profileId);
    const stage = ['production', 'staging', 'dev'].includes(environment.LAMBDA_STAGE ?? '')
        ? environment.LAMBDA_STAGE!
        : 'other';
    console.info(
        JSON.stringify({
            _aws: {
                Timestamp: Date.now(),
                CloudWatchMetrics: [
                    {
                        Namespace: 'LearnCard/BrainApi',
                        Dimensions: [['stage', 'operation', 'reason']],
                        Metrics: [{ Name: 'Denials', Unit: 'Count' }],
                    },
                ],
            },
            Denials: 1,
            stage,
            event: 'send_denied',
            operation: 'boost.send',
            reason: params.reason,
            ...(params.status !== undefined && { status: params.status }),
            ...(requestId && { requestId }),
            ...(profileId && { profileId }),
        })
    );
};
