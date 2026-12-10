import { z } from 'zod';
import {
    VCValidator,
    type DirectReferralProgram,
    type IntegrationEventType,
} from '@learncard/types';
import { canonicalizeCredentialJson } from '@learncard/helpers';
import { LEARNCARD_NETWORK_STAGING_URL } from 'learn-card-base/constants/Networks';
import type { useWallet } from 'learn-card-base';

type InitializeWallet = ReturnType<typeof useWallet>['initWallet'];
type Wallet = Awaited<ReturnType<InitializeWallet>>;

const NETWORK_HOST = new URL(LEARNCARD_NETWORK_STAGING_URL).host;
const STAGING_DID_PREFIX = `did:web:${NETWORK_HOST}:users:`;
const PAGE_LIMIT = 10;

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
    learnerProfileId: z.string(),
    learnerDid: z.string(),
    requestId: z.string(),
    externalReferenceId: z.string(),
    templateUri: z.string(),
    outcomeUri: z.string().optional(),
    webhookDeliveryKeys: z.array(z.string()).optional(),
});

export type ReferralSelfTestState = z.infer<typeof ReferralSelfTestStateValidator>;

export type ReferralSelfTestErrorCode =
    | 'not-available'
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

interface WebhookDelivery {
    state: 'none' | 'pending' | 'delivered' | 'rejected' | 'failed';
    deliveryKey: string;
    requestId?: string | undefined;
    contractUri: string;
    termsUri?: string | undefined;
    type: IntegrationEventType;
}

export interface ReferralSelfTestContext {
    initWallet: InitializeWallet;
    assertCurrent: () => void;
    getWebhookDelivery: (
        recipient: Wallet,
        integrationId: string,
        eventId: string
    ) => Promise<WebhookDelivery | null>;
}

type ReferralSelfTestInput = {
    program: DirectReferralProgram;
    contractUri: string;
};

const isStagingResource = (uri: string, resource: 'contract' | 'boost'): boolean => {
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
    { program, contractUri }: ReferralSelfTestInput,
    ownerDid?: string
) => {
    if (!isStagingReferralContract(contractUri)) throw new ReferralSelfTestError('not-available');
    const owner = await initStagingWallet(ctx, ownerDid, program.partner);
    const contract = await owner.invoke.getContract(contractUri);
    const recipients = new Set(contract.recipients?.map(recipient => recipient.profileId));
    if (
        contract.owner.profileId !== program.partner ||
        contract.referralProgram !== program.name ||
        contract.status !== 'active' ||
        contract.uri !== contractUri ||
        (contract.expiresAt && !(Date.parse(contract.expiresAt) > Date.now())) ||
        recipients.size !== program.referrers.length ||
        !program.referrers.every(id => recipients.has(id)) ||
        !contract.contract.write.credentials.categories[program.outcomes.category] ||
        (program.outcomes.issuer !== program.partner &&
            !contract.writers?.some(writer => writer.profileId === program.outcomes.issuer))
    )
        throw new ReferralSelfTestError('not-available');
    return owner;
};

const getSigningAuthority = async (issuer: Wallet) => {
    const authorities = await issuer.invoke.getRegisteredSigningAuthorities();
    const registered =
        authorities.find(authority => authority.relationship.isPrimary) ?? authorities[0];
    if (!registered) throw new ReferralSelfTestError('signer-unavailable');
    return {
        name: registered.relationship.name,
        endpoint: registered.signingAuthority.endpoint,
    };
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
    const owner = await requireOwner(ctx, input);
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

export const startReferralSelfTest = async (
    ctx: ReferralSelfTestContext,
    input: ReferralSelfTestInput,
    templateUri: string,
    externalReferenceId = `referral-self-test-${crypto.randomUUID()}`
): Promise<ReferralSelfTestState> => {
    const { program, contractUri } = input;
    const owner = await requireOwner(ctx, input);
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
    const consent = await owner.invoke.getConsentStatus(contractUri, learnerProfile.profileId);
    if (consent.status !== 'not_consented' && consent.status !== 'withdrawn')
        throw new ReferralSelfTestError('existing-consent');

    const referrerId = program.referrers[0];
    if (!referrerId) throw new ReferralSelfTestError('not-available');
    const sender = await getRecipient(ctx, learner, referrerId);
    ctx.assertCurrent();
    const request = await sender.invoke.sendContractRequest({
        contractUri,
        targetProfileId: learnerProfile.profileId,
        externalReferenceId,
    });
    if (request.status !== 'pending') throw new ReferralSelfTestError('existing-consent');
    return {
        phase: 'awaiting-consent',
        ownerDid: owner.id.did('web'),
        learnerProfileId: learnerProfile.profileId,
        learnerDid: learner.id.did('web'),
        requestId: request.requestId,
        externalReferenceId,
        templateUri,
    };
};

const matchingCredential = (value: unknown, expected: string): boolean => {
    const parsed = VCValidator.safeParse(value);
    return parsed.success && canonicalizeCredentialJson(parsed.data) === expected;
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
    recipient: Wallet,
    input: ReferralSelfTestInput,
    state: ReferralSelfTestState,
    termsUri: string,
    eventId: string
): Promise<string | undefined> => {
    const name = `Referral: ${input.program.name}`;
    const integrations = await recipient.invoke.getIntegrations({ query: { name }, limit: 2 });
    const integration = integrations.records[0];
    if (integrations.hasMore || integrations.records.length !== 1 || integration?.name !== name)
        throw new ReferralSelfTestError('webhook-failed');
    const delivery = await ctx.getWebhookDelivery(recipient, integration.id, eventId);
    if (!delivery) return undefined;
    if (
        delivery.type !== 'credentials_synced' ||
        delivery.requestId !== state.requestId ||
        delivery.contractUri !== input.contractUri ||
        delivery.termsUri !== termsUri ||
        delivery.state === 'failed' ||
        delivery.state === 'rejected' ||
        delivery.state === 'none'
    )
        throw new ReferralSelfTestError('webhook-failed');
    return delivery.state === 'delivered' ? delivery.deliveryKey : undefined;
};

export const advanceReferralSelfTest = async (
    ctx: ReferralSelfTestContext,
    input: ReferralSelfTestInput,
    state: ReferralSelfTestState,
    saveBeforeIssuing: (state: ReferralSelfTestState) => void
): Promise<ReferralSelfTestState> => {
    if (
        state.phase === 'ended' ||
        state.phase === 'outcome-unconfirmed' ||
        state.phase === 'complete'
    )
        return state;
    const { program, contractUri } = input;
    const owner = await requireOwner(ctx, input, state.ownerDid);
    const learner = await initStagingWallet(ctx, true, state.learnerProfileId);
    if (learner.id.did('web') !== state.learnerDid)
        throw new ReferralSelfTestError('not-available');

    const request = await owner.invoke.getContractRequest(contractUri, state.requestId);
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
        consentStatus.status !== 'live' ||
        consentStatus.needsReconsent
    )
        return { ...state, phase: 'ended' };

    if (state.phase === 'awaiting-consent') {
        const canSuggest =
            consent.terms.write.credentials.categories[program.outcomes.category] &&
            !consent.terms.deniedWriters?.includes(program.outcomes.issuer);
        if (!canSuggest) throw new ReferralSelfTestError('not-available');
        const issuer = await getIssuer(ctx, owner, learner, program);
        await requireTemplate(issuer, program.outcomes.category, state.templateUri);
        const signingAuthority = await getSigningAuthority(issuer);
        ctx.assertCurrent();
        // A lost acknowledgement must not issue the same outcome twice.
        const unconfirmed = { ...state, phase: 'outcome-unconfirmed' as const };
        saveBeforeIssuing(unconfirmed);
        try {
            const outcomeUri = await issuer.invoke
                .getLCNClient()
                .contracts.writeCredentialToContractViaSigningAuthority.mutate({
                    contractUri,
                    did: state.learnerDid,
                    boostUri: state.templateUri,
                    signingAuthority,
                    mode: 'suggest',
                });
            return { ...state, phase: 'awaiting-outcome-share', outcomeUri };
        } catch {
            // The response is the only way to identify this specific issuance.
            return unconfirmed;
        }
    }

    if (!state.outcomeUri) throw new ReferralSelfTestError('test-failed');
    const original = VCValidator.safeParse(await learner.read.get(state.outcomeUri));
    if (!original.success) return state;
    const expected = canonicalizeCredentialJson(original.data);
    const webhookConfigured = referralSelfTestExpectsWebhooks(program);
    const webhookDeliveryKeys = [];
    for (const referrerId of program.referrers) {
        const recipient = await getRecipient(ctx, learner, referrerId);
        const visible = await checkOutcomeVisibility(
            recipient,
            input,
            state,
            consent.uri,
            expected
        );
        if (!visible) return { ...state, phase: 'awaiting-outcome-share' };
        if (webhookConfigured) {
            const sync = await findRecord(
                cursor =>
                    learner.invoke.getConsentFlowTransactions(consent.uri, {
                        query: { action: 'sync' },
                        limit: 25,
                        ...(cursor && { cursor }),
                    }),
                transaction =>
                    Boolean(
                        transaction.terms?.read?.credentials?.categories?.[
                            program.outcomes.category
                        ]?.shared?.includes(visible.uri)
                    )
            );
            if (!sync) return { ...state, phase: 'awaiting-webhook' };
            const deliveryKey = await confirmWebhook(
                ctx,
                recipient,
                input,
                state,
                consent.uri,
                sync.id
            );
            if (!deliveryKey) return { ...state, phase: 'awaiting-webhook' };
            webhookDeliveryKeys.push(deliveryKey);
        }
    }
    return { ...state, phase: 'complete', webhookDeliveryKeys };
};
