import type { LCALearnCard } from '@learncard/lca-api-plugin';
import { requestProfileFields, type ConsentFlowContract } from '@learncard/types';
import { isDeepStrictEqual } from 'node:util';
import type { ReferralProgram } from './schema';
import type { OrgChange } from './apply';
import { ReferralConfigurationError } from './referral-safety';

export type ReferralCard = Pick<
    LCALearnCard['invoke'],
    | 'getContracts'
    | 'getContract'
    | 'createContract'
    | 'reconcileReferralAudience'
    | 'updateContract'
    | 'getIntegrations'
    | 'addIntegration'
    | 'getIntegrationWebhook'
    | 'setIntegrationWebhook'
>;
export type TenantSchemas = Record<string, Record<string, { fields: Record<string, unknown> }>>;

export const referralContract = (
    program: ReferralProgram,
    tenants: TenantSchemas
): ConsentFlowContract => {
    const personal: ConsentFlowContract['read']['personal'] = {};
    const { outcomes } = program;
    const outcomeCategories: ConsentFlowContract['write']['credentials']['categories'] = {};
    if (outcomes.mode !== 'learner-uploaded')
        outcomeCategories[outcomes.category] = { required: !!outcomes.required };
    const categories = { ...outcomeCategories };
    for (const ask of program.asks?.personal ?? []) {
        const { key, required } = typeof ask === 'string' ? { key: ask, required: false } : ask;
        personal[key] = { required };
    }
    for (const ask of program.asks?.verifiableData ?? []) {
        const { key, required } = typeof ask === 'string' ? { key: ask, required: false } : ask;
        const [tenant, schema, field] = key.split(':');
        if (!tenant || !schema || !Object.hasOwn(tenants, tenant))
            throw new ReferralConfigurationError(
                `Supply --tenant-config ${tenant}=<config.json> for ${key}.`
            );
        Object.assign(
            categories,
            requestProfileFields(
                tenant,
                schema,
                tenants[tenant]!,
                field ? [field] : undefined,
                required
            )
        );
    }
    return {
        ...(outcomes.mode === 'learner-uploaded' &&
            outcomes.expectedIssuers && {
                expectedIssuers: outcomes.expectedIssuers,
            }),
        read: { personal, credentials: { categories } },
        write: {
            personal: {},
            credentials: { categories: outcomeCategories },
        },
    };
};

export const describeReferralWriters = ({ outcomes }: ReferralProgram): string =>
    outcomes.mode === 'learner-uploaded'
        ? 'learner-selected uploads, no additional writer'
        : `writers ${outcomes.issuer}`;

export const describeReferralScopes = (contract: ConsentFlowContract): string => {
    const list = (scopes: ConsentFlowContract['read']['personal']) =>
        Object.entries(scopes)
            .map(([key, scope]) => key + (scope.required ? ' (required)' : ''))
            .join(', ');
    return [
        'read ' +
            (list({ ...contract.read.personal, ...contract.read.credentials.categories }) ||
                'none'),
        'write ' + (list(contract.write.credentials.categories) || 'none'),
        ...(contract.expectedIssuers
            ? ['expected issuers ' + (contract.expectedIssuers.join(', ') || 'none')]
            : []),
    ].join('; ');
};

type Scopes = ConsentFlowContract['read']['personal'];
const patchScopes = (current: Scopes, wanted: Scopes) =>
    Object.fromEntries(
        [...new Set([...Object.keys(current), ...Object.keys(wanted)])]
            .filter(key => !isDeepStrictEqual(current[key], wanted[key]))
            .map(key => [key, wanted[key] ?? null])
    );

export const findProgramContract = async (owner: ReferralCard, name: string) => {
    let cursor: string | undefined;
    let uri: string | undefined;
    for (;;) {
        const page = await owner.getContracts({ cursor, limit: 100 });
        for (const contract of page.records.filter(
            record => record.referralProgram === name || record.name === name
        )) {
            if (uri)
                throw new ReferralConfigurationError(
                    `More than one owned contract is named "${name}". Resolve the ambiguity before applying.`
                );
            uri = contract.uri;
        }
        if (!page.hasMore) return uri;
        if (!page.cursor || page.cursor === cursor)
            throw new ReferralConfigurationError('Incomplete contract listing.');
        cursor = page.cursor;
    }
};

type ReferralContractPlan = {
    uri?: string;
    current?: Awaited<ReturnType<ReferralCard['getContract']>>;
    apply: (changes: OrgChange[], publisher?: ReferralCard) => Promise<string | undefined>;
};

/** Read and validate one program without writing; apply pins mutations to the states we previewed. */
export const planReferralContract = async (
    owner: ReferralCard,
    program: ReferralProgram,
    contract: ConsentFlowContract,
    dryRun: boolean,
    allowReconsent: boolean
): Promise<ReferralContractPlan> => {
    const { name, partner, outcomes, referrers: recipients } = program;
    const writers =
        outcomes.mode === 'learner-uploaded' || outcomes.issuer === partner
            ? []
            : [outcomes.issuer];
    const outcomeDetail = describeReferralWriters(program);
    const uri = await findProgramContract(owner, name);
    const record = (changes: OrgChange[], action: OrgChange['action'], detail: string, id = uri) =>
        changes.push({ resource: 'referralContract', name, action, detail, id });
    if (!uri)
        return {
            apply: async (changes, publisher = owner) => {
                const createdUri = dryRun
                    ? undefined
                    : await publisher.createContract({
                          referralProgram: name,
                          name,
                          contract,
                          writers,
                          recipients,
                      });
                record(
                    changes,
                    dryRun ? 'would-create' : 'created',
                    `owner ${partner}, ${outcomeDetail}, recipients ${recipients.join(', ')} (fixed after first consent); ${describeReferralScopes(contract)}`,
                    createdUri
                );
                return createdUri;
            },
        };

    const current = await owner.getContract(uri);
    if (current.owner.profileId !== partner || current.status !== 'active')
        throw new ReferralConfigurationError(`Expected an active contract owned by ${partner}.`);
    if (current.referralProgram !== name)
        throw new ReferralConfigurationError(
            `An existing contract named "${name}" was not created for this referral program. Choose a unique program name.`
        );
    // A preview evaluates the requested IDs even when some profiles will be created by this apply.
    const audienceInput = {
        contractUri: uri,
        recipients,
        // Compare participant IDs, not audienceVersion: our own readable-delivery setup
        // can bump the version without changing membership.
        expectedRecipients: current.recipients?.map(recipient => recipient.profileId) ?? [],
    };
    const audience = await owner.reconcileReferralAudience({ ...audienceInput, dryRun: true });
    // The stored contract has no outcome-mode tag. Direct issuance always writes a
    // category, including when the partner is the issuer and there is no extra writer.
    const currentDirectIssuance =
        Object.keys(current.contract.write.credentials.categories).length > 0 ||
        audience.writers.length > 0;
    if (outcomes.mode === 'learner-uploaded' && currentDirectIssuance)
        throw new ReferralConfigurationError(
            'Changing a direct-issuance referral to learner uploads is unsupported. Use a new program name and a dedicated recipient.'
        );
    if (outcomes.mode !== 'learner-uploaded' && !currentDirectIssuance)
        throw new ReferralConfigurationError(
            'Changing a learner-uploaded referral to direct issuance is unsupported. Use a new program name and a dedicated recipient.'
        );
    if (audience.changed && audience.frozen) {
        const detail = 'Recipients are frozen after first consent. This needs a new contract.';
        if (!dryRun) throw new ReferralConfigurationError(detail);
        return {
            uri,
            current,
            apply: async changes => {
                record(changes, 'drifted', detail);
                return uri;
            },
        };
    }
    // The service cannot enable a new delivery agent after anyone has consented.
    if (
        outcomes.mode === 'learner-uploaded' &&
        audience.frozen &&
        recipients.some(
            id =>
                !current.readableDeliveryRecipients?.some(
                    r => r.profileId === id && r.enabled && r.disclosureVersion === '2'
                )
        )
    )
        throw new ReferralConfigurationError(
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
    const writersChanged = !isDeepStrictEqual([...audience.writers].sort(), [...writers].sort());
    // An omitted list leaves an owner-managed trust policy alone. An explicit [] clears it.
    const expectedIssuersChanged =
        contract.expectedIssuers !== undefined &&
        !isDeepStrictEqual(
            new Set(contract.expectedIssuers),
            new Set(current.contract.expectedIssuers)
        );
    const needsUpdate =
        current.name !== name ||
        writersChanged ||
        expectedIssuersChanged ||
        [read, personal, write, writePersonal].some(part => Object.keys(part).length > 0);
    const delta = {
        ...(current.name !== name && { name }),
        read: { personal, credentials: { categories: read } },
        write: { personal: writePersonal, credentials: { categories: write } },
        ...(writersChanged && { writers }),
        ...(expectedIssuersChanged && { contract: { expectedIssuers: contract.expectedIssuers } }),
    };
    const options = {
        reason:
            program.reason ?? 'The information requested for this referral program has changed.',
        expectedVersion: current.version,
    };
    const preview = needsUpdate
        ? await owner.updateContract(uri, delta, { ...options, dryRun: true })
        : undefined;
    const reconsent = preview?.kind === 'requires_consent';
    const detail = [
        audience.changed && 'change recipients before first consent',
        needsUpdate && `${outcomeDetail}; ${describeReferralScopes(contract)}`,
        reconsent && `requires re-consent for ${preview.affectedUsers} users (--allow-reconsent)`,
    ]
        .filter(Boolean)
        .join(', ');
    if (reconsent && !allowReconsent && !dryRun)
        throw new ReferralConfigurationError(`${name}: ${detail}`);
    return {
        uri,
        current,
        apply: async (changes, publisher = owner) => {
            if (!dryRun) {
                if (needsUpdate)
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
            }
            record(changes, detail ? (dryRun ? 'would-update' : 'updated') : 'unchanged', detail);
            return uri;
        },
    };
};
