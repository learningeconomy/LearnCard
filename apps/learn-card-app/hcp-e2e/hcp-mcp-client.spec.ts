import { test, expect } from './helpers/fixtures';
import { allowAndRedeem, openConsent, prepareOAuthSignIn } from './helpers/flows';
import { connectMcp, postMcp, toolsListRequest } from './helpers/mcp';
import { oauthClientDid } from './helpers/oauth';
import { addEntry, grantsOf, newPerson, signIn } from './helpers/person';
import { APP_ACCESS_PURPOSE, ISSUER_URL } from './stack';

const HCP_TOOLS = [
    'hcp_createEntry',
    'hcp_getEntry',
    'hcp_queryContext',
    'hcp_reportSharing',
    'hcp_reviseEntry',
    'hcp_withdrawEntry',
];

type ToolResult = { isError?: boolean; structuredContent?: { type?: string } };

test.describe('HCP MCP client with a token from app consent', () => {
    test('an allowed host lists the six HCP tools and reads what the person shared', async ({
        page,
    }) => {
        const person = await newPerson();
        await addEntry(person, 'general_preferences', 'Prefers concise answers in the morning');
        await signIn(page, person);
        const oauth = await prepareOAuthSignIn('E2E Reader', 'hcp:general_preferences:read');
        try {
            await openConsent(page, oauth);
            const { accessToken } = await allowAndRedeem(page, oauth);

            const client = await connectMcp(accessToken);
            try {
                const extensions = (
                    client.getServerCapabilities() as { extensions?: Record<string, unknown> }
                )?.extensions;
                expect(extensions?.['example.hcp/hcp']).toBeTruthy();

                const { tools } = await client.listTools();
                expect(tools.map(tool => tool.name).sort()).toEqual(HCP_TOOLS);

                const result = await client.callTool({
                    name: 'hcp_queryContext',
                    arguments: { query: 'how do I like answers', purpose: APP_ACCESS_PURPOSE },
                });
                expect((result as ToolResult).isError ?? false).toBe(false);
                expect(JSON.stringify(result)).toContain('Prefers concise answers in the morning');
            } finally {
                await client.close();
            }
        } finally {
            await oauth.callback.close();
        }
    });

    test('the MCP endpoint refuses a request with no token, or a bad one', async () => {
        const missing = await postMcp(toolsListRequest);
        expect(missing.status).toBe(401);
        const challenge = missing.headers.get('www-authenticate') ?? '';
        expect(challenge).toMatch(/^Bearer /);
        expect(challenge).toContain(
            `resource_metadata="${ISSUER_URL}/.well-known/oauth-protected-resource"`
        );
        expect(challenge).toContain('scope="');

        const bad = await postMcp(toolsListRequest, { Authorization: 'Bearer not-a-token' });
        expect(bad.status).toBe(401);
        expect(bad.headers.get('www-authenticate') ?? '').toContain('error="invalid_token"');

        await expect(connectMcp('not-a-token')).rejects.toThrow();
    });

    test('a read-only token cannot write, and reads stay inside its categories', async ({
        page,
    }) => {
        const person = await newPerson();
        await addEntry(person, 'general_preferences', 'Likes dark mode');
        await addEntry(person, 'health_context', 'Allergic to peanuts');
        await signIn(page, person);
        const oauth = await prepareOAuthSignIn('E2E Narrow Host', 'hcp:general_preferences:read');
        try {
            await openConsent(page, oauth);
            const { accessToken, token } = await allowAndRedeem(page, oauth);
            expect(token.scope).toBe('hcp:general_preferences:read');

            const client = await connectMcp(accessToken);
            try {
                const write = (await client.callTool({
                    name: 'hcp_createEntry',
                    arguments: {
                        categories: ['general_preferences'],
                        content: 'Wants weekly summaries',
                        declarationType: 'model-inferred',
                        sourceContext: 'hcp-e2e',
                    },
                })) as ToolResult;
                expect(write.isError).toBe(true);
                expect(write.structuredContent?.type).toBe('scope-denied');

                const read = await client.callTool({
                    name: 'hcp_queryContext',
                    arguments: { query: 'everything about me', purpose: APP_ACCESS_PURPOSE },
                });
                const text = JSON.stringify(read);
                expect(text).toContain('Likes dark mode');
                expect(text).not.toContain('Allergic to peanuts');
            } finally {
                await client.close();
            }
            const entries = await person.hcp!.entries.list.query({});
            expect(JSON.stringify(entries)).not.toContain('Wants weekly summaries');
        } finally {
            await oauth.callback.close();
        }
    });

    test('narrowing the ConsentFlow terms narrows the host at once, and withdrawing cuts it off (LC-2461)', async ({
        page,
    }) => {
        const person = await newPerson();
        await addEntry(person, 'general_preferences', 'Likes dark mode');
        await addEntry(person, 'health_context', 'Allergic to peanuts');
        await signIn(page, person);
        const oauth = await prepareOAuthSignIn(
            'E2E Terms Host',
            'hcp:general_preferences:read hcp:health_context:read'
        );
        try {
            await openConsent(page, oauth);
            const { accessToken } = await allowAndRedeem(page, oauth);
            const query = async () => {
                const client = await connectMcp(accessToken);
                try {
                    return JSON.stringify(
                        await client.callTool({
                            name: 'hcp_queryContext',
                            arguments: {
                                query: 'everything about me',
                                purpose: APP_ACCESS_PURPOSE,
                            },
                        })
                    );
                } finally {
                    await client.close();
                }
            };
            const before = await query();
            expect(before).toContain('Likes dark mode');
            expect(before).toContain('Allergic to peanuts');

            // What Privacy & data saves when Health is turned off.
            const consented = await person.wallet.invoke.getConsentedContracts();
            const record = consented.records.find(
                item =>
                    item.contract.name === 'E2E Terms Host (unverified)' && item.status === 'live'
            )!;
            expect(record.terms.hcp?.categories.sort()).toEqual([
                'general_preferences',
                'health_context',
            ]);
            // As Privacy & data saves it: a blank expiresAt means no expiry.
            await person.wallet.invoke.updateContractTerms(record.uri, {
                terms: { ...record.terms, hcp: { categories: ['general_preferences'] } },
                expiresAt: '',
                oneTime: false,
            });
            const narrowed = await query();
            expect(narrowed).toContain('Likes dark mode');
            expect(narrowed).not.toContain('Allergic to peanuts');

            await person.wallet.invoke.withdrawConsent(record.uri);
            const after = await postMcp(toolsListRequest, {
                Authorization: `Bearer ${accessToken}`,
            });
            expect(after.status).toBe(401);
            expect(after.headers.get('www-authenticate') ?? '').toContain('revoked_grant');
        } finally {
            await oauth.callback.close();
        }
    });

    test('Stop sharing in the app cuts the host off at the MCP endpoint', async ({ page }) => {
        const person = await newPerson();
        await signIn(page, person);
        const oauth = await prepareOAuthSignIn('E2E Revoked Host', 'hcp:general_preferences:read');
        try {
            await openConsent(page, oauth);
            const { accessToken } = await allowAndRedeem(page, oauth);
            const before = await postMcp(toolsListRequest, {
                Authorization: `Bearer ${accessToken}`,
            });
            expect(before.status).toBe(200);

            await page.goto('/hcp?tab=apps');
            const card = page.getByRole('listitem').filter({ hasText: 'E2E Revoked Host' });
            await card.getByRole('button', { name: 'Stop sharing' }).click();
            await expect(
                card.getByText('Stop sharing with E2E Revoked Host (unverified)?')
            ).toBeVisible();
            await card.getByRole('button', { name: 'Stop sharing' }).click();
            await expect(page.getByText('No apps can see your info')).toBeVisible({
                timeout: 30_000,
            });

            const revoked = await grantsOf(person, 'revoked');
            expect(revoked.map(grant => grant.client.id)).toContain(oauthClientDid(oauth.clientId));

            const after = await postMcp(toolsListRequest, {
                Authorization: `Bearer ${accessToken}`,
            });
            expect(after.status).toBe(401);
            const challenge = after.headers.get('www-authenticate') ?? '';
            expect(challenge).toContain('error="invalid_token"');
            expect(challenge).toContain('revoked_grant');
        } finally {
            await oauth.callback.close();
        }
    });
});
