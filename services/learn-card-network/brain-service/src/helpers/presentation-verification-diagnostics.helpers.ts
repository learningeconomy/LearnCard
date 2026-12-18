/**
 * DIDKit's verification errors may contain a DID URL and other request data. Classify
 * only known SSI messages and never emit those messages themselves. These labels are
 * best effort: a resolver failure can originate at any DID host, not just our database.
 */
export const classifyPresentationFailure = (
    errors: readonly string[]
): 'did_resolution_dependency_failure' | 'invalid_signature' | 'verification_failed' => {
    const resolutionFailure =
        /^Unable to filter proofs: Unable to resolve: (?:HTTP status server error \(5\d\d\b|Error sending HTTP request \()/;
    const invalidSignature = /^Unable to filter proofs: signature error:/;
    if (errors.length > 0 && errors.every(error => resolutionFailure.test(error)))
        return 'did_resolution_dependency_failure';
    if (errors.length > 0 && errors.every(error => invalidSignature.test(error)))
        return 'invalid_signature';
    return 'verification_failed';
};

type Verification = { warnings: string[]; errors: string[]; checks: string[] };

/** Log a fixed category only; keep the caller's verification and exception semantics unchanged. */
export const verifyPresentationWithDiagnostics = async <T extends Verification>(
    verify: () => Promise<T>,
    requestId?: string
): Promise<T> => {
    const log = (category: string) =>
        console.warn(
            JSON.stringify({
                event: 'presentation_verification_failure',
                category,
                ...(requestId && { requestId }),
            })
        );
    let result: T;
    try {
        result = await verify();
    } catch (error) {
        log('verification_exception');
        throw error;
    }
    if (result.warnings.length || result.errors.length || !result.checks.includes('JWS'))
        log(classifyPresentationFailure(result.errors));
    return result;
};
