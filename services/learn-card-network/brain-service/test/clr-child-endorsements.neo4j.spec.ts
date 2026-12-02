import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { neogma } from '@instance';
import {
    getOwnedClrEndorsementVisibility,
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
});
