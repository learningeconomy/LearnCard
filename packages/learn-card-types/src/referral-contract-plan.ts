import type {
    ConsentFlowContract,
    ConsentFlowContractChanges,
    ConsentFlowContractDetails,
    ConsentFlowContractUpdateResult,
    ConsentFlowContractWriteCategory,
    PaginatedConsentFlowContracts,
    ReferralAudienceContractUpdate,
    ReferralAudienceInput,
    ReferralAudienceResult,
} from './lcn';
import type { ReferralProgram } from './referral-org-spec';

type ContractChanges = ConsentFlowContractChanges &
    NonNullable<ConsentFlowContractChanges['contract']>;

export interface ReferralContractActor {
    getContracts: (options: {
        cursor?: string;
        limit: number;
    }) => Promise<PaginatedConsentFlowContracts>;
    getContract: (uri: string) => Promise<ConsentFlowContractDetails>;
    createContract: (input: {
        referralProgram: string;
        name: string;
        contract: ConsentFlowContract;
        writers: string[];
        recipients: string[];
    }) => Promise<string>;
    reconcileReferralAudience: (input: ReferralAudienceInput) => Promise<ReferralAudienceResult>;
    updateContract: (
        uri: string,
        changes: ContractChanges,
        options: {
            reason: string;
            expectedVersion: number;
            dryRun?: boolean;
            referralAudience?: ReferralAudienceContractUpdate;
        }
    ) => Promise<ConsentFlowContractUpdateResult>;
}

export interface ReferralContractPlan {
    kind: 'create' | 'update' | 'unchanged' | 'frozen';
    uri?: string;
    current?: ConsentFlowContractDetails;
    recipientsFrozen: boolean;
    outcomeIssuerFrozen: boolean;
    currentOutcomeIssuer?: string;
    frozenChange?: ReferralFrozenChange;
    changesAudience: boolean;
    changesOutcomeIssuer: boolean;
    changesTerms: boolean;
    requiresConsent: boolean;
    affectedUsers?: number;
    publish: (publisher?: ReferralContractActor, allowReconsent?: boolean) => Promise<string>;
}

export class ReferralContractPlanError extends Error {}

export type ReferralFrozenChange =
    'recipients' | 'outcome-issuer' | 'recipients-and-outcome-issuer';

export interface ReferralProgramLocks {
    uri?: string;
    recipients: string[];
    recipientsFrozen: boolean;
    outcomeIssuerFrozen: boolean;
    currentOutcomeIssuer?: string;
}

type Scope = ConsentFlowContractWriteCategory;
type Scopes = Record<string, Scope>;

const scopesEqual = (current: Scope | undefined, wanted: Scope | undefined): boolean => {
    if (!current || !wanted) return current === wanted;
    const entries = Object.entries(current);
    return (
        entries.length === Object.keys(wanted).length &&
        entries.every(
            ([key, value]) =>
                Object.prototype.hasOwnProperty.call(wanted, key) &&
                wanted[key as keyof Scope] === value
        )
    );
};

const patchScopes = (current: Scopes, wanted: Scopes): Record<string, Scope | null> =>
    Object.fromEntries(
        [...new Set([...Object.keys(current), ...Object.keys(wanted)])]
            .filter(key => !scopesEqual(current[key], wanted[key]))
            .map(key => [key, wanted[key] ?? null])
    );

const findProgramContract = async (
    owner: ReferralContractActor,
    name: string
): Promise<string | undefined> => {
    let cursor: string | undefined;
    let uri: string | undefined;
    for (;;) {
        const page = await owner.getContracts({
            limit: 100,
            ...(cursor !== undefined && { cursor }),
        });
        for (const contract of page.records.filter(
            record => record.referralProgram === name || record.name === name
        )) {
            if (uri)
                throw new ReferralContractPlanError(
                    `More than one owned contract is named "${name}". Resolve the ambiguity before applying.`
                );
            uri = contract.uri;
        }
        if (!page.hasMore) return uri;
        if (!page.cursor || page.cursor === cursor)
            throw new ReferralContractPlanError('Incomplete contract listing.');
        cursor = page.cursor;
    }
};

export const REFERRAL_RECIPIENTS_FROZEN_MESSAGE =
    'Recipients are frozen after first consent. This needs a new contract.';

export const REFERRAL_OUTCOME_ISSUER_FROZEN_MESSAGE =
    'The outcome issuer is frozen after first consent. This needs a new contract.';

export const referralFrozenChangeMessage = (change: ReferralFrozenChange): string => {
    if (change === 'recipients-and-outcome-issuer')
        return 'Recipients and the outcome issuer are frozen after first consent. This needs a new contract.';
    return change === 'recipients'
        ? REFERRAL_RECIPIENTS_FROZEN_MESSAGE
        : REFERRAL_OUTCOME_ISSUER_FROZEN_MESSAGE;
};

const getOwnedReferralContract = async (
    owner: ReferralContractActor,
    partner: string,
    name: string
): Promise<{ uri: string; current: ConsentFlowContractDetails } | undefined> => {
    const uri = await findProgramContract(owner, name);
    if (!uri) return;

    const current = await owner.getContract(uri);
    if (current.owner.profileId !== partner || current.status !== 'active')
        throw new ReferralContractPlanError(`Expected an active contract owned by ${partner}.`);
    if (current.referralProgram !== name)
        throw new ReferralContractPlanError(
            `An existing contract named "${name}" was not created for this referral program. Choose a unique program name.`
        );
    return { uri, current };
};

const getOutcomeIssuer = (owner: string, writers: string[]): string | undefined => {
    const delegated = [...new Set(writers.filter(writer => writer !== owner))];
    if (delegated.length > 1) return;
    return delegated[0] ?? owner;
};

/** Inspect the saved program's first-consent locks without compiling or changing its terms. */
export const inspectReferralProgramLocks = async (
    owner: ReferralContractActor,
    partner: string,
    name: string
): Promise<ReferralProgramLocks> => {
    const existing = await getOwnedReferralContract(owner, partner, name);
    if (!existing) return { recipients: [], recipientsFrozen: false, outcomeIssuerFrozen: false };
    const { uri, current } = existing;
    const recipients = current.recipients?.map(recipient => recipient.profileId) ?? [];
    const audience = await owner.reconcileReferralAudience({
        contractUri: uri,
        recipients,
        expectedRecipients: recipients,
        dryRun: true,
    });
    const currentOutcomeIssuer = Object.keys(current.contract.write.credentials.categories).length
        ? getOutcomeIssuer(partner, audience.writers)
        : undefined;
    return {
        uri,
        recipients,
        recipientsFrozen: audience.frozen,
        outcomeIssuerFrozen: audience.frozen,
        ...(currentOutcomeIssuer !== undefined && { currentOutcomeIssuer }),
    };
};

/** Inspect one referral program, then publish with the reviewed contract version and audience. */
export const prepareReferralContract = async (
    owner: ReferralContractActor,
    program: ReferralProgram,
    contract: ConsentFlowContract
): Promise<ReferralContractPlan> => {
    const { name, partner, referrers: recipients, outcomes } = program;
    const direct = outcomes.mode !== 'learner-uploaded';
    const writers = direct && outcomes.issuer !== partner ? [outcomes.issuer] : [];
    const existing = await getOwnedReferralContract(owner, partner, name);
    if (!existing)
        return {
            kind: 'create',
            recipientsFrozen: false,
            outcomeIssuerFrozen: false,
            changesAudience: true,
            changesOutcomeIssuer: true,
            changesTerms: true,
            requiresConsent: false,
            publish: (publisher = owner) =>
                publisher.createContract({
                    referralProgram: name,
                    name,
                    contract,
                    writers,
                    recipients,
                }),
        };

    const { uri, current } = existing;
    // Readable-delivery setup can change disclosure without changing membership.
    const audienceInput = {
        contractUri: uri,
        recipients,
        expectedRecipients: current.recipients?.map(recipient => recipient.profileId) ?? [],
    };
    const audience = await owner.reconcileReferralAudience({ ...audienceInput, dryRun: true });
    const currentDirect =
        Object.keys(current.contract.write.credentials.categories).length > 0 ||
        audience.writers.length > 0;
    if (direct !== currentDirect)
        throw new ReferralContractPlanError(
            direct
                ? 'Changing a learner-uploaded referral to direct issuance is unsupported. Use a new program name and a dedicated recipient.'
                : 'Changing a direct-issuance referral to learner uploads is unsupported. Use a new program name and a dedicated recipient.'
        );
    const currentOutcomeIssuer = currentDirect
        ? getOutcomeIssuer(partner, audience.writers)
        : undefined;
    const changesOutcomeIssuer = direct && currentOutcomeIssuer !== outcomes.issuer;
    const base = {
        uri,
        current,
        recipientsFrozen: audience.frozen,
        outcomeIssuerFrozen: audience.frozen,
        ...(currentOutcomeIssuer !== undefined && { currentOutcomeIssuer }),
        changesAudience: audience.changed,
        changesOutcomeIssuer,
    };
    if (audience.frozen && (audience.changed || changesOutcomeIssuer)) {
        const frozenChange: ReferralFrozenChange = audience.changed
            ? changesOutcomeIssuer
                ? 'recipients-and-outcome-issuer'
                : 'recipients'
            : 'outcome-issuer';
        return {
            ...base,
            kind: 'frozen',
            frozenChange,
            changesTerms: false,
            requiresConsent: false,
            publish: async () => {
                throw new ReferralContractPlanError(referralFrozenChangeMessage(frozenChange));
            },
        };
    }

    if (
        !direct &&
        audience.frozen &&
        recipients.some(
            id =>
                !current.readableDeliveryRecipients?.some(
                    recipient =>
                        recipient.profileId === id &&
                        recipient.enabled &&
                        recipient.disclosureVersion === '2'
                )
        )
    )
        throw new ReferralContractPlanError(
            'This referral has already received consent without the required v2 delegation. Use a new contract and a v2 recipient.'
        );

    const read = patchScopes(
        current.contract.read.credentials.categories,
        contract.read.credentials.categories
    );
    const personal = patchScopes(current.contract.read.personal, contract.read.personal);
    const write = patchScopes(
        current.contract.write.credentials.categories,
        contract.write.credentials.categories
    );
    const writePersonal = patchScopes(current.contract.write.personal, contract.write.personal);
    // An omitted list preserves the existing trust policy. An explicit empty list clears it.
    const wantedIssuers = contract.expectedIssuers && new Set(contract.expectedIssuers);
    const currentIssuers = new Set(current.contract.expectedIssuers);
    const changesExpectedIssuers =
        wantedIssuers !== undefined &&
        (wantedIssuers.size !== currentIssuers.size ||
            [...wantedIssuers].some(issuer => !currentIssuers.has(issuer)));
    const changesTerms =
        current.name !== name ||
        changesOutcomeIssuer ||
        changesExpectedIssuers ||
        [read, personal, write, writePersonal].some(part => Object.keys(part).length > 0);
    const delta: ContractChanges = {
        ...(current.name !== name && { name }),
        read: { personal, credentials: { categories: read } },
        write: { personal: writePersonal, credentials: { categories: write } },
        ...(changesOutcomeIssuer && { writers }),
        ...(changesExpectedIssuers && { contract: { expectedIssuers: contract.expectedIssuers } }),
    };
    const options = {
        reason:
            program.reason ?? 'The information requested for this referral program has changed.',
        expectedVersion: current.version,
    };
    const preview = changesTerms
        ? await owner.updateContract(uri, delta, { ...options, dryRun: true })
        : undefined;
    const requiresConsent = preview?.kind === 'requires_consent';

    return {
        ...base,
        kind: changesTerms || audience.changed ? 'update' : 'unchanged',
        changesTerms,
        requiresConsent,
        ...(preview && { affectedUsers: preview.affectedUsers }),
        publish: async (publisher = owner, allowReconsent = false) => {
            if (requiresConsent && !allowReconsent)
                throw new ReferralContractPlanError(
                    `This update requires fresh consent from ${preview.affectedUsers} learners.`
                );
            if (changesTerms)
                await publisher.updateContract(uri, delta, {
                    ...options,
                    ...(audience.changed && {
                        referralAudience: {
                            recipients,
                            expectedRecipients: audienceInput.expectedRecipients,
                            allowReconsent,
                        },
                    }),
                });
            else if (audience.changed)
                await publisher.reconcileReferralAudience({ ...audienceInput, dryRun: false });
            return uri;
        },
    };
};
