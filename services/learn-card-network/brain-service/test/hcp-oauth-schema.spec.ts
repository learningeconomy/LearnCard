import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { neogma } from '@instance';

import { OAUTH_CLIENT_ID_PREFIX } from '../src/hcp/v1/service/contracts';
import { oauthClientContract, type OAuthClientContract } from '../src/hcp/v1/service/oauth-consent';

const CONSTRAINT = 'hcp_oauth_client_lock_unique';

const spec = (client: string): OAuthClientContract => {
    const contract = oauthClientContract({
        clientDid: `did:web:${client}.example`,
        clientName: client,
        clientIdHost: `${client}.example`,
        scope: 'hcp:general_preferences:read',
    } as unknown as Parameters<typeof oauthClientContract>[0]);
    if (!contract) throw new Error('scope not issued');
    return contract;
};

const clean = async () => {
    await neogma.queryRunner.run(
        `MATCH (n) WHERE n:HcpOAuthClientLock OR (n:Profile AND n.profileId STARTS WITH $prefix)
        DETACH DELETE n`,
        { prefix: OAUTH_CLIENT_ID_PREFIX }
    );
    await neogma.queryRunner.run(
        'MATCH (c:ConsentFlowContract) WHERE c.id STARTS WITH $prefix DETACH DELETE c',
        { prefix: OAUTH_CLIENT_ID_PREFIX }
    );
};

const constraintNames = async (): Promise<string[]> =>
    (await neogma.queryRunner.run('SHOW CONSTRAINTS YIELD name RETURN name')).records.map(
        record => record.get('name') as string
    );

describe('HCP OAuth client schema (production path, no explicit schema step)', () => {
    beforeEach(async () => {
        await neogma.queryRunner.run(`DROP CONSTRAINT ${CONSTRAINT} IF EXISTS`);
        await clean();
    });

    afterAll(async () => {
        await clean();
        await neogma.queryRunner.run(
            `CREATE CONSTRAINT ${CONSTRAINT} IF NOT EXISTS FOR (l:HcpOAuthClientLock) REQUIRE (l.key) IS UNIQUE`
        );
    });

    it('creates the lock constraint on first use and still serializes racing first sign-ins', async () => {
        expect(await constraintNames()).not.toContain(CONSTRAINT);

        // A fresh module has no memo, like a new process that has not run its boot step.
        vi.resetModules();
        const { ensureOAuthClientContract } = await import('../src/hcp/v1/ports');

        const clients = ['one', 'two', 'three'].map(spec);
        await Promise.all(
            clients.flatMap(client =>
                Array.from({ length: 8 }, () => ensureOAuthClientContract(client, 'localhost'))
            )
        );

        expect(await constraintNames()).toContain(CONSTRAINT);
        const owners = await neogma.queryRunner.run(
            'MATCH (p:Profile) WHERE p.profileId STARTS WITH $prefix RETURN count(p) AS n',
            { prefix: OAUTH_CLIENT_ID_PREFIX }
        );
        const contracts = await neogma.queryRunner.run(
            'MATCH (c:ConsentFlowContract) WHERE c.id STARTS WITH $prefix RETURN count(c) AS n',
            { prefix: OAUTH_CLIENT_ID_PREFIX }
        );
        expect(Number(owners.records[0]!.get('n'))).toBe(3);
        expect(Number(contracts.records[0]!.get('n'))).toBe(3);
    });
});
