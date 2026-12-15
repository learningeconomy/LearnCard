import { z } from 'zod';
import {
    ConsentFlowContractValidator,
    ReferralPromotionEvidenceValidator,
    VCValidator,
    type ConsentFlowContract,
    type ConsentFlowContractDetails,
    type DirectReferralProgram,
    type IntegrationEventDelivery,
    type ReferralPromotionEvidence,
} from '@learncard/types';
import { canonicalizeCredentialJson } from '@learncard/helpers';
import { LEARNCARD_NETWORK_STAGING_URL } from 'learn-card-base/constants/Networks';
import type { useWallet } from 'learn-card-base';

type InitializeWallet = ReturnType<typeof useWallet>['initWallet'];
type Wallet = Awaited<ReturnType<InitializeWallet>>;

const NETWORK_HOST = new URL(LEARNCARD_NETWORK_STAGING_URL).host;
const STAGING_DID_PREFIX = `did:web:${NETWORK_HOST}:users:`;
const PAGE_LIMIT = 10;

const ContractVersionValidator = ReferralPromotionEvidenceValidator.pick({
    contractVersion: true,
    audienceVersion: true,
});
const WebhookPinValidator = z.object({
    referrerProfileId: z.string(),
    integrationId: z.string(),
    configFingerprint: z.string(),
});
const DeliveryReceiptValidator = ReferralPromotionEvidenceValidator.shape.deliveries.element;
const SigningAuthorityPinValidator = z.object({ name: z.string(), fingerprint: z.string() });

export const ReferralSelfTestStateValidator = z.object({
    phase: z.enum([
        'awaiting-consent',
        'outcome-unconfirmed',
        'awaiting-outcome-share',
        'awaiting-webhook',
        'complete',
        'ended',
    ]),
    ownerDid: z.string(),
    versions: ContractVersionValidator,
    webhooks: WebhookPinValidator.array().min(1),
    learnerProfileId: z.string(),
    learnerDid: z.string(),
    requestId: z.string(),
    externalReferenceId: z.string(),
    templateUri: z.string(),
    termsUri: z.string().optional(),
    signingAuthority: SigningAuthorityPinValidator.optional(),
    outcomeUri: z.string().optional(),
    deliveries: DeliveryReceiptValidator.array().optional(),
});

export type ReferralSelfTestState = z.infer<typeof ReferralSelfTestStateValidator>;
type DeliveryReceipt = z.infer<typeof DeliveryReceiptValidator>;

/** Identifiers the staging network can verify independently of browser state. */
export type ReferralSelfTestEvidence = ReferralPromotionEvidence;

export type ReferralSelfTestErrorCode =
    | 'not-available'
    | 'setup-changed'
    | 'existing-consent'
    | 'template-unavailable'
    | 'signer-unavailable'
    | 'test-failed'
    | 'webhook-failed';

export class ReferralSelfTestError extends Error {
    constructor(readonly code: ReferralSelfTestErrorCode) {
        super(code);
    }
}

export interface ReferralSelfTestContext {
    initWallet: InitializeWallet;
    assertCurrent: () => void;
    getWebhookDelivery: (
        recipient: Wallet,
        integrationId: string,
        eventId: string
    ) => Promise<IntegrationEventDelivery | null>;
}

export type ReferralSelfTestInput = {
    program: DirectReferralProgram;
    contractUri: string;
    compiledContract: ConsentFlowContract;
    reviewedContract?: ConsentFlowContractDetails | undefined;
};

const isStagingResource = (uri: string, resource: 'contract' | 'boost' | 'credential'): boolean => {
    const [namespace, method, domain, type, id, extra] = uri.split(':');
    return (
        namespace === 'lc' &&
        method === 'network' &&
        domain === `${NETWORK_HOST}/trpc` &&
        type === resource &&
        Boolean(id) &&
        extra === undefined
    );
};

export const isStagingReferralContract = (uri: string): boolean =>
    isStagingResource(uri, 'contract');

const isStagingDid = (did: string, profileId?: string): boolean =>
    profileId !== undefined
        ? did === STAGING_DID_PREFIX + profileId
        : did.startsWith(STAGING_DID_PREFIX);

const initStagingWallet = async (
    ctx: ReferralSelfTestContext,
    didOverride?: string | true,
    profileId?: string
) => {
    ctx.assertCurrent();
    if (typeof didOverride === 'string' && !isStagingDid(didOverride, profileId))
        throw new ReferralSelfTestError('not-available');
    const wallet = await ctx.initWallet(undefined, didOverride);
    if (!isStagingDid(wallet.id.did('web'), profileId))
        throw new ReferralSelfTestError('not-available');
    return wallet;
};

const findRecord = async <Record>(
    getPage: (cursor?: string) => Promise<{
        records: Record[];
        hasMore: boolean;
        cursor?: string | null | undefined;
    }>,
    matches: (record: Record) => boolean | Promise<boolean>
): Promise<Record | undefined> => {
    let cursor: string | undefined;
    for (let index = 0; index < PAGE_LIMIT; index++) {
        const page = await getPage(cursor);
        for (const record of page.records) {
            if (await matches(record)) return record;
        }
        if (!page.hasMore) return undefined;
        if (!page.cursor || page.cursor === cursor) break;
        cursor = page.cursor;
    }
    throw new ReferralSelfTestError('test-failed');
};

const getRecipient = async (ctx: ReferralSelfTestContext, learner: Wallet, profileId: string) => {
    const page = await learner.invoke.getManagedServiceProfiles({ id: profileId, limit: 2 });
    const recipient = page.records[0];
    if (
        page.hasMore ||
        page.records.length !== 1 ||
        recipient?.profileId !== profileId ||
        recipient.type !== 'organization' ||
        !recipient.did
    )
        throw new ReferralSelfTestError('not-available');
    return initStagingWallet(ctx, recipient.did, profileId);
};

const getIssuer = async (
    ctx: ReferralSelfTestContext,
    owner: Wallet,
    learner: Wallet,
    program: DirectReferralProgram
) => {
    if (program.outcomes.issuer === program.partner) return owner;
    const page = await learner.invoke.getAvailableProfiles({
        query: { profileId: program.outcomes.issuer },
        limit: 2,
    });
    const matches = page.records.filter(
        record => record.profile.profileId === program.outcomes.issuer
    );
    const issuer = matches[0]?.profile;
    if (page.hasMore || matches.length !== 1 || !issuer?.did)
        throw new ReferralSelfTestError('signer-unavailable');
    return initStagingWallet(ctx, issuer.did, program.outcomes.issuer);
};

const requireOwner = async (
    ctx: ReferralSelfTestContext,
    { program, contractUri, compiledContract, reviewedContract }: ReferralSelfTestInput,
    state?: ReferralSelfTestState
) => {
    if (!isStagingReferralContract(contractUri)) throw new ReferralSelfTestError('not-available');
    const reviewed =
        state?.versions ??
        (reviewedContract?.uri === contractUri
            ? {
                  contractVersion: reviewedContract.version,
                  audienceVersion: reviewedContract.audienceVersion ?? 0,
              }
            : undefined);
    if (!reviewed || !referralSelfTestExpectsWebhooks(program))
        throw new ReferralSelfTestError('not-available');
    const owner = await initStagingWallet(ctx, undefined, program.partner);
    const ownerDid = owner.id.did('web');
    if (state && state.ownerDid !== ownerDid) throw new ReferralSelfTestError('not-available');
    const contract = await owner.invoke.getContract(contractUri);
    const recipients = contract.recipients ?? [];
    if (
        contract.owner.profileId !== program.partner ||
        contract.owner.did !== ownerDid ||
        contract.referralProgram !== program.name ||
        contract.status !== 'active' ||
        contract.uri !== contractUri ||
        (contract.expiresAt && !(Date.parse(contract.expiresAt) > Date.now())) ||
        contract.version !== reviewed.contractVersion ||
        (contract.audienceVersion ?? 0) !== reviewed.audienceVersion ||
        recipients.length !== program.referrers.length ||
        !program.referrers.every(id =>
            recipients.some(
                recipient => recipient.profileId === id && isStagingDid(recipient.did, id)
            )
        ) ||
        (program.delivery?.readable &&
            !program.referrers.every(id =>
                contract.readableDeliveryRecipients?.some(
                    disclosure =>
                        disclosure.profileId === id &&
                        disclosure.enabled &&
                        disclosure.disclosureVersion === '2'
                )
            )) ||
        canonicalizeCredentialJson(ConsentFlowContractValidator.parse(contract.contract)) !==
            canonicalizeCredentialJson(ConsentFlowContractValidator.parse(compiledContract))
    )
        throw new ReferralSelfTestError('setup-changed');

    // The public contract lookup omits writers. Inspect the actual writer relationships as owner.
    const audience = await owner.invoke.reconcileReferralAudience({
        contractUri,
        recipients: program.referrers,
        expectedRecipients: program.referrers,
        dryRun: true,
    });
    const delegatedWriters = new Set(audience.writers.filter(writer => writer !== program.partner));
    const issuerMatches =
        program.outcomes.issuer === program.partner
            ? delegatedWriters.size === 0
            : delegatedWriters.size === 1 && delegatedWriters.has(program.outcomes.issuer);
    if (audience.changed || !issuerMatches) throw new ReferralSelfTestError('setup-changed');
    return { owner, ownerDid, versions: reviewed };
};

const fingerprint = async (values: Array<string | number | undefined>): Promise<string> => {
    const input = new TextEncoder().encode(JSON.stringify(values));
    const digest = await crypto.subtle.digest('SHA-256', input);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
};

const getSigningAuthority = async (
    issuer: Wallet,
    pinned?: ReferralSelfTestState['signingAuthority']
) => {
    const authorities = await issuer.invoke.getRegisteredSigningAuthorities();
    const candidates = pinned
        ? authorities.filter(authority => authority.relationship.name === pinned.name)
        : [authorities.find(authority => authority.relationship.isPrimary) ?? authorities[0]];
    for (const registered of candidates) {
        if (!registered) break;
        const { endpoint } = registered.signingAuthority;
        const { name, did } = registered.relationship;
        const signerFingerprint = await fingerprint([endpoint, did]);
        if (!pinned || pinned.fingerprint === signerFingerprint)
            return {
                authority: { name, endpoint },
                pin: { name, fingerprint: signerFingerprint },
            };
    }
    throw new ReferralSelfTestError(pinned ? 'setup-changed' : 'signer-unavailable');
};

const requireTemplate = async (issuer: Wallet, category: string, templateUri: string) => {
    if (!isStagingResource(templateUri, 'boost'))
        throw new ReferralSelfTestError('template-unavailable');
    const template = await issuer.invoke.getBoost(templateUri);
    if (
        template.uri !== templateUri ||
        template.status !== 'LIVE' ||
        template.category !== category
    )
        throw new ReferralSelfTestError('template-unavailable');
};

export const listReferralSelfTestTemplates = async (
    ctx: ReferralSelfTestContext,
    input: ReferralSelfTestInput
) => {
    const { owner } = await requireOwner(ctx, input);
    const learner = await initStagingWallet(ctx, true);
    const issuer = await getIssuer(ctx, owner, learner, input.program);
    await getSigningAuthority(issuer);
    const page = await issuer.invoke.getPaginatedBoosts({
        limit: 100,
        query: { category: input.program.outcomes.category, status: 'LIVE' },
    });
    return page.records
        .filter(
            template =>
                isStagingResource(template.uri, 'boost') &&
                template.status === 'LIVE' &&
                template.category === input.program.outcomes.category
        )
        .map(({ uri, name }) => ({ uri, name: name || uri }));
};

export const referralSelfTestExpectsWebhooks = (program: DirectReferralProgram): boolean =>
    Boolean(program.delivery?.webhookEnv || program.delivery?.webhook);

const inspectReferrerWebhooks = async (
    ctx: ReferralSelfTestContext,
    learner: Wallet,
    program: DirectReferralProgram,
    pinned?: ReferralSelfTestState['webhooks']
) =>
    Promise.all(
        program.referrers.map(async referrerProfileId => {
            const recipient = await getRecipient(ctx, learner, referrerProfileId);
            const name = `Referral: ${program.name}`;
            const integrations = await recipient.invoke.getIntegrations({
                query: { name },
                limit: 2,
            });
            const [integration] = integrations.records;
            if (
                integrations.hasMore ||
                integrations.records.length !== 1 ||
                integration?.name !== name
            )
                throw new ReferralSelfTestError('webhook-failed');
            const status = await recipient.invoke.getIntegrationWebhook(integration.id);
            if (
                !status.webhookUrl ||
                !status.hasSecret ||
                !status.contractEventsEnabledAt ||
                (program.delivery?.webhook && program.delivery.webhook !== status.webhookUrl) ||
                (!pinned && (status.state !== 'active' || !status.lastSuccessAt))
            )
                throw new ReferralSelfTestError('webhook-failed');

            // A webhook URL may contain credentials. Persist only a digest of its configuration.
            const configFingerprint = await fingerprint([
                status.webhookUrl,
                status.contractEventsEnabledAt,
                status.secretVersion,
            ]);
            const pin = { referrerProfileId, integrationId: integration.id, configFingerprint };
            if (
                pinned &&
                !pinned.some(
                    prior =>
                        prior.referrerProfileId === pin.referrerProfileId &&
                        prior.integrationId === pin.integrationId &&
                        prior.configFingerprint === pin.configFingerprint
                )
            )
                throw new ReferralSelfTestError('setup-changed');
            return { recipient, pin };
        })
    );

export const startReferralSelfTest = async (
    ctx: ReferralSelfTestContext,
    input: ReferralSelfTestInput,
    templateUri: string,
    externalReferenceId = `referral-self-test-${crypto.randomUUID()}`
): Promise<ReferralSelfTestState> => {
    const { program, contractUri } = input;
    const { owner, ownerDid, versions } = await requireOwner(ctx, input);
    const learner = await initStagingWallet(ctx, true);
    const learnerProfile = await learner.invoke.getProfile();
    if (
        !learnerProfile ||
        learnerProfile.type === 'organization' ||
        learnerProfile.type === 'service' ||
        learnerProfile.profileId === program.partner ||
        program.referrers.includes(learnerProfile.profileId)
    )
        throw new ReferralSelfTestError('not-available');

    const issuer = await getIssuer(ctx, owner, learner, program);
    await requireTemplate(issuer, program.outcomes.category, templateUri);
    await getSigningAuthority(issuer);
    const referrers = await inspectReferrerWebhooks(ctx, learner, program);
    const sender = referrers[0]?.recipient;
    if (!sender) throw new ReferralSelfTestError('not-available');
    const consent = await owner.invoke.getConsentStatus(contractUri, learnerProfile.profileId);
    if (consent.currentVersion !== versions.contractVersion)
        throw new ReferralSelfTestError('setup-changed');

    let requestId: string;
    if (consent.status === 'live') {
        // A pending invitation can have been accepted while its response was lost.
        const matching = await findRecord(
            cursor =>
                learner.invoke.getConsentedContracts({ limit: 25, ...(cursor && { cursor }) }),
            terms =>
                terms.contract.uri === contractUri &&
                terms.status === 'live' &&
                terms.consentedVersion === versions.contractVersion &&
                terms.referral?.requestedBy === program.referrers[0] &&
                terms.referral.externalReferenceId === externalReferenceId
        );
        if (!matching?.referral) throw new ReferralSelfTestError('existing-consent');
        requestId = matching.referral.requestId;
    } else {
        if (consent.status !== 'not_consented' && consent.status !== 'withdrawn')
            throw new ReferralSelfTestError('existing-consent');
        ctx.assertCurrent();
        const request = await sender.invoke.sendContractRequest({
            contractUri,
            targetProfileId: learnerProfile.profileId,
            externalReferenceId,
        });
        if (request.status !== 'pending') throw new ReferralSelfTestError('existing-consent');
        requestId = request.requestId;
    }
    return {
        phase: 'awaiting-consent',
        ownerDid,
        versions,
        webhooks: referrers.map(({ pin }) => pin),
        learnerProfileId: learnerProfile.profileId,
        learnerDid: learner.id.did('web'),
        requestId,
        externalReferenceId,
        templateUri,
    };
};

const matchingCredential = (value: unknown, expected: string): boolean => {
    const parsed = VCValidator.safeParse(value);
    return parsed.success && canonicalizeCredentialJson(value) === expected;
};

const checkOutcomeVisibility = async (
    recipient: Wallet,
    input: ReferralSelfTestInput,
    state: ReferralSelfTestState,
    termsUri: string,
    expected: string
) => {
    const category = input.program.outcomes.category;
    if (input.program.delivery?.readable) {
        return findRecord(
            cursor =>
                recipient.invoke.getReadableDeliveryData({
                    contractUri: input.contractUri,
                    did: state.learnerDid,
                    limit: 25,
                    ...(cursor && { cursor }),
                }),
            record =>
                record.status === 'readable' &&
                record.category === category &&
                matchingCredential(record.fullCredential, expected)
        );
    }

    const consent = await findRecord(
        cursor =>
            recipient.invoke.getConsentFlowDataForDid(state.learnerDid, {
                limit: 25,
                query: { credentials: { categories: { [category]: true } } },
                ...(cursor && { cursor }),
            }),
        record =>
            record.contractUri === input.contractUri &&
            record.termsUri === termsUri &&
            record.status === 'live'
    );
    for (const record of consent?.credentials ?? []) {
        if (
            record.category === category &&
            matchingCredential(await recipient.read.get(record.uri), expected)
        )
            return record;
    }
    return undefined;
};

const confirmWebhook = async (
    ctx: ReferralSelfTestContext,
    learner: Wallet,
    recipient: Wallet,
    pin: ReferralSelfTestState['webhooks'][number],
    input: ReferralSelfTestInput,
    state: ReferralSelfTestState,
    termsUri: string,
    sharedUri: string
): Promise<DeliveryReceipt | undefined> => {
    let receipt: DeliveryReceipt | undefined;
    await findRecord(
        cursor =>
            learner.invoke.getConsentFlowTransactions(termsUri, {
                query: { action: 'sync' },
                limit: 25,
                ...(cursor && { cursor }),
            }),
        async transaction => {
            if (
                !transaction.terms?.read?.credentials?.categories?.[
                    input.program.outcomes.category
                ]?.shared?.includes(sharedUri)
            )
                return false;

            const delivery = await ctx.getWebhookDelivery(
                recipient,
                pin.integrationId,
                transaction.id
            );
            // Some matching syncs never produced a deliverable event. Look for one that did.
            if (!delivery || delivery.state === 'none') return false;
            if (
                delivery.type !== 'credentials_synced' ||
                delivery.requestId !== state.requestId ||
                delivery.contractUri !== input.contractUri ||
                delivery.termsUri !== termsUri ||
                delivery.state === 'failed' ||
                delivery.state === 'rejected'
            )
                throw new ReferralSelfTestError('webhook-failed');

            // Wait for a newer matching delivery instead of hiding it behind an older success.
            if (delivery.state === 'delivered')
                receipt = {
                    referrerProfileId: pin.referrerProfileId,
                    integrationId: pin.integrationId,
                    eventId: transaction.id,
                    deliveryKey: delivery.deliveryKey,
                    sharedOutcomeUri: sharedUri,
                };
            return true;
        }
    );
    return receipt;
};

export const advanceReferralSelfTest = async (
    ctx: ReferralSelfTestContext,
    input: ReferralSelfTestInput,
    state: ReferralSelfTestState,
    saveBeforeIssuing: (state: ReferralSelfTestState) => void
): Promise<ReferralSelfTestState> => {
    if (state.phase === 'ended') return state;
    const { program, contractUri } = input;
    const { owner, versions } = await requireOwner(ctx, input, state);
    const learner = await initStagingWallet(ctx, true, state.learnerProfileId);
    if (learner.id.did('web') !== state.learnerDid)
        throw new ReferralSelfTestError('not-available');
    const issuer = await getIssuer(ctx, owner, learner, program);
    if (state.webhooks.length !== program.referrers.length)
        throw new ReferralSelfTestError('setup-changed');
    const referrers = await inspectReferrerWebhooks(ctx, learner, program, state.webhooks);
    const sender = referrers[0]?.recipient;
    if (!sender) throw new ReferralSelfTestError('setup-changed');

    const request = await sender.invoke.getContractRequest(contractUri, state.requestId);
    if (
        !request ||
        request.externalReferenceId !== state.externalReferenceId ||
        !('profile' in request.target) ||
        request.target.profile.profileId !== state.learnerProfileId
    )
        return { ...state, phase: 'ended' };
    if (request.status === 'pending') return state;
    if (request.status !== 'accepted') return { ...state, phase: 'ended' };
    const consent = await findRecord(
        cursor => learner.invoke.getConsentedContracts({ limit: 25, ...(cursor && { cursor }) }),
        terms =>
            terms.contract.uri === contractUri &&
            terms.referral?.requestId === state.requestId &&
            terms.referral.requestedBy === program.referrers[0] &&
            terms.referral.externalReferenceId === state.externalReferenceId
    );
    const consentStatus = await owner.invoke.getConsentStatus(contractUri, state.learnerProfileId);
    if (
        !consent ||
        consent.status !== 'live' ||
        consent.consentedVersion !== versions.contractVersion ||
        (state.termsUri && consent.uri !== state.termsUri) ||
        consentStatus.status !== 'live' ||
        consentStatus.needsReconsent ||
        consentStatus.consentedVersion !== versions.contractVersion ||
        consentStatus.currentVersion !== versions.contractVersion
    )
        return { ...state, phase: 'ended' };

    if (state.phase === 'awaiting-consent' || state.phase === 'outcome-unconfirmed') {
        const canSuggest =
            consent.terms.write.credentials.categories[program.outcomes.category] &&
            !consent.terms.deniedWriters?.includes(program.outcomes.issuer);
        if (!canSuggest) throw new ReferralSelfTestError('not-available');
        await requireTemplate(issuer, program.outcomes.category, state.templateUri);
        const signer = await getSigningAuthority(issuer, state.signingAuthority);
        ctx.assertCurrent();
        // Persist the exact input before sending so a lost response can safely reuse the attempt.
        const unconfirmed = {
            ...state,
            phase: 'outcome-unconfirmed' as const,
            termsUri: consent.uri,
            signingAuthority: signer.pin,
        };
        saveBeforeIssuing(unconfirmed);
        try {
            const outcomeUri = await issuer.invoke
                .getLCNClient()
                .contracts.writeCredentialToContractViaSigningAuthority.mutate({
                    contractUri,
                    did: state.learnerDid,
                    boostUri: state.templateUri,
                    signingAuthority: signer.authority,
                    mode: 'suggest',
                    referralSelfTest: {
                        requestId: state.requestId,
                        termsUri: consent.uri,
                        ...versions,
                    },
                });
            if (!isStagingResource(outcomeUri, 'credential'))
                throw new ReferralSelfTestError('not-available');
            return { ...unconfirmed, phase: 'awaiting-outcome-share', outcomeUri };
        } catch {
            // Only replay through the server's durable per-request claim.
            return unconfirmed;
        }
    }

    if (!state.outcomeUri) throw new ReferralSelfTestError('test-failed');
    const original = await learner.read.get(state.outcomeUri);
    if (!VCValidator.safeParse(original).success) return state;
    const expected = canonicalizeCredentialJson(original);
    const deliveries = await Promise.all(
        referrers.map(async ({ recipient, pin }) => {
            const visible = await checkOutcomeVisibility(
                recipient,
                input,
                state,
                consent.uri,
                expected
            );
            return visible
                ? confirmWebhook(
                      ctx,
                      learner,
                      recipient,
                      pin,
                      input,
                      state,
                      consent.uri,
                      visible.uri
                  )
                : null;
        })
    );
    ctx.assertCurrent();
    if (deliveries.includes(null)) return { ...state, phase: 'awaiting-outcome-share' };
    if (!deliveries.every((receipt): receipt is DeliveryReceipt => Boolean(receipt)))
        return { ...state, phase: 'awaiting-webhook' };
    return { ...state, phase: 'complete', deliveries };
};
