import { describe, expect, it, vi } from 'vitest';
import type { SetClrEndorsementVisibilityInput, VC } from '@learncard/types';
import {
    getClrChildEndorsementTarget,
    getClrEndorsementTargetsForShare,
} from './clrChildEndorsementTarget';
import {
    readSharedClrChildEndorsements,
    readSharedClrEndorsementCounts,
    registerClrEndorsementShare,
    setSharedClrChildEndorsement,
    type ClrEndorsementShareAccess,
} from './clrChildEndorsementSharing';

const learner = 'did:web:network.example.test:users:learner';
const otherLearner = 'did:web:network.example.test:users:other';
const issuer = 'did:web:network.example.test:users:issuer';
const child: VC = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiableCredential', 'AchievementCredential'],
    id: 'urn:uuid:grading-record',
    issuer,
    name: 'Work placement',
    validFrom: '2026-12-01T12:00:00Z',
    credentialSubject: { id: learner },
    proof: {
        type: 'DataIntegrityProof',
        cryptosuite: 'eddsa-jcs-2022',
        proofPurpose: 'assertionMethod',
        verificationMethod: `${issuer}#key`,
        proofValue: 'signed-fixture',
    },
};
const sibling = { ...child, id: 'urn:uuid:training-record' };
const parent = (children: VC[], subject = learner): VC => ({
    ...child,
    type: ['VerifiableCredential', 'ClrCredential'],
    id: 'urn:uuid:learning-record',
    credentialSubject: { id: subject, verifiableCredential: children },
});

const access: ClrEndorsementShareAccess = {
    share: { kind: 'managed', id: 'owned-share', contentVersion: 1 },
    linkSecret: 'immutable-share-secret',
};

const signedEndorsement = (targetId: string, endorser: string): VC => ({
    ...child,
    issuer: endorser,
    type: ['VerifiableCredential', 'EndorsementCredential'],
    credentialSubject: { id: targetId, type: ['EndorsementSubject'] },
    description: `Observed firsthand: ${endorser}`,
});

describe('CLR child endorsement associations', () => {
    it('does not inherit by title, position, learner, or reused ID', async () => {
        const target = await getClrChildEndorsementTarget(child, learner);
        const revised = { ...child, description: 'Updated outcome with the same ID' };
        const other = { ...child, credentialSubject: { id: otherLearner } };
        const snapshot = parent([child, sibling]);
        const before = JSON.stringify(snapshot);
        const registered = await getClrEndorsementTargetsForShare([snapshot], learner);
        expect(target?.credential).toBe(child);
        expect(registered).toHaveLength(2);
        expect(registered).toContain(target?.id);
        expect(
            new Set(await getClrEndorsementTargetsForShare([parent([sibling, child])], learner))
        ).toEqual(new Set(registered));
        expect(
            await getClrEndorsementTargetsForShare([parent([other], otherLearner)], learner)
        ).toEqual([]);
        expect(
            await getClrEndorsementTargetsForShare([parent([child], otherLearner)], otherLearner)
        ).toEqual([]);
        expect((await getClrChildEndorsementTarget(other))?.id).not.toBe(target?.id);
        expect((await getClrChildEndorsementTarget(revised))?.id).not.toBe(target?.id);
        expect(JSON.stringify(snapshot)).toBe(before);
    });

    it('does not create a target for an ID-less or unsigned item or a parent CLR', async () => {
        for (const credential of [
            { ...child, id: undefined },
            { ...child, proof: undefined },
            { ...child, credentialSubject: [{ id: learner }, { id: otherLearner }] },
            parent([child]),
        ]) {
            expect(await getClrChildEndorsementTarget(credential)).toBeUndefined();
        }
        expect(
            await getClrEndorsementTargetsForShare(
                [
                    {
                        ...parent([]),
                        credentialSubject: { id: learner, achievement: [{ id: 'urn:def' }] },
                    },
                ],
                learner
            )
        ).toEqual([]);
    });

    it('uses a refreshed receipt without forwarding the passcode for counts or details', async () => {
        const getAccessToken = vi.fn().mockResolvedValue('receipt');
        const protectedAccess = { ...access, passcode: 'private-passcode', getAccessToken };
        const counts = vi.fn().mockResolvedValue([]);
        const read = vi.fn().mockResolvedValue([]);
        const target = (await getClrChildEndorsementTarget(child))!;
        await readSharedClrEndorsementCounts(
            { invoke: { getVisibleClrEndorsementCounts: counts } },
            [target.id],
            protectedAccess
        );
        await readSharedClrChildEndorsements(
            { invoke: { getVisibleClrEndorsements: read, verifyEndorsement: vi.fn() } },
            target,
            protectedAccess
        );
        for (const request of [counts.mock.calls[0][0], read.mock.calls[0][0]]) {
            expect(request.accessToken).toBe('receipt');
            expect(request).not.toHaveProperty('passcode');
        }
        expect(getAccessToken).toHaveBeenCalledTimes(2);
    });

    it.each(['counts', 'details'] as const)(
        'renews a rejected receipt once for %s without sending the passcode',
        async kind => {
            const unauthorized = { data: { code: 'UNAUTHORIZED' } };
            const getAccessToken = vi
                .fn()
                .mockResolvedValueOnce('old')
                .mockResolvedValueOnce('new');
            const read = vi.fn().mockRejectedValueOnce(unauthorized).mockResolvedValueOnce([]);
            const target = (await getClrChildEndorsementTarget(child))!;
            const protectedAccess = { ...access, passcode: 'private-passcode', getAccessToken };
            if (kind === 'counts') {
                await readSharedClrEndorsementCounts(
                    { invoke: { getVisibleClrEndorsementCounts: read } },
                    [target.id],
                    protectedAccess
                );
            } else {
                await readSharedClrChildEndorsements(
                    { invoke: { getVisibleClrEndorsements: read, verifyEndorsement: vi.fn() } },
                    target,
                    protectedAccess
                );
            }
            expect(getAccessToken.mock.calls).toEqual([[], ['old']]);
            expect(read).toHaveBeenCalledTimes(2);
            expect(read.mock.calls.map(([request]) => request.accessToken)).toEqual(['old', 'new']);
            for (const [request] of read.mock.calls) {
                expect(request).not.toHaveProperty('passcode');
                expect(request.share).toEqual(access.share);
            }
        }
    );

    it.each(['counts', 'details'] as const)(
        'propagates errors and bounds receipt renewal for %s',
        async kind => {
            const target = (await getClrChildEndorsementTarget(child))!;
            const run = (
                read: ReturnType<typeof vi.fn>,
                getAccessToken: ReturnType<typeof vi.fn>
            ) => {
                const protectedAccess = { ...access, passcode: 'private-passcode', getAccessToken };
                return kind === 'counts'
                    ? readSharedClrEndorsementCounts(
                          { invoke: { getVisibleClrEndorsementCounts: read } },
                          [target.id],
                          protectedAccess
                      )
                    : readSharedClrChildEndorsements(
                          {
                              invoke: {
                                  getVisibleClrEndorsements: read,
                                  verifyEndorsement: vi.fn(),
                              },
                          },
                          target,
                          protectedAccess
                      );
            };
            const unauthorized = { data: { code: 'UNAUTHORIZED' } };
            const other = { data: { code: 'INTERNAL_SERVER_ERROR' } };
            const readOther = vi.fn().mockRejectedValue(other);
            const tokenOther = vi.fn().mockResolvedValue('old');
            await expect(run(readOther, tokenOther)).rejects.toBe(other);
            expect(readOther).toHaveBeenCalledTimes(1);
            expect(tokenOther).toHaveBeenCalledTimes(1);

            const readRejected = vi.fn().mockRejectedValue(unauthorized);
            const tokenRejected = vi.fn().mockResolvedValueOnce('old').mockResolvedValueOnce('new');
            await expect(run(readRejected, tokenRejected)).rejects.toBe(unauthorized);
            expect(readRejected).toHaveBeenCalledTimes(2);
            expect(tokenRejected).toHaveBeenCalledTimes(2);

            const refreshError = new Error('share changed');
            const readRefresh = vi.fn().mockRejectedValue(unauthorized);
            const tokenRefresh = vi
                .fn()
                .mockResolvedValueOnce('old')
                .mockRejectedValueOnce(refreshError);
            await expect(run(readRefresh, tokenRefresh)).rejects.toBe(refreshError);
            expect(readRefresh).toHaveBeenCalledTimes(1);

            const readNoToken = vi.fn().mockRejectedValue(unauthorized);
            const tokenMissing = vi.fn().mockResolvedValue(undefined);
            await expect(run(readNoToken, tokenMissing)).rejects.toBe(unauthorized);
            expect(readNoToken).toHaveBeenCalledTimes(1);
            expect(readNoToken.mock.calls[0][0].passcode).toBe('private-passcode');
            expect(tokenMissing).toHaveBeenCalledTimes(1);
        }
    );

    it('registers only the first 250 distinct targets in share order', async () => {
        const children = Array.from({ length: 251 }, (_, index) => ({
            ...child,
            id: `urn:uuid:item-${index}`,
        }));
        const expected = await getClrEndorsementTargetsForShare([parent(children)], learner);
        const register = vi.fn(async () => ({ ok: true as const }));
        await registerClrEndorsementShare(
            { registerClrEndorsementShare: register },
            access,
            [parent(children)],
            learner
        );
        expect(expected).toHaveLength(251);
        expect(register).toHaveBeenCalledWith(
            expect.objectContaining({ targetIds: expected.slice(0, 250) })
        );
    });

    it('reopens the same share with only currently visible endorsements of the selected signed item', async () => {
        const first = (await getClrChildEndorsementTarget(child))!;
        const second = (await getClrChildEndorsementTarget(sibling))!;
        const projections = new Map<string, string>();
        const register = vi.fn(async () => ({ ok: true as const }));
        const write = vi.fn(async (input: SetClrEndorsementVisibilityInput) => {
            if (input.ciphertext === null) projections.delete(input.targetId);
            else projections.set(input.targetId, input.ciphertext);
            return { ok: true as const };
        });
        const read = vi.fn(async ({ targetId }: { targetId: string }) =>
            [...projections.values()].filter(ciphertext => ciphertext === projections.get(targetId))
        );
        const wallet = {
            invoke: {
                getVisibleClrEndorsements: read,
                verifyEndorsement: vi.fn(async () => ({
                    errors: [],
                    checks: ['proof'],
                    warnings: [],
                })),
            },
        };
        await registerClrEndorsementShare(
            { registerClrEndorsementShare: register },
            access,
            [parent([sibling, child])],
            learner
        );
        expect(register).toHaveBeenCalledWith({
            share: access.share,
            capability: expect.stringMatching(/^[0-9a-f]{64}$/),
            targetIds: [second.id, first.id],
        });
        const supervisor = signedEndorsement(
            first.id,
            'did:web:network.example.test:users:supervisor'
        );
        const instructor = signedEndorsement(
            second.id,
            'did:web:network.example.test:users:instructor'
        );
        const relationship = { label: 'Supervisor', type: 'other' };
        const set = { setClrEndorsementVisibility: write };
        await setSharedClrChildEndorsement(set, first, 'supervisor-endorsement', {
            endorsement: supervisor,
            relationship,
        });
        await setSharedClrChildEndorsement(set, second, 'instructor-endorsement', {
            endorsement: instructor,
        });
        expect(await readSharedClrChildEndorsements(wallet, first, access)).toEqual([
            { endorsement: supervisor, relationship },
        ]);
        await expect(
            setSharedClrChildEndorsement(set, first, 'wrong', { endorsement: instructor })
        ).rejects.toThrow('does not match');
        const revised = (await getClrChildEndorsementTarget({ ...child, name: 'Revised' }))!;
        expect(await readSharedClrChildEndorsements(wallet, revised, access)).toEqual([]);
        await setSharedClrChildEndorsement(set, first, 'supervisor-endorsement', null);
        expect(await readSharedClrChildEndorsements(wallet, first, access)).toEqual([]);
        expect(await readSharedClrChildEndorsements(wallet, second, access)).toEqual([
            { endorsement: instructor },
        ]);
    });
});
