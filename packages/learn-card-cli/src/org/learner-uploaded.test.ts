import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runOrgApply } from '../org';
import { out } from '../out';
import { parseEnv } from '../project';

const { connect, connectAsDidWeb } = vi.hoisted(() => ({
    connect: vi.fn(),
    connectAsDidWeb: vi.fn(),
}));
vi.mock('../project', async importOriginal => ({
    ...(await importOriginal<typeof import('../project')>()),
    connect,
    connectAsDidWeb,
}));

const sample = path.resolve(__dirname, '../../examples/learner-uploaded-referral.yaml');
const recipientId = 'example-referrer';
const recipientDid = 'did:web:example.org:example-referrer';
const contractUri = 'lc:network:localhost:contract:example';
const empty = { personal: {}, credentials: { categories: {} } };

describe('org apply with learner-uploaded outcomes', () => {
    let directory: string;
    beforeEach(async () => {
        directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-uploaded-referral-'));
        vi.spyOn(out, 'log').mockImplementation(() => {});
    });
    afterEach(async () => {
        await fs.rm(directory, { recursive: true, force: true });
        vi.restoreAllMocks();
        vi.clearAllMocks();
        out.result = {};
    });

    const setup = () => {
        const invoke = {
            getProfile: vi.fn().mockResolvedValue({ displayName: 'Example Program' }),
            getRegisteredSigningAuthorities: vi.fn().mockResolvedValue([
                {
                    signingAuthority: { endpoint: 'https://signer.example' },
                    relationship: { name: 'example-signer', isPrimary: true },
                },
            ]),
            getContracts: vi.fn().mockResolvedValue({ records: [], hasMore: false }),
            getManagedServiceProfiles: vi.fn().mockResolvedValue({ records: [], hasMore: false }),
            createManagedServiceProfile: vi.fn().mockResolvedValue(recipientDid),
            createReadableDeliveryRecipient: vi.fn().mockResolvedValue({
                profileId: recipientId,
                enabled: true,
                disclosureVersion: '2',
            }),
            createContract: vi.fn().mockResolvedValue(contractUri),
        };
        connect.mockResolvedValue({
            id: { did: () => 'did:web:example.org:example-program' },
            invoke,
        });
        const recipient = {
            getIntegrations: vi.fn().mockResolvedValue({ records: [], hasMore: false }),
            getAuthGrants: vi.fn().mockResolvedValue([]),
            addAuthGrant: vi.fn().mockResolvedValue('example-grant'),
            getAPITokenForAuthGrant: vi.fn().mockResolvedValue('synthetic-token'),
        };
        connectAsDidWeb.mockResolvedValue({ invoke: recipient });
        const file = path.join(directory, 'handoff.env');
        const apply = (dryRun = false) =>
            runOrgApply(sample, {
                network: 'local',
                cwd: directory,
                yes: true,
                dryRun,
                secretsOut: file,
            });
        return { invoke, recipient, apply, file };
    };

    it.each([true, false])('previews delivery without a write (new issuer: %s)', async fresh => {
        const { invoke, recipient, apply } = setup();
        if (fresh) invoke.getProfile.mockResolvedValue(undefined);
        await apply(true);
        expect(out.result.changes).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    resource: 'referralContract',
                    detail: expect.stringContaining('learner-selected uploads'),
                }),
                expect.objectContaining({
                    resource: 'readableDelivery',
                    name: recipientId,
                    action: 'would-create',
                }),
            ])
        );
        for (const write of [
            invoke.createManagedServiceProfile,
            invoke.createContract,
            invoke.createReadableDeliveryRecipient,
            recipient.addAuthGrant,
        ])
            expect(write).not.toHaveBeenCalled();
        expect(await fs.readdir(directory)).toEqual([]);
    });

    it('provisions only the v2 recipient before publishing empty category requests and minting its handoff', async () => {
        const { invoke, recipient, apply, file } = setup();
        await apply();
        expect(invoke.createManagedServiceProfile).toHaveBeenCalledExactlyOnceWith({
            profileId: recipientId,
            displayName: 'Example Referrer',
            type: 'organization',
            bio: '',
            shortBio: '',
        });
        expect(invoke.createReadableDeliveryRecipient).toHaveBeenCalledExactlyOnceWith({
            profileId: recipientId,
            displayName: 'Example Referrer',
            requestId: expect.any(String),
            disclosureVersion: '2',
            acceptDelegatedAuthority: true,
        });
        expect(invoke.createReadableDeliveryRecipient).toHaveBeenCalledBefore(
            invoke.createContract
        );
        expect(invoke.createContract).toHaveBeenCalledExactlyOnceWith({
            name: 'Example training referral',
            referralProgram: 'Example training referral',
            contract: { read: empty, write: empty },
            recipients: [recipientId],
            writers: [],
        });
        expect(connectAsDidWeb).toHaveBeenCalledExactlyOnceWith(
            expect.anything(),
            expect.anything(),
            recipientDid
        );
        expect(recipient.addAuthGrant).toHaveBeenCalledExactlyOnceWith({
            name: expect.stringMatching(/^REFERRAL_[A-F0-9]{16}_TOKEN$/),
            scope: 'contracts:read contracts:write contracts-data:read contracts-data:decrypt',
        });
        const key = recipient.addAuthGrant.mock.calls[0]![0].name;
        expect(parseEnv(await fs.readFile(file, 'utf8'))).toEqual({
            [key]: 'synthetic-token',
            [key.replace(/_TOKEN$/, '_CONTRACT_URI')]: contractUri,
        });
        expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
        expect(JSON.stringify(out.result)).not.toContain('synthetic-token');
    });

    it.each([
        { profileId: recipientId, disclosureVersion: '1', enabled: true },
        { profileId: 'other-referrer', disclosureVersion: '2', enabled: true },
        { profileId: recipientId, disclosureVersion: '2', enabled: false },
    ])(
        'stops before publishing or granting access on a mismatched v2 response %j',
        async result => {
            const { invoke, recipient, apply, file } = setup();
            invoke.createReadableDeliveryRecipient.mockResolvedValue(result);
            await expect(apply()).rejects.toThrow(/readable delivery/);
            expect(invoke.createContract).not.toHaveBeenCalled();
            expect(recipient.addAuthGrant).not.toHaveBeenCalled();
            await expect(fs.stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
        }
    );
});
