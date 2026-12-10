import { describe, expect, it, vi } from 'vitest';
import type { VP } from '@learncard/types';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import { verifyClrChildInvitation } from './clrChildInvitation';

const id = `urn:learncard:clr-child:sha256:${'a'.repeat(64)}`;
const learner = 'did:web:example.com:users:learner';
const child = {
    id: 'urn:uuid:child',
    proof: { type: 'proof' },
    credentialSubject: { id: learner },
};
vi.mock('../../clr-renderer/clrChildEndorsementTarget', () => ({
    isClrChildEndorsementTargetId: (value: unknown) =>
        typeof value === 'string' && /^urn:learncard:clr-child:sha256:[a-f0-9]{64}$/.test(value),
    getClrChildEndorsementTarget: async (credential: typeof child, holder: string) =>
        credential.credentialSubject.id === holder
            ? { id, credential, learnerDid: holder }
            : undefined,
}));

const presentation = {
    holder: learner,
    proof: { type: 'proof' },
    verifiableCredential: [child],
    lcClrChildTarget: id,
    lcClrParentTitle: 'Learning record',
} as unknown as VP;
const wallet = (valid = true, validChild = true) =>
    ({
        invoke: {
            verifyPresentation: vi
                .fn()
                .mockResolvedValue({ checks: valid ? ['proof'] : [], errors: [] }),
            verifyCredential: vi
                .fn()
                .mockResolvedValue({ checks: validChild ? ['proof'] : [], errors: [] }),
        },
    }) as unknown as BespokeLearnCard;

describe('child endorsement invitation', () => {
    it('accepts only the authenticated exact target and learner', async () => {
        expect(await verifyClrChildInvitation(wallet(), presentation, id)).toMatchObject({
            id,
            learnerDid: learner,
            parentTitle: 'Learning record',
        });
        expect(
            await verifyClrChildInvitation(
                wallet(),
                presentation,
                `urn:learncard:clr-child:sha256:${'b'.repeat(64)}`
            )
        ).toBeUndefined();
        expect(await verifyClrChildInvitation(wallet(), presentation, undefined)).toBeUndefined();
        expect(
            await verifyClrChildInvitation(
                wallet(),
                { ...presentation, holder: 'did:web:example.com:users:other' },
                id
            )
        ).toBeUndefined();
    });

    it('preserves the verified child when the holder did not supply a parent title', async () => {
        const untitled = { ...presentation, lcClrParentTitle: undefined } as VP;
        const result = await verifyClrChildInvitation(wallet(), untitled, id);
        expect(result).toMatchObject({ id, learnerDid: learner });
        expect(result?.parentTitle).toBeUndefined();
        expect(await verifyClrChildInvitation(wallet(false), untitled, id)).toBeUndefined();
    });

    it('rejects unverified or missing presentation proofs and extra credentials', async () => {
        expect(await verifyClrChildInvitation(wallet(false), presentation, id)).toBeUndefined();
        expect(
            await verifyClrChildInvitation(
                wallet(),
                { ...presentation, proof: undefined } as unknown as VP,
                id
            )
        ).toBeUndefined();
        expect(
            await verifyClrChildInvitation(
                wallet(),
                { ...presentation, verifiableCredential: [child, child] } as unknown as VP,
                id
            )
        ).toBeUndefined();
        expect(
            await verifyClrChildInvitation(wallet(true, false), presentation, id)
        ).toBeUndefined();
        expect(
            await verifyClrChildInvitation(
                wallet(),
                {
                    ...presentation,
                    verifiableCredential: [{ ...child, proof: undefined }],
                } as unknown as VP,
                id
            )
        ).toBeUndefined();
    });
});
