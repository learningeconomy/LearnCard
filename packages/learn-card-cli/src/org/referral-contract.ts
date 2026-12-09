import type { LCALearnCard } from '@learncard/lca-api-plugin';
import {
    buildReferralConsentContract,
    prepareReferralContract,
    referralFrozenChangeMessage,
    ReferralContractPlanError,
    type ConsentFlowContract,
    type ReferralContractPlan,
    type ReferralTenantSchemas,
} from '@learncard/types';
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
export type TenantSchemas = ReferralTenantSchemas;

export const referralContract = (
    program: ReferralProgram,
    tenants: TenantSchemas
): ConsentFlowContract =>
    buildReferralConsentContract(program, tenants, (tenant, key) => {
        throw new ReferralConfigurationError(
            `Supply --tenant-config ${tenant}=<config.json> for ${key}.`
        );
    });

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

export const describeReferralWriters = ({ outcomes }: ReferralProgram): string =>
    outcomes.mode === 'learner-uploaded'
        ? 'learner-selected uploads, no additional writer'
        : `writers ${outcomes.issuer}`;

type CliReferralContractPlan = {
    uri?: string;
    current?: ReferralContractPlan['current'];
    apply: (changes: OrgChange[], publisher?: ReferralCard) => Promise<string | undefined>;
};

/** Keep CLI reporting separate from the shared read-only planner and versioned publisher. */
export const planReferralContract = async (
    owner: ReferralCard,
    program: ReferralProgram,
    contract: ConsentFlowContract,
    dryRun: boolean,
    allowReconsent: boolean
): Promise<CliReferralContractPlan> => {
    const { name, partner, referrers } = program;
    const outcomeDetail = describeReferralWriters(program);
    let plan: ReferralContractPlan;
    try {
        plan = await prepareReferralContract(owner, program, contract);
    } catch (error) {
        if (error instanceof ReferralContractPlanError)
            throw new ReferralConfigurationError(error.message);
        throw error;
    }
    const { uri, current } = plan;
    const record = (changes: OrgChange[], action: OrgChange['action'], detail: string, id = uri) =>
        changes.push({ resource: 'referralContract', name, action, detail, id });
    if (plan.kind === 'create')
        return {
            apply: async (changes, publisher) => {
                const createdUri = dryRun ? undefined : await plan.publish(publisher);
                record(
                    changes,
                    dryRun ? 'would-create' : 'created',
                    `owner ${partner}, ${outcomeDetail}, recipients ${referrers.join(', ')} (fixed after first consent); ${describeReferralScopes(contract)}`,
                    createdUri
                );
                return createdUri;
            },
        };

    if (plan.kind === 'frozen') {
        const detail = referralFrozenChangeMessage(plan.frozenChange ?? 'recipients');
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

    const detail = [
        plan.changesAudience && 'change recipients before first consent',
        plan.changesTerms && `${outcomeDetail}; ${describeReferralScopes(contract)}`,
        plan.requiresConsent &&
            `requires re-consent for ${plan.affectedUsers} users (--allow-reconsent)`,
    ]
        .filter(Boolean)
        .join(', ');
    if (plan.requiresConsent && !allowReconsent && !dryRun)
        throw new ReferralConfigurationError(`${name}: ${detail}`);
    return {
        uri,
        current,
        apply: async (changes, publisher) => {
            if (!dryRun) await plan.publish(publisher, allowReconsent);
            record(changes, detail ? (dryRun ? 'would-update' : 'updated') : 'unchanged', detail);
            return uri;
        },
    };
};
