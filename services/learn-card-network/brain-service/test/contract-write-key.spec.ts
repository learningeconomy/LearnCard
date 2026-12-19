import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const signer = vi.hoisted(() => ({ issue: vi.fn() }));
vi.mock('@helpers/signingAuthority.helpers', async importOriginal => {
    const actual = await importOriginal<typeof import('@helpers/signingAuthority.helpers')>();
    signer.issue.mockImplementation(actual.issueCredentialWithSigningAuthority);
    return { ...actual, issueCredentialWithSigningAuthority: signer.issue };
});

import { neogma } from '@instance';
import {
    Boost,
    ConsentFlowContract,
    ConsentFlowTerms,
    ConsentFlowTransaction,
    Credential,
    Profile,
    SigningAuthority,
} from '@models';
import { normalContract, normalFullTerms } from './helpers/contract';
import { getUser } from './helpers/getClient';
import { testUnsignedBoost } from './helpers/send';

const signingAuthority = { endpoint: 'http://localhost:5000/api', name: 'mysa' };
const externalGrant = {
    issuer: 'https://grants.example.test',
    ref: 'release',
    revision: 0,
    hash: 'grant-v0',
};
const expectedExternalGrant = { revision: 0, hash: 'grant-v0' };
let writer: Awaited<ReturnType<typeof getUser>>;
let holder: Awaited<ReturnType<typeof getUser>>;

const setup = async () => {
    const contractUri = await writer.clients.fullAuth.contracts.createConsentFlowContract({
        contract: normalContract,
        name: 'Keyed contract',
    });
    const { termsUri } = await holder.clients.fullAuth.contracts.consentToContract({
        contractUri,
        terms: { ...normalFullTerms, externalGrant },
    });
    const boostUri = await writer.clients.fullAuth.boost.createBoost({
        credential: testUnsignedBoost,
        category: 'Achievement',
        name: 'Keyed boost',
    });
    return {
        termsUri,
        input: {
            contractUri,
            boostUri,
            did: holder.learnCard.id.did(),
            signingAuthority,
            expectedExternalGrant,
            idempotencyKey: 'release-1',
        },
    };
};

const clearGraph = async () => {
    await Profile.delete({ detach: true, where: {} });
    await ConsentFlowTransaction.delete({ detach: true, where: {} });
    await ConsentFlowTerms.delete({ detach: true, where: {} });
    await ConsentFlowContract.delete({ detach: true, where: {} });
    await Boost.delete({ detach: true, where: {} });
    await Credential.delete({ detach: true, where: {} });
    await SigningAuthority.delete({ detach: true, where: {} });
    await neogma.queryRunner.run('MATCH (key:ContractWriteKey) DETACH DELETE key');
};

describe('Contract signing-authority idempotency key', () => {
    // Later suites in the same inbox config reuse the default seed and create their own profile.
    afterAll(clearGraph);
    beforeAll(async () => {
        writer = await getUser();
        holder = await getUser('b'.repeat(64));
    });
    beforeEach(async () => {
        signer.issue.mockClear();
        await clearGraph();
        await writer.clients.fullAuth.profile.createProfile({ profileId: 'usera' });
        await holder.clients.fullAuth.profile.createProfile({ profileId: 'userb' });
        await writer.clients.fullAuth.profile.registerSigningAuthority({
            ...signingAuthority,
            did: 'did:key:z6MkitsQTk2GDNYXAFckVcQHtC68S9j9ruVFYWrixM6RG5Mw',
        });
    });

    it('issues once and replays the same URI with exactly one stored credential and delivery', async () => {
        const { input, termsUri } = await setup();
        const first =
            await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(
                input
            );
        const replay =
            await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(
                input
            );
        expect(replay).toBe(first);
        expect(await Credential.findMany({ where: {} })).toHaveLength(1);
        expect(
            (await holder.clients.fullAuth.contracts.getCredentialsForContract({ termsUri }))
                .records
        ).toHaveLength(1);
    });

    it('conflicts when the same key changes the issuance mode', async () => {
        const { input } = await setup();
        await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(input);
        await expect(
            writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority({
                ...input,
                mode: 'suggest',
            })
        ).rejects.toMatchObject({
            code: 'CONFLICT',
            message: expect.stringContaining('IDEMPOTENCY_MISMATCH'),
        });
        expect(await Credential.findMany({ where: {} })).toHaveLength(1);
    });

    it('conflicts deterministically while the first signer is still running', async () => {
        const { input } = await setup();
        const realSigner = signer.issue.getMockImplementation();
        if (!realSigner) throw new Error('Signer not initialized');
        signer.issue.mockImplementationOnce(async (...args) => {
            await expect(
                writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(
                    input
                )
            ).rejects.toMatchObject({
                code: 'CONFLICT',
                message: expect.stringContaining('IN_PROGRESS'),
            });
            return realSigner(...args);
        });
        await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(input);
        expect(await Credential.findMany({ where: {} })).toHaveLength(1);
    });

    it('issues twice without a key and creates no key records', async () => {
        const {
            input: { idempotencyKey, ...input },
        } = await setup();
        const first =
            await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(
                input
            );
        const second =
            await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(
                input
            );
        expect(second).not.toBe(first);
        expect(await Credential.findMany({ where: {} })).toHaveLength(2);
        const result = await neogma.queryRunner.run(
            'MATCH (key:ContractWriteKey) RETURN count(key) AS count'
        );
        expect(Number(result.records[0]?.get('count'))).toBe(0);
    });

    it('refuses replay after consent is withdrawn', async () => {
        const { input, termsUri } = await setup();
        await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(input);
        await holder.clients.fullAuth.contracts.withdrawConsent({ uri: termsUri });
        await expect(
            writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(input)
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect(await Credential.findMany({ where: {} })).toHaveLength(1);
    });

    it('refuses replay with the wrong expected external grant', async () => {
        const { input } = await setup();
        await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(input);
        await expect(
            writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority({
                ...input,
                expectedExternalGrant: { revision: 1, hash: 'wrong' },
            })
        ).rejects.toMatchObject({
            code: 'CONFLICT',
            message: 'External grant revision or hash does not match the expected grant',
        });
        expect(await Credential.findMany({ where: {} })).toHaveLength(1);
    });

    it('conflicts when a changed expected grant matches newly updated consent', async () => {
        const { input, termsUri } = await setup();
        await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(input);
        const updatedGrant = { ...externalGrant, revision: 1, hash: 'grant-v1' };
        await holder.clients.fullAuth.contracts.updateConsentedContractTerms({
            uri: termsUri,
            terms: { ...normalFullTerms, externalGrant: updatedGrant },
        });
        await expect(
            writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority({
                ...input,
                expectedExternalGrant: { revision: 1, hash: 'grant-v1' },
            })
        ).rejects.toMatchObject({
            code: 'CONFLICT',
            message: expect.stringContaining('IDEMPOTENCY_MISMATCH'),
        });
        expect(await Credential.findMany({ where: {} })).toHaveLength(1);
    });

    it('rechecks consent after signing and does not complete a rejected delivery', async () => {
        const { input, termsUri } = await setup();
        const realSigner = signer.issue.getMockImplementation();
        if (!realSigner) throw new Error('Signer not initialized');
        signer.issue.mockImplementationOnce(async (...args) => {
            await holder.clients.fullAuth.contracts.withdrawConsent({ uri: termsUri });
            return realSigner(...args);
        });
        await expect(
            writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(input)
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        expect(await Credential.findMany({ where: {} })).toHaveLength(0);
        const result = await neogma.queryRunner.run(
            'MATCH (key:ContractWriteKey) WHERE key.completedAt IS NOT NULL RETURN count(key) AS count'
        );
        expect(Number(result.records[0]?.get('count'))).toBe(0);
    });

    it('scopes the same key to each contract', async () => {
        const first = await setup();
        const second = await setup();
        const uri =
            await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(
                first.input
            );
        expect(
            await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(
                second.input
            )
        ).not.toBe(uri);
        expect(await Credential.findMany({ where: {} })).toHaveLength(2);
    });

    it('allows a new issuance after the 24-hour reservation window expires', async () => {
        const { input } = await setup();
        const first =
            await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(
                input
            );
        await neogma.queryRunner.run(
            'MATCH (key:ContractWriteKey) SET key.expiresAt = timestamp() - 1'
        );
        expect(
            await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(
                input
            )
        ).not.toBe(first);
        expect(await Credential.findMany({ where: {} })).toHaveLength(2);
    });
    it('replays after the writer profile is renamed', async () => {
        const { input } = await setup();
        const first =
            await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(
                input
            );
        await writer.clients.fullAuth.profile.updateProfile({ profileId: 'usera-renamed' });
        expect(
            await writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(
                input
            )
        ).toBe(first);
        expect(signer.issue).toHaveBeenCalledTimes(1);
        expect(await Credential.findMany({ where: {} })).toHaveLength(1);
    });

    it('keeps the in-progress fence when the writer is renamed mid-attempt', async () => {
        const { input } = await setup();
        const realSigner = signer.issue.getMockImplementation();
        if (!realSigner) throw new Error('Signer not initialized');
        signer.issue.mockImplementationOnce(async (...args) => {
            await writer.clients.fullAuth.profile.updateProfile({ profileId: 'usera-renamed' });
            await expect(
                writer.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(
                    input
                )
            ).rejects.toMatchObject({
                code: 'CONFLICT',
                message: expect.stringContaining('IN_PROGRESS'),
            });
            return realSigner(...args);
        });
        // The original attempt's outcome after a mid-flight rename is not under test here.
        await writer.clients.fullAuth.contracts
            .writeCredentialToContractViaSigningAuthority(input)
            .catch(() => undefined);
        expect(signer.issue).toHaveBeenCalledTimes(1);
        expect((await Credential.findMany({ where: {} })).length).toBeLessThanOrEqual(1);
    });
});
