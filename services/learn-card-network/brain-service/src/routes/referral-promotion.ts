import { createHash, randomBytes } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import {
    ConsentFlowContractValidator,
    IssueReferralPromotionValidator,
    REFERRAL_PRODUCTION_NETWORK,
    REFERRAL_STAGING_NETWORK,
    ReferralPromotionReceiptValidator,
    VerifyReferralPromotionValidator,
    isDirectReferralProgram,
    portableReferralProgram,
    type IntegrationWebhookStatus,
    type IssueReferralPromotion,
    type ReferralPromotionTarget,
} from '@learncard/types';
import cache from '@cache';
import { environment } from '@environment';
import { neogma } from '@instance';
import { constructUri, getIdFromUri } from '@helpers/uri.helpers';
import {
    getContractTermsById,
    getWritersForContract,
} from '@accesslayer/consentflowcontract/relationships/read';
import { getRecipientsForContract } from '@accesslayer/consentflowcontract/relationships/recipients';
import { getDeliveryDisclosures } from '@accesslayer/readable-delivery';
import { getCredentialReceivedByProfile } from '@accesslayer/credential/relationships/read';
import { readCompletedReferralSelfTestIssuance } from '@accesslayer/consentflowcontract/referral-self-test-issuance';
import { readIntegrationEventDelivery } from '@accesslayer/integration-event/read';
import { isIntegrationAssociatedWithProfile } from '@accesslayer/integration/relationships/read';
import { readIntegrationWebhookStatus } from '@accesslayer/integration/webhook';
import { openRouteWithoutInputCapture, profileRouteWithoutInputCapture, t } from '@routes';

const stagingHost = new URL(REFERRAL_STAGING_NETWORK).hostname;
const productionHost = new URL(REFERRAL_PRODUCTION_NETWORK).hostname;
const receiptTtl = 30 * 60;
const cacheKey = (receipt: string) => `referral-promotion:${receipt}`;
const FingerprintValidator = z.string().regex(/^[a-f0-9]{64}$/);
const VersionBindingValidator = z.object({
    fingerprint: FingerprintValidator,
    termsId: z.string(),
    contractVersion: z.number(),
    audienceVersion: z.number(),
    webhookBindings: z.array(
        z.object({
            integrationId: z.string(),
            referrerProfileId: z.string(),
            revision: FingerprintValidator,
        })
    ),
});

const stableJson = (value: unknown): string =>
    JSON.stringify(value, (_key, item: unknown) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
        return Object.fromEntries(
            Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        );
    });

const fingerprint = ({ tenantId, program, contract }: ReferralPromotionTarget): string => {
    if (!isDirectReferralProgram(program)) throw new TRPCError({ code: 'BAD_REQUEST' });
    return createHash('sha256')
        .update(stableJson([tenantId, portableReferralProgram(program), contract]))
        .digest('hex');
};

const expired = (date?: string | null): boolean =>
    Boolean(date && !(Date.parse(date) > Date.now()));
const rejectEvidence = () =>
    new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'Review and complete the staging referral test first.',
    });
const webhookRevision = (webhook: IntegrationWebhookStatus | null): string | undefined => {
    if (webhook?.state !== 'active' || !webhook.webhookUrl || !webhook.hasSecret) return;
    return createHash('sha256')
        .update(
            JSON.stringify([
                webhook.webhookUrl,
                webhook.secretVersion,
                webhook.contractEventsEnabledAt,
            ])
        )
        .digest('hex');
};

const verifyEvidence = async ({ target, evidence }: IssueReferralPromotion) => {
    const { program } = target;
    if (!isDirectReferralProgram(program)) throw rejectEvidence();
    const {
        contractUri,
        termsUri,
        outcomeUri,
        requestId,
        contractVersion,
        audienceVersion,
        deliveries,
    } = evidence;
    const [contractId, termsId, credentialId] = [contractUri, termsUri, outcomeUri].map(
        getIdFromUri
    ) as [string, string, string];
    if (
        constructUri('contract', contractId, stagingHost) !== contractUri ||
        constructUri('terms', termsId, stagingHost) !== termsUri ||
        constructUri('credential', credentialId, stagingHost) !== outcomeUri ||
        deliveries.length !== program.referrers.length ||
        new Set(deliveries.map(delivery => delivery.referrerProfileId)).size !==
            deliveries.length ||
        !deliveries.every(delivery => program.referrers.includes(delivery.referrerProfileId))
    )
        throw rejectEvidence();

    const consent = await getContractTermsById(termsId);
    if (
        !consent ||
        consent.contract.id !== contractId ||
        consent.contractOwner.profileId !== program.partner ||
        consent.contract.referralProgram !== program.name ||
        consent.contract.status === 'retired' ||
        expired(consent.contract.expiresAt) ||
        expired(consent.terms.expiresAt) ||
        consent.terms.status !== 'live' ||
        consent.terms.referral?.requestId !== requestId ||
        Number(consent.contract.currentVersion ?? 1) !== contractVersion ||
        Number(consent.contract.audienceVersion ?? 0) !== audienceVersion ||
        Number(consent.terms.lastReviewedVersion ?? consent.terms.consentedVersion ?? 1) !==
            contractVersion ||
        stableJson(ConsentFlowContractValidator.parse(consent.contract.contract)) !==
            stableJson(target.contract)
    )
        throw rejectEvidence();

    const [issued, recipients, writers, claimed] = await Promise.all([
        readCompletedReferralSelfTestIssuance({
            domain: stagingHost,
            contractId,
            requestId,
            termsId,
            credentialId,
        }),
        getRecipientsForContract(contractId),
        getWritersForContract(consent.contract),
        getCredentialReceivedByProfile(credentialId, consent.consenter),
    ]);
    const writerIds = new Set(writers.map(writer => writer.profileId));
    writerIds.delete(program.partner);
    const expectedWriters =
        program.outcomes.issuer === program.partner ? [] : [program.outcomes.issuer];
    if (
        !claimed ||
        !issued ||
        issued.issuerId !== program.outcomes.issuer ||
        issued.recipientId !== consent.consenter.profileId ||
        issued.requesterId !== consent.terms.referral.requestedBy ||
        issued.contractVersion !== contractVersion ||
        issued.audienceVersion !== audienceVersion ||
        recipients.length !== program.referrers.length ||
        !recipients.every(recipient => program.referrers.includes(recipient.profileId)) ||
        writerIds.size !== expectedWriters.length ||
        !expectedWriters.every(writer => writerIds.has(writer))
    )
        throw rejectEvidence();

    const disclosures = await getDeliveryDisclosures(program.referrers, stagingHost);
    const delegated = disclosures.filter(recipient => recipient.enabled);
    if (
        program.delivery?.readable
            ? delegated.length !== recipients.length ||
              delegated.some(recipient => recipient.disclosureVersion !== '2')
            : delegated.length > 0
    )
        throw rejectEvidence();

    // The learner checks the signed outcome before sharing it. The network checks the
    // encrypted share's sync event and receiver acknowledgment against that same referral.
    const webhookBindings = await Promise.all(
        deliveries.map(
            async ({
                referrerProfileId,
                integrationId,
                eventId,
                deliveryKey,
                sharedOutcomeUri,
            }) => {
                const [associated, delivery, webhook, synced] = await Promise.all([
                    isIntegrationAssociatedWithProfile(integrationId, referrerProfileId),
                    readIntegrationEventDelivery(integrationId, eventId),
                    readIntegrationWebhookStatus(integrationId),
                    neogma.queryRunner.run(
                        `MATCH (event:ConsentFlowTransaction {id:$eventId, action:'sync'})-[:IS_FOR]->(:ConsentFlowTerms {id:$termsId})
                 WHERE datetime(event.date).epochMillis >= $issuedAt
                   AND any(key IN keys(event) WHERE key STARTS WITH $scopePrefix AND event[key] = $sharedOutcomeUri)
                 RETURN event.id AS id`,
                        {
                            eventId,
                            termsId,
                            issuedAt: Number(issued.completedAt),
                            sharedOutcomeUri,
                            scopePrefix: `terms.read.credentials.categories.${program.outcomes.category}.shared.`,
                        }
                    ),
                ]);
                const revision = webhookRevision(webhook);
                if (
                    !associated ||
                    synced.records.length !== 1 ||
                    !revision ||
                    (program.delivery?.webhook &&
                        program.delivery.webhook !== webhook?.webhookUrl) ||
                    delivery?.state !== 'delivered' ||
                    delivery.type !== 'credentials_synced' ||
                    delivery.deliveryKey !== deliveryKey ||
                    delivery.requestId !== requestId ||
                    delivery.contractUri !== contractUri ||
                    delivery.termsUri !== termsUri
                )
                    throw rejectEvidence();
                return { integrationId, referrerProfileId, revision };
            }
        )
    );
    return {
        fingerprint: fingerprint(target),
        termsId,
        contractVersion,
        audienceVersion,
        webhookBindings,
    };
};

export const referralPromotionRouter = t.router({
    issue: profileRouteWithoutInputCapture
        .meta({ requiredScope: 'contracts:write' })
        .input(IssueReferralPromotionValidator)
        .output(ReferralPromotionReceiptValidator)
        .mutation(async ({ input, ctx }) => {
            if (
                ctx.domain !== stagingHost ||
                environment.DOMAIN_NAME !== stagingHost ||
                ctx.user.profile.profileId !== input.target.program.partner
            )
                throw new TRPCError({ code: 'FORBIDDEN' });
            const binding = await verifyEvidence(input);
            const receipt = randomBytes(32).toString('hex');
            if (
                !cache.redis ||
                (await cache.redis.set(
                    cacheKey(receipt),
                    JSON.stringify(binding),
                    'EX',
                    receiptTtl
                )) !== 'OK'
            )
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'Staging review is temporarily unavailable.',
                });
            return receipt;
        }),
    // Production checks the opaque proof with the fixed staging service. No contract or learner
    // details leave this endpoint, and the proof value is excluded from request telemetry.
    checkAtSource: openRouteWithoutInputCapture
        .input(
            z.object({
                receipt: ReferralPromotionReceiptValidator,
                fingerprint: FingerprintValidator,
            })
        )
        .output(z.boolean())
        .mutation(async ({ input, ctx }) => {
            if (
                ctx.domain !== stagingHost ||
                environment.DOMAIN_NAME !== stagingHost ||
                !cache.redis
            )
                return false;
            const stored = await cache.redis.get(cacheKey(input.receipt));
            if (!stored) return false;
            const binding = VersionBindingValidator.parse(JSON.parse(stored));
            if (binding.fingerprint !== input.fingerprint) return false;
            const consent = await getContractTermsById(binding.termsId);
            const current = Boolean(
                consent &&
                consent.terms.status === 'live' &&
                !expired(consent.terms.expiresAt) &&
                consent.contract.status !== 'retired' &&
                !expired(consent.contract.expiresAt) &&
                Number(consent.contract.currentVersion ?? 1) === binding.contractVersion &&
                Number(consent.contract.audienceVersion ?? 0) === binding.audienceVersion
            );
            if (!current) return false;
            const sameWebhooks = await Promise.all(
                binding.webhookBindings.map(
                    async ({ integrationId, referrerProfileId, revision }) => {
                        const [associated, status] = await Promise.all([
                            isIntegrationAssociatedWithProfile(integrationId, referrerProfileId),
                            readIntegrationWebhookStatus(integrationId),
                        ]);
                        return associated && webhookRevision(status) === revision;
                    }
                )
            );
            return sameWebhooks.every(Boolean);
        }),
    verify: profileRouteWithoutInputCapture
        .meta({ requiredScope: 'contracts:write' })
        .input(VerifyReferralPromotionValidator)
        .output(z.boolean())
        .mutation(async ({ input, ctx }) => {
            if (
                ctx.domain !== productionHost ||
                environment.DOMAIN_NAME !== productionHost ||
                ctx.user.profile.profileId !== input.target.program.partner
            )
                throw new TRPCError({ code: 'FORBIDDEN' });
            const response = await fetch(
                `${REFERRAL_STAGING_NETWORK}/referralPromotion.checkAtSource`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        receipt: input.receipt,
                        fingerprint: fingerprint(input.target),
                    }),
                    redirect: 'error',
                    signal: AbortSignal.timeout(5_000),
                }
            ).catch(() => undefined);
            if (!response?.ok) return false;
            const result = z
                .object({ result: z.object({ data: z.boolean() }) })
                .safeParse(await response.json().catch(() => undefined));
            return result.success && result.data.result.data;
        }),
});

export type ReferralPromotionRouter = typeof referralPromotionRouter;
