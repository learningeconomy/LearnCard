import type { VerificationScript } from '../../scripts/verification/script';

// Run with lc verify script tests/verification/consent-guide.ts --dir <owned stack>.
const script: VerificationScript = async v => {
    const wallet = await v.sdk(v.actors.issuer);
    const page = await v.newPage('builder', { signInAs: v.actors.issuer });
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const createTemplate = async () => {
        await v.expect(button('Create Template')).toBeDisabled();
        await page
            .getByPlaceholder('e.g., Web Development Fundamentals')
            .fill('Course Completion Certificate');
        await page.getByPlaceholder('Describe the achievement...').fill('Completed the course.');
        await button('Create Template').click();
        await v
            .expect(page.getByText('Course Completion Certificate', { exact: true }).first())
            .toBeVisible();
    };

    // Seed before opening the portal: the project list is cached across navigations.
    const projects = [];
    for (const mode of ['during-setup', 'deferred', 'read-only']) {
        const name = `Consent ${mode}`;
        const contractUri = await wallet.invoke.createContract({
            name,
            contract: {
                read: {
                    personal: {},
                    credentials: { categories: { Achievement: { required: false } } },
                },
                write: {
                    personal: {},
                    credentials: {
                        categories: mode === 'read-only' ? {} : { Achievement: { required: true } },
                    },
                },
            },
        });
        const id = await wallet.invoke.addIntegration({
            name: `App ${mode}`,
            guideType: 'consent-flow',
        });
        projects.push({ id, mode, name, contractUri });
    }

    for (const { id, mode, name, contractUri } of projects) {
        const dashboard = `/app-store/developer/integrations/${id}`;
        const guide = `${dashboard}/guides/consent-flow`;
        const boosts = async () =>
            (await wallet.invoke.getPaginatedBoosts({ query: { meta: { integrationId: id } } }))
                .records;
        const createNow = mode === 'during-setup';

        await v.step(page, `${mode}-contract`, async () => {
            await page.goto(guide);
            await v.expect(button('Continue')).toBeDisabled({ timeout: 120_000 });
            await button('Select or create a contract...').click();
            await button(name).click();
            await button('Continue').click();
            await v.expect(page.getByText('Your Callback URL', { exact: true })).toBeVisible();
        });
        await v.step(page, `${mode}-no-redirect`, async () => {
            await button('Continue').click();
            await v.expect(page.getByText('No API tokens found')).toBeVisible();
        });
        await v.step(page, `${mode}-no-token`, async () => {
            await button('Continue').click();
            await v.expect(button('Create Your First Template')).toBeVisible();
        });
        if (createNow) {
            await v.step(page, 'create-in-guide', async () => {
                await button('Create Your First Template').click();
                await createTemplate();
                await v.expect(button('Add Another Template')).toBeVisible();
                const [template] = await boosts();
                await v.expect
                    .poll(() => wallet.invoke.getIntegration(id))
                    .toMatchObject({
                        guideState: {
                            config: {
                                consentFlowConfig: { contractUri, templateUris: [template.uri] },
                            },
                        },
                    });
            });
        }
        await v.step(page, `${mode}-continue`, async () => {
            await button('Continue to Testing').click();
            await v.expect(page.getByText(/Missing configuration: Go back/)).toBeVisible();
            if (createNow) {
                const [template] = await boosts();
                await v
                    .expect(page.locator('code:visible').filter({ hasText: template.uri }))
                    .toBeVisible();
            }
            await v.expect(page.getByRole('link', { name: 'Open Consent Flow' })).toHaveCount(0);
        });
        await v.step(page, `${mode}-checklist`, async () => {
            await button('Continue to Go Live').click();
            await v.expect(button('Go Live')).toBeVisible();
            await v
                .expect(page.getByText('Saved credential templates'))
                .toHaveCount(createNow ? 1 : 0);
        });
        await v.step(page, `${mode}-activate`, async () => {
            await button('Go Live').click();
            await v.expect(page).toHaveURL(new URL(dashboard, v.stack.app).href);
            const integration = await wallet.invoke.getIntegration(id);
            v.expect(integration).toMatchObject({
                status: 'active',
                guideState: { config: { consentFlowConfig: { contractUri } } },
            });
            v.expect(await boosts()).toHaveLength(createNow ? 1 : 0);
            await button('Testing').click();
            if (!createNow) {
                await v.expect(page.getByText('No saved templates')).toBeVisible();
                await v.expect(button('Send Test Credential')).toHaveCount(0);
            }
        });
        if (mode === 'read-only') continue;
        if (!createNow) {
            await v.step(page, 'add-after-activation', async () => {
                await page.reload();
                await button('Templates').click();
                await button('Add Blank Template').click();
                await createTemplate();
                await v.expect.poll(boosts).toHaveLength(1);
            });
        }
        await v.step(page, `${mode}-existing-template`, async () => {
            await page.reload();
            await button('Testing').click();
            await v
                .expect(page.getByText('Course Completion Certificate', { exact: true }))
                .toBeVisible();
            await v.expect(button('Send Test Credential')).toBeDisabled();
            await page
                .getByPlaceholder('did:web:... or did:key:...')
                .fill(`${v.stack.brainDid}:users:${v.actors.learner.profileId}`);
            await v.expect(button('Send Test Credential')).toBeEnabled();
        });
    }
    return { readOnly: true, deferred: true, createdDuringSetup: true };
};

export default script;
