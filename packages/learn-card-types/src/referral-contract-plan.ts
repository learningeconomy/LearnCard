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
    changesAudience: boolean;
    changesTerms: boolean;
    requiresConsent: boolean;
    affectedUsers?: number;
    publish: (publisher?: ReferralContractActor, allowReconsent?: boolean) => Promise<string>;
}

export class ReferralContractPlanError extends Error {}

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

/** Inspect one referral program, then publish with the reviewed contract version and audience. */
export const prepareReferralContract = async (
    owner: ReferralContractActor,
    program: ReferralProgram,
    contract: ConsentFlowContract
): Promise<ReferralContractPlan> => {
    const { name, partner, referrers: recipients } = program;
    const writers = program.outcomes.issuer === partner ? [] : [program.outcomes.issuer];
    const uri = await findProgramContract(owner, name);
    if (!uri)
        return {
            kind: 'create',
            recipientsFrozen: false,
            changesAudience: true,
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

    const current = await owner.getContract(uri);
    if (current.owner.profileId !== partner || current.status !== 'active')
        throw new ReferralContractPlanError(`Expected an active contract owned by ${partner}.`);
    if (current.referralProgram !== name)
        throw new ReferralContractPlanError(
            `An existing contract named "${name}" was not created for this referral program. Choose a unique program name.`
        );

    // Readable-delivery setup can change disclosure without changing membership.
    const audienceInput = {
        contractUri: uri,
        recipients,
        expectedRecipients: current.recipients?.map(recipient => recipient.profileId) ?? [],
    };
    const audience = await owner.reconcileReferralAudience({ ...audienceInput, dryRun: true });
    const base = {
        uri,
        current,
        recipientsFrozen: audience.frozen,
        changesAudience: audience.changed,
    };
    if (audience.changed && audience.frozen)
        return {
            ...base,
            kind: 'frozen',
            changesTerms: false,
            requiresConsent: false,
            publish: async () => {
                throw new ReferralContractPlanError(REFERRAL_RECIPIENTS_FROZEN_MESSAGE);
            },
        };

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
    const currentWriters = [...audience.writers].sort();
    const nextWriters = [...writers].sort();
    const writersChanged =
        currentWriters.length !== nextWriters.length ||
        currentWriters.some((id, index) => id !== nextWriters[index]);
    const changesTerms =
        current.name !== name ||
        writersChanged ||
        [read, personal, write, writePersonal].some(part => Object.keys(part).length > 0);
    const delta: ContractChanges = {
        ...(current.name !== name && { name }),
        read: { personal, credentials: { categories: read } },
        write: { personal: writePersonal, credentials: { categories: write } },
        ...(writersChanged && { writers }),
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
