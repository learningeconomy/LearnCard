/** Verify a Recognition claim in a signed-in LearnCard App against an owned lc verify stack. */
import { randomBytes } from 'node:crypto';
import { getDidWeb } from '@learncard/helpers';

import type { VerificationScript } from '../../../../../apps/learn-card-app/scripts/verification/script';
import { getVerificationLearnCard } from '../../../../../apps/learn-card-app/scripts/verification/sdk';
import {
    assertStoredCredential,
    UI_TIMEOUT,
} from '../../../../../apps/learn-card-app/scripts/verification/journeys/shared';
import { createRecognitionAuthorBrain, createRecognitionBrain } from '../../src/brain';

const script: VerificationScript = async v => {
    const { issuer: organization, learner } = v.actors;
    const learnerPage = await v.newPage('recognition-learner', { signInAs: learner });
    const learnerWallet = await v.sdk(learner);
    const badgeTitle = `Reliability Builder ${randomBytes(4).toString('hex')}`;
    const issuerName = 'Recognition Engineering';

    const { approval, issuerDid } = await v.step(null, 'author-draft-and-approve', async () => {
        const issuer = await getVerificationLearnCard(v.stack, organization.seed);
        const issuerDid = await issuer.invoke.createServiceProfile({
            profileId: organization.profileId,
            displayName: issuerName,
            bio: '',
            shortBio: '',
        });
        // LCA stores the authority under the canonical organization DID that Brain uses at claim.
        const authority = await issuer.invoke.createSigningAuthority('recognition', issuerDid);
        if (!authority || !authority.endpoint || !authority.did) {
            throw new Error('Could not create the organization signing authority');
        }
        v.expect(
            await issuer.invoke.registerSigningAuthority(
                authority.endpoint,
                authority.name,
                authority.did
            )
        ).toBe(true);
        await issuer.invoke.setPrimaryRegisteredSigningAuthority(
            authority.endpoint,
            authority.name
        );

        const authorGrantId = await issuer.invoke.addAuthGrant({
            name: 'Author Recognition badge templates',
            scope: 'recognition:author',
        });
        const authorToken = await issuer.invoke.getAPITokenForAuthGrant(authorGrantId);
        const author = createRecognitionAuthorBrain({
            brainUrl: v.stack.brain,
            getBrainCredential: async () => authorToken,
        });
        const authorBinding = { grantId: authorGrantId, clientId: 'wallet-proof-author' };
        const template = await author.draftRecognitionTemplate(authorBinding, {
            template: {
                name: badgeTitle,
                description: 'Restored a reliable engineering workflow.',
                criteria: { narrative: 'Identify a recurring failure and verify the repair.' },
            },
        });
        v.expect(template.status).toBe('DRAFT');
        v.expect(
            await author.publishRecognitionTemplate(authorBinding, { boostId: template.boostId })
        ).toMatchObject({ status: 'PROVISIONAL' });

        const draftGrantId = await issuer.invoke.addAuthGrant({
            name: 'Draft one Recognition badge',
            scope: `recognition:draft:${template.boostId}`,
        });
        const draftToken = await issuer.invoke.getAPITokenForAuthGrant(draftGrantId);
        const drafts = createRecognitionBrain({
            brainUrl: v.stack.brain,
            getBrainCredential: async () => draftToken,
        });
        const draftBinding = { grantId: draftGrantId, clientId: 'wallet-proof-draft' };
        const draft = await drafts.draftRecognition(draftBinding, {
            boostId: template.boostId,
            recipientProfileId: learner.profileId,
            evidenceRefs: ['https://example.test/pull/42'],
        });
        const { batchId } = await drafts.assembleBatch(draftBinding, { draftIds: [draft.draftId] });

        // The organization holder reviews and approves directly. Draft tokens cannot approve.
        const approver = issuer.invoke.getLCNClient().recognition;
        const review = await approver.reviewBatch.query({ batchId });
        v.expect(review).toMatchObject({ issuerName });
        v.expect(review.nominations).toHaveLength(1);
        const nomination = review.nominations[0];
        if (nomination?.status !== 'pending') throw new Error('Nomination is not reviewable');
        v.expect(nomination).toMatchObject({
            badgeName: badgeTitle,
            recipientProfileId: learner.profileId,
            signerDid: authority.did,
        });

        const approvals = await approver.approveBatch.mutate({
            batchId,
            selected: [{ draftId: draft.draftId, reviewDigest: nomination.reviewDigest }],
        });
        v.expect(approvals.results).toHaveLength(1);
        const approval = approvals.results[0];
        if (approval?.status !== 'approved') throw new Error('Nomination was not approved');
        v.expect(await learnerWallet.invoke.getReceivedCredentials(organization.profileId)).toEqual(
            []
        );
        return { approval, issuerDid };
    });

    const { boostUri, challenge } = approval.claim;
    const claimUrl = `/claim/boost?boostUri=${encodeURIComponent(boostUri)}&challenge=${encodeURIComponent(challenge)}`;
    await v.step(learnerPage, 'accept-approved-recognition', async () => {
        await learnerPage.goto(claimUrl);
        await v
            .expect(learnerPage.getByRole('group', { name: badgeTitle, exact: true }))
            .toBeVisible({ timeout: UI_TIMEOUT });
        const accept = learnerPage.getByRole('button', { name: 'Accept', exact: true });
        await v.expect(accept).toBeEnabled({ timeout: UI_TIMEOUT });
        await v.capture(learnerPage, 'recognition-claim-preview');
        await accept.click();
        await v.expect(learnerPage).toHaveURL(/\/(?:dashboard|wallet)(?:[?#]|$)/, {
            timeout: UI_TIMEOUT,
        });
    });

    await v.step(learnerPage, 'reopen-recognition-in-achievements-after-reload', async () => {
        await learnerPage.getByRole('link', { name: 'Passport', exact: true }).click();
        await learnerPage.getByRole('button', { name: /^Achievements \d+ Items?$/ }).click();
        const badge = learnerPage.getByRole('button', {
            name: new RegExp(`^badge thumbnail ${badgeTitle} Achievements`),
        });
        await v.expect(badge).toBeVisible({ timeout: UI_TIMEOUT });
        await learnerPage.reload();
        await v.expect(learnerPage).toHaveURL(/\/achievements(?:[?#]|$)/);
        await v.expect(badge).toHaveCount(1, { timeout: UI_TIMEOUT });
        await badge.click();

        const details = learnerPage.getByRole('dialog').getByRole('group', {
            name: badgeTitle,
            exact: true,
        });
        await v.expect(details).toBeVisible({ timeout: UI_TIMEOUT });
        await v.expect(details.getByRole('heading', { level: 1, name: badgeTitle })).toBeVisible();
        await v.expect(details.getByText(issuerName, { exact: true })).toBeVisible({
            timeout: UI_TIMEOUT,
        });
    });

    const stored = await v.step(
        null,
        'verify-one-stored-organization-signed-credential',
        async () => {
            const received = await learnerWallet.invoke.getReceivedCredentials(
                organization.profileId
            );
            v.expect(received).toHaveLength(1);
            const claimed = received[0];
            if (!claimed) throw new Error('Recognition claim has no accepted network credential');

            return assertStoredCredential(learnerWallet, {
                title: badgeTitle,
                issuerDid,
                subjectDid: getDidWeb(new URL(v.stack.brain).host, learner.profileId),
                uri: claimed.uri,
            });
        }
    );
    await v.record('recognition-credential-proof', { ...stored, issuerName });
    return { badgeTitle, issuerName, verified: ['recipient-claim', 'achievements-reload'] };
};

export default script;
