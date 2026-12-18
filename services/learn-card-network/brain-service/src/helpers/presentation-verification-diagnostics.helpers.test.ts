import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    classifyPresentationFailure,
    verifyPresentationWithDiagnostics,
} from './presentation-verification-diagnostics.helpers';

const unavailable =
    'Unable to filter proofs: Unable to resolve: HTTP status server error (500 Internal Server Error) for url (https://private.example/did.json)';
const unreachable =
    'Unable to filter proofs: Unable to resolve: Error sending HTTP request (https://private.example/did.json): error sending request';
const signature =
    'Unable to filter proofs: signature error: Verification equation was not satisfied';

afterEach(() => vi.restoreAllMocks());

describe('presentation verification diagnostics', () => {
    it.each([
        [[unavailable], 'did_resolution_dependency_failure'],
        [
            [unavailable.replace('500 Internal Server Error', '504 Gateway Timeout')],
            'did_resolution_dependency_failure',
        ],
        [[unreachable], 'did_resolution_dependency_failure'],
        [[signature], 'invalid_signature'],
        [['Unable to filter proofs: Unable to resolve: notFound'], 'verification_failed'],
        [['some new DIDKit error'], 'verification_failed'],
        [[unavailable, signature], 'verification_failed'],
        [[], 'verification_failed'],
    ])('classifies known errors without guessing for %s', (errors, category) => {
        expect(classifyPresentationFailure(errors)).toBe(category);
    });

    it('logs only fixed fields and does not leak verifier data', async () => {
        const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const result = { checks: [], warnings: [], errors: [unavailable] };
        expect(await verifyPresentationWithDiagnostics(async () => result, 'gateway-id')).toBe(
            result
        );
        expect(log).toHaveBeenCalledExactlyOnceWith(
            JSON.stringify({
                event: 'presentation_verification_failure',
                category: 'did_resolution_dependency_failure',
                requestId: 'gateway-id',
            })
        );
        expect(JSON.stringify(log.mock.calls)).not.toContain('private.example');
    });

    it('keeps thrown exception semantics and emits no exception details', async () => {
        const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const secret = new Error('secret token value');
        await expect(
            verifyPresentationWithDiagnostics(async () => {
                throw secret;
            })
        ).rejects.toBe(secret);
        expect(log).toHaveBeenCalledExactlyOnceWith(
            JSON.stringify({
                event: 'presentation_verification_failure',
                category: 'verification_exception',
            })
        );
    });

    it('does not log successful verification', async () => {
        const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
        await verifyPresentationWithDiagnostics(async () => ({
            checks: ['JWS'],
            errors: [],
            warnings: [],
        }));
        expect(log).not.toHaveBeenCalled();
    });
});
