import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { neogma } from '@instance';
import {
    getOwnedClrEndorsementVisibility,
    getVisibleClrEndorsementCounts,
    getVisibleClrEndorsements,
    registerClrEndorsementShare,
    setClrEndorsementVisibility,
} from '../src/accesslayer/clr-child-endorsements';

const owner = `clr-owner-${randomUUID()}`;
const other = `clr-owner-${randomUUID()}`;
const targetId = `urn:learncard:clr-child:sha256:${'a'.repeat(64)}`;
const otherTarget = `urn:learncard:clr-child:sha256:${'b'.repeat(64)}`;
const share = { kind: 'legacy' as const, id: `presentation:${randomUUID()}` };
const capability = 'c'.repeat(64);

beforeAll(async () => {
    await neogma.queryRunner.run(
        'CREATE (:Profile {profileId:$owner}), (:Profile {profileId:$other})',
        { owner, other }
    );
});
afterAll(async () => {
    await neogma.queryRunner.run(
        'MATCH (n) WHERE n.owner IN [$owner, $other] OR n.profileId IN [$owner, $other] DETACH DELETE n',
        { owner, other }
    );
    await neogma.queryRunner.getDriver().close();
});

describe('CLR endorsement grants', () => {
    it('isolates owners, capabilities, revisions and targets and removes hidden entries immediately', async () => {
        const input = { share, capability, targetIds: [targetId] };
        expect(await registerClrEndorsementShare(owner, input)).toBe(true);
        expect(
            await registerClrEndorsementShare(other, { ...input, targetIds: [otherTarget] })
        ).toBe(false);
        await setClrEndorsementVisibility(owner, {
            targetId,
            endorsementId: 'endorsement-1',
            ciphertext: 'opaque',
        });
        await setClrEndorsementVisibility(other, {
            targetId,
            endorsementId: 'endorsement-2',
            ciphertext: 'foreign',
        });
        expect(await getVisibleClrEndorsements(share, capability, targetId)).toEqual(['opaque']);
        expect(await getVisibleClrEndorsements(share, 'd'.repeat(64), targetId)).toEqual([]);
        expect(await getVisibleClrEndorsements(share, capability, otherTarget)).toEqual([]);
        expect(await getVisibleClrEndorsements(share, capability, targetId, other)).toEqual([]);
        expect(await getOwnedClrEndorsementVisibility(owner, targetId)).toEqual(['endorsement-1']);
        expect(
            await registerClrEndorsementShare(owner, { ...input, targetIds: [otherTarget] })
        ).toBe(true);
        expect(await getVisibleClrEndorsements(share, capability, targetId)).toEqual([]);
        await registerClrEndorsementShare(owner, input);
        await setClrEndorsementVisibility(owner, {
            targetId,
            endorsementId: 'endorsement-1',
            ciphertext: null,
        });
        expect(await getVisibleClrEndorsements(share, capability, targetId)).toEqual([]);
        expect(await getOwnedClrEndorsementVisibility(owner, targetId)).toEqual([]);
        const managed = { kind: 'managed' as const, id: randomUUID(), contentVersion: 1 };
        await registerClrEndorsementShare(owner, {
            share: managed,
            capability,
            targetIds: [targetId],
        });
        await setClrEndorsementVisibility(owner, {
            targetId,
            endorsementId: 'endorsement-1',
            ciphertext: 'opaque',
        });
        expect(
            await getVisibleClrEndorsements(
                { ...managed, contentVersion: 2 },
                capability,
                targetId,
                owner
            )
        ).toEqual([]);
    });

    it('counts only requested, granted and published endorsements for the exact owner and revision', async () => {
        const managed = { kind: 'managed' as const, id: randomUUID(), contentVersion: 1 };
        const allowed = `urn:learncard:clr-child:sha256:${'e'.repeat(64)}`;
        const excluded = `urn:learncard:clr-child:sha256:${'f'.repeat(64)}`;
        const requested = [allowed, excluded];
        await registerClrEndorsementShare(owner, {
            share: managed,
            capability,
            targetIds: [allowed],
        });
        await setClrEndorsementVisibility(owner, {
            targetId: allowed,
            endorsementId: 'first',
            ciphertext: 'one',
        });
        await setClrEndorsementVisibility(owner, {
            targetId: allowed,
            endorsementId: 'second',
            ciphertext: 'two',
        });
        await setClrEndorsementVisibility(owner, {
            targetId: excluded,
            endorsementId: 'ungranted',
            ciphertext: 'three',
        });
        await setClrEndorsementVisibility(other, {
            targetId: allowed,
            endorsementId: 'foreign',
            ciphertext: 'other',
        });

        await expect(
            getVisibleClrEndorsementCounts(managed, capability, requested, owner)
        ).resolves.toEqual([{ targetId: allowed, count: 2 }]);
        await expect(
            getVisibleClrEndorsementCounts(managed, capability, [excluded], owner)
        ).resolves.toEqual([]);
        await expect(
            getVisibleClrEndorsementCounts(managed, capability, requested, other)
        ).resolves.toEqual([]);
        await expect(
            getVisibleClrEndorsementCounts(managed, 'd'.repeat(64), requested, owner)
        ).resolves.toEqual([]);
        await expect(
            getVisibleClrEndorsementCounts(
                { ...managed, contentVersion: 2 },
                capability,
                requested,
                owner
            )
        ).resolves.toEqual([]);
        await setClrEndorsementVisibility(owner, {
            targetId: allowed,
            endorsementId: 'first',
            ciphertext: null,
        });
        await expect(
            getVisibleClrEndorsementCounts(managed, capability, requested, owner)
        ).resolves.toEqual([{ targetId: allowed, count: 1 }]);
    });
});
