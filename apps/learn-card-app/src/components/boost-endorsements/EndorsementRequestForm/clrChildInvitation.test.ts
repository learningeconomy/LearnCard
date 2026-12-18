import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { VC, VP } from '@learncard/types';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import { getClrChildEndorsementTarget } from '../../clr-renderer/clrChildEndorsementTarget';
import { verifyClrChildInvitation } from './clrChildInvitation';

const learner = 'did:web:example.com:users:learner';
const pathQualifiedLearner = 'did:web:pr-123.preview.learncard.ai:brain:users:learner';
const child = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    id: 'urn:uuid:child',
    type: ['VerifiableCredential', 'AchievementCredential'],
    issuer: 'did:web:school.example.test',
    proof: {
        type: 'DataIntegrityProof',
        cryptosuite: 'eddsa-jcs-2022',
        proofPurpose: 'assertionMethod',
        verificationMethod: 'did:web:school.example.test#key',
    },
    credentialSubject: { id: learner },
} satisfies VC;

const invite = (holder: string, credential: VC, targetId: string) =>
    ({
        holder,
        proof: { type: 'proof' },
        verifiableCredential: [credential],
        lcClrChildTarget: targetId,
        lcClrParentTitle: 'Learning record',
    }) as unknown as VP;

let id: string;
let presentation: VP;
beforeAll(async () => {
    id = (await getClrChildEndorsementTarget(child))!.id;
    presentation = invite(learner, child, id);
});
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

    it('routes a key holder only to its verified controller profile', async () => {
        const key = 'did:key:zLearner';
        const keyChild = { ...child, credentialSubject: { id: key } };
        const { id: keyTarget } = (await getClrChildEndorsementTarget(keyChild))!;
        const invitation = {
            ...invite(key, keyChild, keyTarget),
            lcClrLearnerProfile: pathQualifiedLearner,
        };
        const reader = wallet();
        reader.invoke.resolveDid = vi
            .fn()
            .mockResolvedValueOnce({ id: pathQualifiedLearner, controller: key })
            .mockResolvedValueOnce({ id: pathQualifiedLearner, controller: 'did:key:zOther' })
            .mockResolvedValueOnce({
                id: 'did:web:pr-123.preview.learncard.ai:other:users:learner',
                controller: key,
            });
        expect(await verifyClrChildInvitation(reader, invitation, keyTarget)).toMatchObject({
            learnerDid: pathQualifiedLearner,
            credential: keyChild,
        });
        expect(await verifyClrChildInvitation(reader, invitation, keyTarget)).toBeUndefined();
        expect(await verifyClrChildInvitation(reader, invitation, keyTarget)).toBeUndefined();
    });

    it('does not rebind a web holder to a supplied delivery profile', async () => {
        const webChild = { ...child, credentialSubject: { id: pathQualifiedLearner } };
        const { id: webTarget } = (await getClrChildEndorsementTarget(webChild))!;
        const invitation = invite(pathQualifiedLearner, webChild, webTarget);

        expect(await verifyClrChildInvitation(wallet(), invitation, webTarget)).toMatchObject({
            learnerDid: pathQualifiedLearner,
        });
        expect(
            await verifyClrChildInvitation(
                wallet(),
                { ...invitation, lcClrLearnerProfile: learner } as VP,
                webTarget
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
