import { describe, expect, it } from 'vitest';

import { mapCredential } from './mapping';
import { badge } from './test-fixtures';

const ISSUER_DID = 'did:web:issuer.example';

const statementOf = (credential: unknown): string | undefined => {
    const mapped = mapCredential(credential);
    return mapped.kind === 'mapped' ? mapped.statement : undefined;
};

describe('mapCredential issuer wording', () => {
    it('leaves out "from …" when the issuer is only a raw DID string', () => {
        expect(statementOf(badge({ issuer: ISSUER_DID }))).toBe(
            'Earned "Intro to Python" (Course), Mar 2025. Completed a 10-week Python course.'
        );
    });

    it('leaves out "from …" when the issuer object has a DID but no display name', () => {
        expect(statementOf(badge({ issuer: { id: ISSUER_DID } }))).toBe(
            'Earned "Intro to Python" (Course), Mar 2025. Completed a 10-week Python course.'
        );
    });

    it('leaves out the date separator cleanly when a raw-DID issuer has no date', () => {
        expect(statementOf(badge({ issuer: ISSUER_DID, validFrom: undefined }))).toBe(
            'Earned "Intro to Python" (Course). Completed a 10-week Python course.'
        );
    });

    it('keeps "from <name>" when the issuer has a display name', () => {
        expect(statementOf(badge())).toBe(
            'Earned "Intro to Python" (Course) from Example School, Mar 2025. Completed a 10-week Python course.'
        );
    });

    it('keeps "from …" for an issuer without a display name that is not a DID', () => {
        expect(statementOf(badge({ issuer: 'https://issuer.example' }))).toBe(
            'Earned "Intro to Python" (Course) from https://issuer.example, Mar 2025. Completed a 10-week Python course.'
        );
    });
});
