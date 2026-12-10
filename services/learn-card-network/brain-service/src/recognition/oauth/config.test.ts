import { describe, expect, it } from 'vitest';

import { validateRecognitionOAuthUrls } from './config';

const urls = {
    issuerUrl: 'https://brain.example/recognition/oauth',
    resourceUrl: 'https://recognition.example/',
    consentUrl: 'https://learncard.example/recognition/connect',
};

describe('Recognition OAuth URL policy', () => {
    it.each([
        'http://localhost:5173/recognition/connect',
        'http://127.0.0.1:5173/recognition/connect',
    ])('allows %s only for explicitly enabled local consent', consentUrl => {
        expect(() => validateRecognitionOAuthUrls({ ...urls, consentUrl })).toThrow(
            'Set a plain HTTPS URL for Recognition consent'
        );
        expect(
            validateRecognitionOAuthUrls({ ...urls, consentUrl, allowLoopbackConsent: true })
        ).toEqual({ ...urls, consentUrl });
    });

    it.each([
        'http://learncard.example/recognition/connect',
        'http://127.1:5173/recognition/connect',
        'http://[::1]:5173/recognition/connect',
        'http://user@localhost:5173/recognition/connect',
        'http://localhost:5173/recognition/connect?request=example',
        'http://localhost:5173/recognition/connect#fragment',
        'http://localhost:5173/unrelated',
    ])('rejects %s even with loopback consent enabled', consentUrl => {
        expect(() =>
            validateRecognitionOAuthUrls({ ...urls, consentUrl, allowLoopbackConsent: true })
        ).toThrow();
    });

    it('keeps the issuer and the resource on HTTPS', () => {
        const local = { ...urls, allowLoopbackConsent: true };
        expect(() =>
            validateRecognitionOAuthUrls({
                ...local,
                issuerUrl: 'http://localhost:5173/recognition/oauth',
            })
        ).toThrow('Set a plain HTTPS URL for Recognition issuer');
        expect(() =>
            validateRecognitionOAuthUrls({ ...local, resourceUrl: 'http://127.0.0.1:5173/' })
        ).toThrow('Set a plain HTTPS URL for Recognition resource');
    });
});
